/**
 * esporta-tutto — l'archivio completo dell'azienda, dati e file, per i suoi amministratori.
 *
 * Azioni dalla pagina (JWT, amministratore di quell'azienda controllato ogni volta):
 *   stato    → l'ultimo archivio: a che punto è, gli zip, cosa manca
 *   avvia    → ne prepara uno (se ce n'è già uno in corso, restituisce quello)
 *   annulla  → lo ferma
 *   link     → il collegamento a uno zip, valido 10 minuti
 * Azioni interne (segreto del cron):
 *   passo    → prepara il prossimo zip e chiama il successivo
 *   giro     → riprende gli archivi fermi, cancella quelli scaduti (7 giorni)
 *
 * Uno zip per chiamata: 1,7 GB di file non stanno né in una chiamata né in memoria.
 * Le regole stanno in _shared/esportaTutto.ts, cosa esce lo decide il database.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { chiamataInternaValida, rispostaNonAutorizzata } from "../_shared/chiamataInterna.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { faiUnPasso, type Preso, type Rete } from "../_shared/esportaTutto.ts";
import { inPezzi } from "../_shared/zipSemplice.ts";

const BUCKET = "esportazioni-azienda";
/** Il caricamento a pezzi dello storage li vuole tutti di 6 MB esatti, tranne l'ultimo. */
const PEZZO = 6 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const url = Deno.env.get("SUPABASE_URL")!;
const chiave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const conChiave = { Authorization: `Bearer ${chiave}`, apikey: chiave };

// deno-lint-ignore no-explicit-any
type Db = any;
const servizio = (): Db => createClient(url, chiave, { auth: { autoRefreshToken: false, persistSession: false } });

async function chiama<T>(db: Db, nome: string, parametri: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nome, parametri);
  if (error) throw new Error(`${nome}: ${error.message}`);
  return data as T;
}

const base64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));

async function caricaZip(percorso: string, pezzi: Uint8Array[], byte: number): Promise<void> {
  const apri = await fetch(`${url}/storage/v1/upload/resumable`, {
    method: "POST",
    headers: {
      ...conChiave, "Tus-Resumable": "1.0.0", "Upload-Length": String(byte), "x-upsert": "true",
      "Upload-Metadata": `bucketName ${base64(BUCKET)},objectName ${base64(percorso)},contentType ${base64("application/zip")}`,
    },
  });
  const luogo = apri.headers.get("Location");
  if (apri.status !== 201 || !luogo) throw new Error(`apertura del caricamento: ${apri.status} ${(await apri.text()).slice(0, 200)}`);
  await apri.body?.cancel().catch(() => {});
  // La chiave di servizio va solo al nostro indirizzo: di Location si usa il codice, non l'host.
  const dove = `${url}/storage/v1/upload/resumable/${luogo.split("/upload/resumable/")[1]}`;
  let fatto = 0;
  for (const pezzo of inPezzi(pezzi, PEZZO)) {
    const r = await fetch(dove, {
      method: "PATCH",
      headers: { ...conChiave, "Tus-Resumable": "1.0.0", "Upload-Offset": String(fatto), "Content-Type": "application/offset+octet-stream" },
      body: pezzo as BodyInit,
    });
    if (r.status !== 204) throw new Error(`caricamento a ${fatto}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    fatto += pezzo.length;
  }
  if (fatto !== byte) throw new Error(`caricati ${fatto} byte su ${byte}`);
}

function reteDi(db: Db, id: string, presa: string): Rete {
  return {
    adesso: Date.now,
    blocco: (tabella, dopo, limite) => chiama(db, "esporta_tutto_blocco", { p_id: id, p_tabella: tabella, p_dopo: dopo, p_limite: limite }),
    contaFile: () => chiama(db, "esporta_tutto_conta_file", { p_id: id }),
    elencoFile: (dopo, limite) => chiama(db, "esporta_tutto_file", { p_id: id, p_dopo: dopo, p_limite: limite }),
    async scarica(bucket, nome) {
      const r = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${nome.split("/").map(encodeURIComponent).join("/")}`, {
        headers: conChiave, signal: AbortSignal.timeout(60_000),
      });
      if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error(`non letto (${r.status})`); }
      return new Uint8Array(await r.arrayBuffer());
    },
    carica: caricaZip,
    salva: (lavoro, parte, tabelle, mancanti, finita) => chiama(db, "esporta_tutto_salva", {
      p_id: id, p_presa: presa, p_lavoro: lavoro, p_parte: parte, p_tabelle: tabelle, p_mancanti: mancanti, p_finita: finita,
    }),
  };
}

/** Fa partire il passo in una chiamata sua: ha tutta la memoria e tutto il tempo per sé. */
async function avviaPasso(id: string): Promise<void> {
  const r = await fetch(`${url}/functions/v1/esporta-tutto`, {
    method: "POST",
    headers: { ...conChiave, "Content-Type": "application/json" },
    body: JSON.stringify({ azione: "passo", id }),
    signal: AbortSignal.timeout(20_000),
  });
  await r.body?.cancel().catch(() => {});
  if (!r.ok) throw new Error(`il passo di ${id} non è partito: ${r.status}`);
}

async function passo(db: Db, id: string): Promise<void> {
  const preso = await chiama<Preso | null>(db, "esporta_tutto_prendi", { p_id: id });
  if (!preso) return;
  const esito = await faiUnPasso(preso, id, reteDi(db, id, preso.presa));
  if (esito === "continua") await avviaPasso(id);
}

async function togliFile(db: Db, id: string, azienda: string): Promise<void> {
  const cartella = `${azienda}/${id}`;
  for (;;) {
    const { data, error } = await db.storage.from(BUCKET).list(cartella, { limit: 100 });
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    const { error: errore } = await db.storage.from(BUCKET).remove(data.map((f: { name: string }) => `${cartella}/${f.name}`));
    if (errore) throw new Error(errore.message);
  }
  const { error } = await db.from("esportazioni_azienda").update({ file_tolti: true, parti: [] }).eq("id", id);
  if (error) throw new Error(error.message);
}

async function giro(db: Db): Promise<void> {
  const da = await chiama<{ riprendere: string[]; togliere: Array<{ id: string; company_id: string }> }>(db, "esporta_tutto_da_fare", {});
  for (const id of da.riprendere) await avviaPasso(id).catch((e) => console.error("[esporta-tutto] ripresa", e));
  for (const t of da.togliere) await togliFile(db, t.id, t.company_id).catch((e) => console.error("[esporta-tutto] pulizia", e));
}

function inSottofondo(lavoro: Promise<unknown>): void {
  const sicuro = lavoro.catch((e) => console.error("[esporta-tutto]", (e as Error)?.message ?? e));
  (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(sicuro);
}

const COLONNE = "id, stato, creata_il, finita_il, scade_il, lavoro, parti, mancanti, tabelle, file_attesi, byte_attesi, piano";

// deno-lint-ignore no-explicit-any
function perLaPagina(r: any) {
  if (!r) return null;
  const esiti = Object.values((r.tabelle ?? {}) as Record<string, { attese: number; righe: number; errore?: string }>);
  const parti = (r.parti ?? []) as Array<{ nome: string; byte: number; tipo: string; quanti: number }>;
  return {
    id: r.id, stato: r.stato, creata_il: r.creata_il, finita_il: r.finita_il, scade_il: r.scade_il,
    fase: r.lavoro?.fase ?? "dati", elenchi: r.piano?.length ?? 0, elenchi_fatti: r.lavoro?.tabella ?? 0,
    righe: esiti.reduce((s, e) => s + e.righe, 0),
    elenchi_incompleti: esiti.filter((e) => e.errore || e.righe < e.attese).length,
    file_attesi: r.file_attesi, byte_attesi: r.byte_attesi,
    file_fatti: parti.filter((p) => p.tipo === "file").reduce((s, p) => s + p.quanti, 0),
    parti: parti.map((p) => ({ nome: p.nome, byte: p.byte, tipo: p.tipo })),
    mancanti: (r.mancanti ?? []).slice(0, 200), mancanti_totali: (r.mancanti ?? []).length,
  };
}

serveConMetricheRapida("esporta-tutto", async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const corpo = await req.json().catch(() => ({}));
    const azione = String(corpo?.azione ?? "");

    if (azione === "passo" || azione === "giro") {
      if (!chiamataInternaValida(req)) return rispostaNonAutorizzata(cors);
      if (azione === "passo" && !UUID.test(String(corpo.id))) return json({ error: "id mancante" }, 400);
      inSottofondo(azione === "passo" ? passo(servizio(), corpo.id) : giro(servizio()));
      return json({ avviato: true }, 202);
    }
    if (!["stato", "avvia", "annulla", "link"].includes(azione)) return json({ error: "Azione sconosciuta" }, 400);

    const { userId } = await requireAuth(req, cors);
    const azienda = String(corpo?.azienda ?? "");
    if (!UUID.test(azienda)) return json({ error: "Azienda mancante" }, 400);
    const db = servizio();
    if (!await chiama<boolean>(db, "esporta_tutto_consentita", { p_azienda: azienda, p_utente: userId })) {
      return json({ error: "Solo un amministratore dell'azienda può preparare l'archivio completo" }, 403);
    }

    if (azione === "avvia") {
      const id = await chiama<string>(db, "esporta_tutto_avvia", { p_azienda: azienda, p_utente: userId });
      inSottofondo(avviaPasso(id));
    }
    if (azione === "annulla") {
      const { error } = await db.from("esportazioni_azienda").update({ stato: "annullata", finita_il: new Date().toISOString() })
        .eq("company_id", azienda).eq("stato", "in_corso");
      if (error) throw new Error(error.message);
    }
    const { data: ultimo, error } = await db.from("esportazioni_azienda").select(COLONNE)
      .eq("company_id", azienda).order("creata_il", { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(error.message);

    if (azione === "link") {
      const parte = ultimo?.id === corpo?.id ? ultimo?.parti?.[Number(corpo?.parte)] : null;
      if (!parte || ultimo.stato !== "pronta" || new Date(ultimo.scade_il) < new Date()) return json({ error: "Archivio non più disponibile" }, 404);
      const { data, error: errLink } = await db.storage.from(BUCKET).createSignedUrl(parte.percorso, 600, { download: parte.nome });
      if (errLink || !data?.signedUrl) throw new Error(errLink?.message ?? "link non creato");
      return json({ url: data.signedUrl });
    }
    return json({ esportazione: perLaPagina(ultimo) });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("[esporta-tutto]", e);
    return json({ error: "Operazione non riuscita. Riprova fra poco." }, 500);
  }
});
