/**
 * esporta-tutto — l'archivio completo dell'azienda, dati e file, per i suoi amministratori.
 *
 * Azioni dalla pagina (JWT, amministratore di quell'azienda controllato ogni volta):
 *   stato    → l'ultimo archivio: a che punto è, gli zip, cosa manca
 *   avvia_verificata → prepara una nuova copia (id null) o sostituisce la copia indicata
 *   annulla_verificata → ferma il lavoro indicato
 *   link     → il collegamento a uno zip, valido 10 minuti
 * Azioni interne (segreto del cron):
 *   passo    → prepara il prossimo zip e chiama il successivo
 *   giro     → riprende gli archivi fermi, cancella quelli scaduti (7 giorni)
 *
 * Passi piccoli, uno per chiamata: 1,7 GB di file non stanno né in una chiamata né in memoria,
 * e un'istanza ha 2 secondi di CPU in tutto. Lo stesso zip cresce per più passi.
 * Le regole stanno in _shared/esportaTutto.ts, cosa esce lo decide il database.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import { chiamataInternaValida, rispostaNonAutorizzata } from "../_shared/chiamataInterna.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { faiUnPasso, type Preso, type Rete } from "../_shared/esportaTutto.ts";

const BUCKET = "esportazioni-azienda";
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

const CARICHI = `${url}/storage/v1/upload/resumable`;
const TUS = { ...conChiave, "Tus-Resumable": "1.0.0" };

async function controlla(r: Response, atteso: number, cosa: string): Promise<Response> {
  if (r.status !== atteso) throw new Error(`${cosa}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  await r.body?.cancel().catch(() => {});
  return r;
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
    async apriCarico(percorso) {
      const r = await controlla(await fetch(CARICHI, {
        method: "POST",
        headers: {
          ...TUS, "Upload-Defer-Length": "1", "x-upsert": "true",
          "Upload-Metadata": `bucketName ${base64(BUCKET)},objectName ${base64(percorso)},contentType ${base64("application/zip")}`,
        },
      }), 201, "apertura del caricamento");
      // La chiave di servizio va solo al nostro indirizzo: di Location si tiene il codice, non l'host.
      const codice = r.headers.get("Location")?.split("/upload/resumable/")[1];
      if (!codice) throw new Error("apertura del caricamento: senza indirizzo");
      return codice;
    },
    async spedisci(carico, da, pezzo, totale) {
      await controlla(await fetch(`${CARICHI}/${carico}`, {
        method: "PATCH",
        headers: {
          ...TUS, "Upload-Offset": String(da), "Content-Type": "application/offset+octet-stream",
          ...(totale === null ? {} : { "Upload-Length": String(totale) }),
        },
        body: pezzo as BodyInit,
      }), 204, `caricamento a ${da}`);
    },
    async spediti(carico) {
      const r = await fetch(`${CARICHI}/${carico}`, { method: "HEAD", headers: TUS });
      await r.body?.cancel().catch(() => {});
      if (r.status === 404 || r.status === 410) return null;
      if (!r.ok) throw new Error(`stato del caricamento: ${r.status}`);
      return Number(r.headers.get("Upload-Offset"));
    },
    async scriviStato(percorso, dati) {
      const { error } = await db.storage.from(BUCKET).upload(percorso, dati, { contentType: "application/octet-stream", upsert: true });
      if (error) throw new Error(`stato dello zip: ${error.message}`);
    },
    leggiStato(percorso) { return this.scarica(BUCKET, percorso); },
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
  // Finito: gli appunti fra un passo e l'altro non servono più.
  if (esito === "finito") await svuota(db, `${preso.company_id}/${id}/lavoro`);
}

async function svuota(db: Db, cartella: string): Promise<void> {
  for (let giri = 0; giri < 50; giri++) {
    const { data, error } = await db.storage.from(BUCKET).list(cartella, { limit: 100 });
    if (error) throw new Error(error.message);
    // Le sottocartelle compaiono nell'elenco senza id: non sono file.
    const file = (data ?? []).filter((f: { id: string | null }) => f.id);
    if (!file.length) return;
    const { error: errore } = await db.storage.from(BUCKET).remove(file.map((f: { name: string }) => `${cartella}/${f.name}`));
    if (errore) throw new Error(errore.message);
  }
}

async function togliFile(db: Db, id: string, azienda: string): Promise<void> {
  await svuota(db, `${azienda}/${id}/lavoro`);
  await svuota(db, `${azienda}/${id}`);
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
    file_fatti: parti.filter((p) => p.tipo === "file").reduce((s, p) => s + p.quanti, 0)
      + (r.lavoro?.aperto?.tipo === "file" ? r.lavoro.aperto.quanti : 0),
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
    if (!["stato", "avvia", "annulla", "avvia_verificata", "annulla_verificata", "link"].includes(azione)) return json({ error: "Azione sconosciuta" }, 400);

    const { userId } = await requireAuth(req, cors);
    const azienda = String(corpo?.azienda ?? "");
    if (!UUID.test(azienda)) return json({ error: "Azienda mancante" }, 400);
    const db = servizio();
    if (!await chiama<boolean>(db, "esporta_tutto_consentita", { p_azienda: azienda, p_utente: userId })) {
      return json({ error: "Solo un amministratore dell'azienda può preparare l'archivio completo" }, 403);
    }

    // Operazioni distinte: una vecchia funzione non deve ignorare l'id
    // inviato dalla nuova pagina. Le pagine precedenti devono aggiornarsi.
    const conflitto = () => json({ error: "Archivio cambiato. Aggiorna la pagina e riprova." }, 409);
    if (azione === "avvia" || azione === "annulla") return conflitto();
    if (azione === "avvia_verificata" || azione === "annulla_verificata") {
      const avvio = azione === "avvia_verificata";
      const atteso = corpo.id;
      if (!(avvio && atteso === null) && (typeof atteso !== "string" || !UUID.test(atteso))) {
        return conflitto();
      }
      const id = await chiama<string | null>(db, "esporta_tutto_comando", {
        p_azienda: azienda, p_utente: userId, p_azione: avvio ? "avvia" : "annulla", p_atteso: atteso,
      });
      if (!id) return conflitto();
      if (avvio) inSottofondo(avviaPasso(id));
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
