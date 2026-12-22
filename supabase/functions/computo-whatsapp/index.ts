// Il computo metrico creato e stampato per il bot WhatsApp (07/12/2026).
//
// Florin: «i modelli veri sono o il computo oppure i vari modelli attivi». Il bot prepara
// le voci; qui il computo nasce col modello dell'azienda (le stesse funzioni dell'editor,
// nel bundle _render.mjs) e si stampa con lo stesso codice di «Scarica PDF».
//
// Solo chiamate interne (chiave di servizio o segreto del cron) e sempre a nome di un
// utente (`per_utente`): il salvataggio passa da whatsapp_salva_computo, che controlla
// i permessi di quell'utente; la stampa legge solo computi che quell'utente può vedere.
//
// Azioni:
//   { azione: "crea", company_id, per_utente, id, parziale }  → computo salvato
//   { azione: "pdf",  company_id, per_utente, id }            → PDF in quote-pdfs + link firmato
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encode as encodeBase64 } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { chiamataInternaValida } from "../_shared/chiamataInterna.ts";
// @ts-ignore bundle generato da scripts/computo-render/build.mjs
import * as stampa from "./_render.mjs";
import { dimensioniImmagine } from "./immagini.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_BUCKET = "quote-template-assets";
const MAX_ASSET = 5 * 1024 * 1024;
// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
const { bozzaWhatsApp, conCondizioniDellArchivio, fontDelDocumento, fontStandard, leggiBozza, leggiModelloComputo, pdfComputo, vesteDalModello } = stampa as any;

const base64 = (b: Uint8Array) => encodeBase64(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function archivioCondizioni(db: Db, azienda: string) {
  const { data, error } = await db.from("condizioni_modelli").select("id, nome, ambito, predefinito, attivo, versione, clausole")
    .eq("company_id", azienda).limit(500);
  if (error) throw new Error("Condizioni dell’azienda non leggibili.");
  return data ?? [];
}

async function modelloAzienda(db: Db, azienda: string) {
  const { data, error } = await db.from("computo_modelli").select("impostazioni").eq("company_id", azienda).maybeSingle();
  if (error) throw new Error("Modello del computo non leggibile.");
  return data?.impostazioni ?? null;
}

async function crea(db: Db, azienda: string, utente: string, id: string, parziale: Record<string, unknown>) {
  const [impostazioni, archivio] = await Promise.all([modelloAzienda(db, azienda), archivioCondizioni(db, azienda)]);
  const { bozza, totale } = bozzaWhatsApp(parziale, impostazioni, archivio);
  const { data, error } = await db.rpc("whatsapp_salva_computo", { p_utente: utente, p_azienda: azienda, p_id: id, p_payload: bozza, p_totale: totale });
  if (error) return json({ success: false, error: error.code === "42501" ? "non_autorizzato" : "non_salvato" }, error.code === "42501" ? 403 : 422);
  return json({ success: true, id, titolo: bozza.titolo, voci: bozza.voci.length, totale, gia_salvato: data?.gia_salvato === true });
}

async function leggiAsset(db: Db, azienda: string, percorso: string): Promise<Uint8Array | null> {
  if (!percorso || !percorso.startsWith(`${azienda}/`) || percorso.includes("..") || !/^[\w/-]+\.[\w]+$/.test(percorso)) return null;
  const { data, error } = await db.storage.from(ASSET_BUCKET).download(percorso);
  if (error || !data || data.size > MAX_ASSET) return null;
  return new Uint8Array(await data.arrayBuffer());
}

/** Logo come lo vuole jsPDF (data URL PNG/JPEG con le dimensioni); null se non leggibile, come nell'app. */
function immagineJsPdf(bytes: Uint8Array | null) {
  if (!bytes) return null;
  const d = dimensioniImmagine(bytes);
  if (!d) return null;
  return { dati: `data:image/${d.formato === "PNG" ? "png" : "jpeg"};base64,${base64(bytes)}`, formato: d.formato, larghezza: d.larghezza, altezza: d.altezza };
}

async function logoDaUrl(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const u = new URL(url);
    const consentiti = [Deno.env.get("SUPABASE_URL"), Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com"].filter(Boolean).map((o) => new URL(o!).origin);
    if (u.protocol !== "https:" || !consentiti.includes(u.origin)) return null;
    const r = await fetch(u.href, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    return b.length > MAX_ASSET ? null : b;
  } catch { return null; }
}

function ttfValido(b: Uint8Array) {
  return b.length > 12 && b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0;
}

async function fontDiSistema(id: string) {
  const f = fontDelDocumento(id);
  if (!f?.normale) return null;
  const base = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
  const leggi = async (path: string) => {
    const r = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10_000) });
    const b = new Uint8Array(await r.arrayBuffer());
    if (!r.ok || !ttfValido(b)) throw new Error(`Carattere ${f.nome} non disponibile.`);
    return base64(b);
  };
  const [normale, grassetto] = await Promise.all([leggi(f.normale), f.grassetto ? leggi(f.grassetto) : undefined]);
  return { normale, grassetto };
}

async function puoVedere(db: Db, azienda: string, utente: string, creatoDa: string) {
  if (creatoDa === utente) return true;
  const { data } = await db.rpc("has_permission_for_company", { _user_id: utente, _permission: "can_view_preventivi", _company_id: azienda });
  return data === true;
}

async function pdf(db: Db, azienda: string, utente: string, id: string, revisione?: number) {
  const { data: riga, error } = await db.from("computo_preventivo_drafts").select("payload, created_by, revision")
    .eq("company_id", azienda).eq("id", id).maybeSingle();
  if (error || !riga) return json({ success: false, error: "non_trovato" }, 404);
  if (revisione !== undefined && riga.revision !== revisione) return json({ success: false, error: "versione_superata" }, 409);
  if (!await puoVedere(db, azienda, utente, riga.created_by)) return json({ success: false, error: "non_autorizzato" }, 403);

  const [impostazioni, archivio, aziendaRiga] = await Promise.all([
    modelloAzienda(db, azienda), archivioCondizioni(db, azienda),
    db.from("companies").select("name, business_name, legal_address, legal_city, vat_number, email, phone, brand_primary_color, brand_secondary_color, logo_url").eq("id", azienda).maybeSingle(),
  ]);
  const c = aziendaRiga.data;
  if (aziendaRiga.error || !c) return json({ success: false, error: "azienda_non_leggibile" }, 422);
  const modello = conCondizioniDellArchivio(leggiModelloComputo(impostazioni), archivio);
  const bozza = leggiBozza(riga.payload);

  // Come ComputoPreventivo.tsx + preparaAssetModello: logo del modello o dell'azienda, copertina, caratteri.
  const veste = vesteDalModello(modello);
  const logo = modello.mostraLogo === false ? null
    : immagineJsPdf(modello.logoPersonalizzato ? await leggiAsset(db, azienda, modello.logoPersonalizzato) : await logoDaUrl(c.logo_url));
  const copertina = modello.immagineCopertina && bozza.sezioniPdf.copertina !== false
    ? immagineJsPdf(await leggiAsset(db, azienda, modello.immagineCopertina)) : null;
  const ids = [...new Set([veste.fontFamiglia ?? "helvetica", veste.fontTitoli ?? veste.fontFamiglia ?? "helvetica"])]
    .filter((f) => f !== "personalizzato" && !fontStandard(f));
  const fontSistemaCaricati = Object.fromEntries(await Promise.all(ids.map(async (f) => [f, await fontDiSistema(f)])));
  let fontCaricato: { normale: string; grassetto?: string } | undefined;
  if ((veste.fontFamiglia === "personalizzato" || veste.fontTitoli === "personalizzato") && modello.fontPersonalizzato?.file) {
    const n = await leggiAsset(db, azienda, modello.fontPersonalizzato.file);
    const g = modello.fontPersonalizzato.fileGrassetto ? await leggiAsset(db, azienda, modello.fontPersonalizzato.fileGrassetto) : null;
    if (!n || !ttfValido(n)) throw new Error("Carattere personalizzato del modello non leggibile.");
    fontCaricato = { normale: base64(n), grassetto: g && ttfValido(g) ? base64(g) : undefined };
  }
  const nome = c.business_name || c.name;
  const dettagli = [c.legal_address, c.legal_city, c.vat_number && `P.IVA ${c.vat_number}`, c.email, c.phone].filter(Boolean).join(" | ");
  const contesto = {
    companyId: azienda, azienda: nome, dettagliAzienda: dettagli,
    datiAzienda: { partitaIva: c.vat_number, indirizzo: [c.legal_address, c.legal_city].filter(Boolean).join(", "), email: c.email, telefono: c.phone },
    colore: modello.colorePrimario || c.brand_primary_color || undefined,
    coloreSecondario: modello.coloreSecondario || c.brand_secondary_color || undefined,
    // Gli asset sono già letti: la stampa non deve cercarli (niente client né canvas qui).
    veste: { ...veste, logo, logoPersonalizzato: "", immagineCopertina: "", fontSistemaCaricati, ...(fontCaricato ? { fontCaricato } : {}) },
    fotoCopertina: copertina ? { dati: copertina.dati, larghezza: copertina.larghezza, altezza: copertina.altezza } : null,
  };
  const bytes = await pdfComputo(bozza, contesto);
  if (revisione !== undefined) {
    return new Response(bytes, { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store",
      "X-Computo-Revision": String(riga.revision) } });
  }
  const percorso = `${azienda}/computi/${id}/${crypto.randomUUID()}.pdf`;
  const up = await db.storage.from("quote-pdfs").upload(percorso, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error) return json({ success: false, error: "pdf_non_archiviato" }, 422);
  const firmato = await db.storage.from("quote-pdfs").createSignedUrl(percorso, 3600);
  if (firmato.error || !firmato.data?.signedUrl) return json({ success: false, error: "link_non_creato" }, 422);
  return json({ success: true, id, pdf_path: percorso, signed_url: firmato.data.signedUrl, titolo: bozza.titolo, byte: bytes.length });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Metodo non consentito" }, 405);
  if (!chiamataInternaValida(req)) return json({ error: "Non autorizzato" }, 401);
  try {
    const body = await req.json();
    const azienda = String(body?.company_id ?? ""), utente = String(body?.per_utente ?? ""), id = String(body?.id ?? "");
    if (![azienda, utente, id].every((x) => UUID.test(x))) return json({ success: false, error: "parametri_non_validi" }, 400);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    if (body.azione === "crea") {
      if (!body.parziale || typeof body.parziale !== "object") return json({ success: false, error: "parametri_non_validi" }, 400);
      return await crea(db, azienda, utente, id, body.parziale);
    }
    if (body.azione === "pdf_mcp" && Number.isSafeInteger(body.revisione) && body.revisione > 0) {
      return await pdf(db, azienda, utente, id, body.revisione);
    }
    if (body.azione === "pdf") return await pdf(db, azienda, utente, id);
    return json({ success: false, error: "azione_sconosciuta" }, 400);
  } catch (e) {
    console.error(JSON.stringify({ level: "error", fn: "computo-whatsapp", err: e instanceof Error ? e.message : String(e) }));
    return json({ success: false, error: "errore", messaggio: e instanceof Error ? e.message : "Errore" }, 422);
  }
});
