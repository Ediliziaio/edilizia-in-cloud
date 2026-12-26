/**
 * La ditta risponde a una richiesta d'offerta dal link ricevuto, senza account (pagina /preventivo-ditta/:token).
 *
 * Il gettone è l'unica chiave: nel database c'è solo la sua impronta. Le regole sulla risposta stanno tutte in
 * `preventivo_da_link`; qui ci sono il limite di tentativi, l'intestazione dell'impresa e l'allegato.
 * «scarica» è il verso opposto: l'ufficio apre l'allegato della ditta, col proprio accesso e i propri permessi.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { leggiAziendaDocumento } from "../_shared/aziendaDocumento.ts";

const ARCHIVIO = "preventivi-ditte";
const PESO_MASSIMO = 15 * 1024 * 1024;
const ESTENSIONI: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NON_VALIDO = "Questo link non è valido o è scaduto. Chiedete all'impresa di mandarvene uno nuovo.";

type Lettura = { stato: string; azienda: string; ordine: string; ditta: string; richiesta?: { id: string }; risposta?: unknown };

async function impronta(testo: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(testo));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const json = (dati: unknown, status = 200) => new Response(JSON.stringify(dati), {
    status, headers: { ...getCorsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  try {
    if (req.method !== "POST") return json({ error: "Metodo non permesso" }, 405);
    const corpo = await req.json().catch(() => null);
    if (!corpo || typeof corpo !== "object") return json({ error: "Richiesta non valida" }, 400);
    const url = Deno.env.get("SUPABASE_URL")!;
    const opzioni = { auth: { autoRefreshToken: false, persistSession: false } };
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, opzioni);

    if (corpo.azione === "scarica") {
      const Authorization = req.headers.get("Authorization");
      if (!Authorization) return json({ error: "Accedi per aprire l'allegato." }, 401);
      const { azienda, commessa, richiesta } = corpo;
      if (![azienda, commessa, richiesta].every((v) => typeof v === "string" && UUID.test(v))) return json({ error: "Richiesta non valida" }, 400);
      // Col token di chi chiede: è il registro a decidere se può vedere questa commessa.
      const utente = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { ...opzioni, global: { headers: { Authorization } } });
      const { data, error } = await utente.rpc("registro_subappalto", { p_azienda: azienda, p_commessa: commessa, p_operazione: null });
      if (error || !data) return json({ error: "Allegato non disponibile." }, 403);
      const allegato = data.richieste?.find((r: { id: string }) => r.id === richiesta)?.risposta?.allegato;
      // Il percorso sta in un dato che l'ufficio può scrivere: deve comunque essere di questa richiesta.
      if (typeof allegato?.percorso !== "string" || !allegato.percorso.startsWith(`${azienda}/${commessa}/${richiesta}/`) || allegato.percorso.includes(".."))
        return json({ error: "Allegato non disponibile." }, 404);
      const firmato = await db.storage.from(ARCHIVIO).createSignedUrl(allegato.percorso, 60, { download: allegato.nome || true });
      if (firmato.error) return json({ error: "Allegato non disponibile." }, 404);
      return json({ url: firmato.data.signedUrl });
    }

    if (typeof corpo.token !== "string" || !/^[0-9a-f]{64}$/.test(corpo.token)) return json({ error: NON_VALIDO }, 400);
    const chiave = await impronta(corpo.token);
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "ignoto";
    const entro = async (nome: string, limite: number, secondi: number) => {
      const { data, error } = await db.rpc("commercial_booking_rate", { p_bucket: `preventivo-ditta:${nome}`, p_limit: limite, p_seconds: secondi });
      if (error) throw error;
      return data === true;
    };
    if (!(await entro(`ip:${(await impronta(ip)).slice(0, 32)}`, 60, 60))) return json({ error: "Troppi tentativi. Riprovate fra un minuto." }, 429);
    const chiama = (risposta?: unknown) => db.rpc("preventivo_da_link", { p_impronta: chiave, p_risposta: risposta ?? null });

    const { data, error } = await chiama();
    if (error) throw error;
    if (!data) return json({ error: NON_VALIDO }, 404);
    let letto = data as Lettura;
    const cartella = `${letto.azienda}/${letto.ordine}/${letto.richiesta?.id}`;
    const siRisponde = letto.stato === "aperta" || letto.stato === "rifiutata";

    if (corpo.azione === "allegato" || corpo.azione === "rispondi") {
      if (!siRisponde) return json({ error: "Questa richiesta è già chiusa: ricaricate la pagina." }, 409);
      if (!(await entro(`${corpo.azione}:${chiave}`, 20, 3600))) return json({ error: "Troppi tentativi. Riprovate più tardi." }, 429);
    }
    if (corpo.azione === "allegato") {
      const estensione = ESTENSIONI[String(corpo.tipo)];
      if (!estensione) return json({ error: "Vanno bene PDF, JPG e PNG." }, 400);
      if (!(Number(corpo.peso) > 0 && Number(corpo.peso) <= PESO_MASSIMO)) return json({ error: "Il file supera i 15 MB." }, 400);
      const percorso = `${cartella}/${crypto.randomUUID()}.${estensione}`;
      const caricamento = await db.storage.from(ARCHIVIO).createSignedUploadUrl(percorso);
      if (caricamento.error) throw caricamento.error;
      return json({ percorso, token: caricamento.data.token });
    }
    if (corpo.azione === "rispondi") {
      const { rifiuto, prezzi, note, escluse, messaggio, allegato } = corpo.risposta ?? {};
      const risposta: Record<string, unknown> = rifiuto === true ? { rifiuto, messaggio } : { prezzi, note, escluse, messaggio };
      if (allegato && rifiuto !== true) {
        const nomeFile = typeof allegato.percorso === "string" && allegato.percorso.startsWith(`${cartella}/`) ? allegato.percorso.slice(cartella.length + 1) : "";
        if (!/^[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(nomeFile)) return json({ error: "Ricaricate l'allegato e riprovate." }, 400);
        const presenti = await db.storage.from(ARCHIVIO).list(cartella, { search: nomeFile, limit: 1 });
        if (presenti.error || presenti.data?.[0]?.name !== nomeFile) return json({ error: "L'allegato non è arrivato. Ricaricatelo e riprovate." }, 400);
        risposta.allegato = { percorso: allegato.percorso, nome: String(allegato.nome || "allegato").replace(/[\\/\p{Cc}]/gu, "_").slice(0, 200) };
      }
      const esito = await chiama(risposta);
      if (esito.error) {
        // Solo i messaggi scritti da noi per la ditta; il resto è un guasto e resta nel registro.
        if (esito.error.code === "PT409") return json({ error: esito.error.message }, 409);
        if (esito.error.code === "22023") return json({ error: esito.error.message }, 400);
        throw esito.error;
      }
      if (!esito.data) return json({ error: NON_VALIDO }, 404);
      letto = esito.data as Lettura;
    }

    const impresa = await leggiAziendaDocumento(db, letto.azienda);
    return json({
      stato: letto.stato, ditta: letto.ditta, richiesta: letto.richiesta, risposta: letto.risposta,
      impresa: impresa && { nome: impresa.ragione_sociale, logo: impresa.logo_url, telefono: impresa.telefono, email: impresa.email },
    });
  } catch (e) {
    console.error("preventivo-ditta:", e instanceof Error ? e.message : JSON.stringify(e));
    return json({ error: "Qualcosa non ha funzionato. Riprovate fra poco." }, 500);
  }
});
