import { statoDopoInvio } from "./sdiInvioGuard.ts";

type Riga = Record<string, unknown>;
type Esito = { data: unknown; error: { message: string } | null };
interface Query extends PromiseLike<Esito> {
  select(colonne?: string): Query; insert(dati: unknown): Query; update(dati: unknown): Query;
  eq(campo: string, valore: unknown): Query; is(campo: string, valore: unknown): Query;
  in(campo: string, valori: unknown[]): Query; order(campo: string, opzioni?: { ascending?: boolean }): Query;
  limit(n: number): Query; lte(campo: string, valore: unknown): Query; gte(campo: string, valore: unknown): Query;
  maybeSingle(): Query; single(): Query;
}
export interface RecuperoDb { from(tabella: string): Query }
export interface TentativoSdi {
  schema: 1; provider: "openapi" | "aruba"; endpoint: string;
  xml_sha256: string; payload_sha256: string; xml_path: string; p7m_path: string | null;
  firmato: boolean; filename: string; precedente: string; version: number;
  fiscal_id: string; numero: string; data: string;
}
export async function sha256(dato: string | Uint8Array): Promise<string> {
  const bytes = typeof dato === "string" ? new TextEncoder().encode(dato) : dato;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)), b => b.toString(16).padStart(2, "0")).join("");
}
const riga = (v: unknown): Riga => v && typeof v === "object" && !Array.isArray(v) ? v as Riga : {};
const endpointValido = (m: TentativoSdi) => m.provider === "openapi"
  ? /^https:\/\/(test\.)?invoice\.openapi\.com\/IT-invoices$/.test(m.endpoint)
  : /^https:\/\/(ws\.fatturazioneelettronica|fatturazionetest)\.aruba\.it\/services\/invoice\/upload(Signed)?$/.test(m.endpoint);

/** Registrato PRIMA della POST: se il database non risponde non parte alcun invio. */
export async function registraTentativo(db: RecuperoDb, company: string, documento: string, meta: TentativoSdi): Promise<string> {
  if (!endpointValido(meta) || !Number.isSafeInteger(meta.version)) throw new Error("Tentativo SDI non verificabile");
  const id = crypto.randomUUID();
  const { data, error } = await db.from("sdi_log").insert({ id, company_id: company, documento_id: documento,
    evento: "invio_iniziato", messaggio: "Tentativo tracciato prima della trasmissione", errori: meta,
    sdi_verifica_dopo: new Date(Date.now() + 120_000).toISOString() }).select("id").single();
  if (error || riga(data).id !== id) throw new Error("Impossibile registrare il tentativo: nessuna fattura trasmessa");
  return id;
}

export async function aggiornaTentativo(db: RecuperoDb, id: string, company: string, evento: string, sdiId: string | null = null) {
  const { error } = await db.from("sdi_log").update({ evento, ...(sdiId ? { sdi_id: sdiId } : {}) }).eq("id", id).eq("company_id", company)
    .in("evento", ["invio_iniziato", "invio_accettato", "invio_incerto"]);
  if (error) throw new Error("Registro del tentativo SDI non aggiornato");
}

/** Solo GET verso origini fisse; mai downloadUrl o URL contenuti nella risposta del provider. */
async function leggi(url: string, token: string, xml: boolean, signal: AbortSignal): Promise<Response> {
  signal.throwIfAborted();
  return fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}`, "Content-Type": xml ? "application/xml" : "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) });
}
async function testoLimitato(r: Response): Promise<string> {
  const reader = r.body?.getReader(); if (!reader) throw new Error("Risposta vuota");
  const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break;
    size += value.length; if (size > 25 * 1024 * 1024) throw new Error("Risposta troppo grande"); chunks.push(value);
  } } finally { await reader.cancel(); }
  const bytes = new Uint8Array(size); let offset = 0; for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
  return new TextDecoder().decode(bytes);
}

/** Una corrispondenza di numero/importo non basta: serve il contenuto originale identico. */
export async function trovaInvio(meta: TentativoSdi, idNoto: string | null, token: string, signal = AbortSignal.timeout(20_000)): Promise<string | null> {
  if (meta.schema !== 1 || !endpointValido(meta) || !/^[a-f0-9]{64}$/.test(meta.xml_sha256)) return null;
  if (meta.provider === "aruba") {
    const url = `${new URL(meta.endpoint).origin}/services/invoice/out/getByFilename?filename=${encodeURIComponent(meta.filename)}&includeFile=true`;
    const r = await leggi(url, token, false, signal); if (!r.ok) return null;
    const d = riga(JSON.parse(await testoLimitato(r)));
    if (d.errorCode || d.docType !== "out" || riga(d.sender).vatCode !== meta.fiscal_id || d.filename !== meta.filename || typeof d.file !== "string") return null;
    const bytes = Uint8Array.from(atob(d.file), c => c.charCodeAt(0));
    return await sha256(bytes) === meta.payload_sha256 ? String(d.idSdi || d.filename || "") || null : null;
  }
  let ids: string[];
  if (idNoto) ids = [idNoto];
  else {
    const qs = new URLSearchParams({ fiscal_id: meta.fiscal_id, document_number: meta.numero, issue_date: meta.data, direction: "outgoing", limit: "4" });
    const r = await leggi(`${meta.endpoint}?${qs}`, token, false, signal); if (!r.ok) return null;
    const data = riga(JSON.parse(await testoLimitato(r))).data;
    if (!Array.isArray(data) || data.length > 3) return null;
    ids = [...new Set(data.map(d => riga(d).id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  }
  const trovati: string[] = [];
  for (const id of ids) {
    const url = `${meta.endpoint}/${encodeURIComponent(id)}`;
    const res = await leggi(url, token, false, signal); if (!res.ok) continue;
    const d = riga(riga(JSON.parse(await testoLimitato(res))).data);
    if (d.id !== id || d.direction !== "outgoing" || d.fiscal_id !== meta.fiscal_id || d.document_number !== meta.numero || String(d.issue_date).slice(0, 10) !== meta.data) continue;
    const raw = await leggi(url, token, true, signal);
    if (raw.ok && await sha256(await testoLimitato(raw)) === meta.xml_sha256) trovati.push(id);
  }
  return trovati.length === 1 ? trovati[0] : null;
}

/** Nessun reinvio: riconcilia soltanto tentativi tracciati, scaduti e ancora immutati. */
export async function recuperaInvii(db: RecuperoDb, tokenPer: (meta: TentativoSdi, company: string) => Promise<string>, documento?: string): Promise<{ recuperati: number; incerti: number }> {
  let q = db.from("sdi_log").select("*").in("evento", ["invio_iniziato", "invio_accettato", "invio_incerto"])
    .lte("sdi_verifica_dopo", new Date().toISOString()).gte("created_at", new Date(Date.now() - 45 * 86400_000).toISOString())
    .order("sdi_verifica_dopo", { ascending: true }).limit(5);
  if (documento) q = q.eq("documento_id", documento);
  const { data, error } = await q; if (error) throw new Error("Lettura tentativi SDI non disponibile");
  let recuperati = 0, incerti = 0;
  const signal = AbortSignal.timeout(20_000);
  for (const grezzo of Array.isArray(data) ? data : []) {
    if (signal.aborted) break;
    const log = riga(grezzo), m = riga(log.errori) as unknown as TentativoSdi;
    if (m.schema !== 1 || !endpointValido(m)) continue;
    const { error: rinvioErrore } = await db.from("sdi_log").update({ sdi_verifica_dopo: new Date(Date.now() + 15 * 60_000).toISOString() })
      .eq("id", log.id).eq("company_id", log.company_id);
    if (rinvioErrore) { incerti++; continue; }
    const { data: corrente, error: errore } = await db.from("documenti_fiscali").select("*").eq("id", log.documento_id).eq("company_id", log.company_id).is("deleted_at", null).maybeSingle();
    if (errore) { incerti++; continue; }
    const doc = riga(corrente);
    if (doc.stato !== "in_invio" || doc.version !== m.version) continue;
    try {
      const token = await tokenPer(m, String(log.company_id)); if (!token) { incerti++; continue; }
      const id = await trovaInvio(m, typeof log.sdi_id === "string" ? log.sdi_id : null, token, signal);
      if (!id) { incerti++; continue; }
      const { data: scritto, error: upErr } = await db.from("documenti_fiscali").update({
        stato: statoDopoInvio(m.precedente), trasmissione: "sdi", sdi_id_trasmissione: id, sdi_stato: "AT",
        sdi_errori: null, sdi_identificativo: null, sdi_notifica_tipo: null, sdi_data_consegna: null,
        sdi_file_xml_url: m.xml_path, sdi_firmato: m.firmato, sdi_file_p7m_url: m.p7m_path,
      }).eq("id", doc.id).eq("company_id", log.company_id).eq("stato", "in_invio").eq("version", m.version).is("deleted_at", null).select("id").maybeSingle();
      if (upErr || !scritto) { incerti++; continue; }
      recuperati++;
      await aggiornaTentativo(db, String(log.id), String(log.company_id), "invio_recuperato", id);
    } catch { incerti++; }
  }
  return { recuperati, incerti };
}
