/**
 * google-drive — collega il Google Drive dell'azienda e ci copia i documenti delle commesse.
 *
 *   POST ?action=start      amministratore → { url } della pagina di consenso
 *   GET  ?action=callback   ritorno da Google → pagina che chiude la finestra
 *   POST ?action=giro       solo cron: qualche azienda per volta, dalla meno recente
 *
 * Permesso chiesto a Google: `drive.file`, cioè solo le cartelle e i file creati da qui.
 * Finché `platform_settings.google_drive_attivo` non è «true» il collegamento non parte.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { resolveEffectiveCompanyId } from "../_shared/effectiveCompany.ts";
import { decrypt, encrypt, getEncryptionKey } from "../_shared/encryption.ts";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { type Archivio, copiatore, type Documento, type Elemento, Fermo } from "../_shared/googleDriveCopia.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { creaStateFirmato, leggiStateFirmato } from "../_shared/oauthState.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";

const PERMESSO = "https://www.googleapis.com/auth/drive.file";
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const CHIAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = () => createClient(URL_SB, CHIAVE);
type Admin = ReturnType<typeof admin>;
const DURATA_GIRO = 100_000;
const SETTIMANA = 7 * 86_400_000;

interface Connessione {
  company_id: string; google_sub: string | null; accesso_cifrato: string | null; rinnovo_cifrato: string; accesso_scade: string | null; ultima_copia_dati: string | null;
}

async function credenziali() {
  const id = await getPlatformSetting("google_drive_client_id", "GOOGLE_DRIVE_CLIENT_ID");
  const segreto = await getPlatformSetting("google_drive_client_secret", "GOOGLE_DRIVE_CLIENT_SECRET");
  if (id && segreto) return { id, segreto };
  // Stesso progetto Google del calendario: basta aggiungere lì il ritorno e il permesso.
  return {
    id: await getPlatformSetting("google_calendar_client_id", "GOOGLE_CALENDAR_CLIENT_ID"),
    segreto: await getPlatformSetting("google_calendar_client_secret", "GOOGLE_CALENDAR_CLIENT_SECRET"),
  };
}
const attivo = async () => (await getPlatformSetting("google_drive_attivo", "GOOGLE_DRIVE_ATTIVO") ?? "").replace(/"/g, "").trim().toLowerCase() === "true";

async function ritorno(): Promise<string> {
  const base = (await getPlatformSetting("google_oauth_callback_base", "GOOGLE_OAUTH_CALLBACK_BASE") ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\//i.test(base) ? `${base}/google-drive?action=callback` : `${URL_SB}/functions/v1/google-drive?action=callback`;
}

/** Google chiude qui la finestra: la pagina dell'app avvisa chi l'ha aperta. */
function chiudi(esito: "ok" | "error", message?: string, origine?: string): Response {
  const sito = (origine ?? Deno.env.get("SITE_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");
  const q = new URLSearchParams({ servizio: "google-drive", status: esito, ...(message ? { message } : {}) });
  return new Response(null, { status: 302, headers: { Location: `${sito}/azienda/impostazioni/integrazioni/gbp-callback?${q}` } });
}

async function eAdmin(db: Admin, utente: string, azienda: string): Promise<boolean> {
  const { data, error } = await db.rpc("mcp_e_admin_azienda", { p_user: utente, p_company: azienda });
  return !error && data === true;
}

async function chiediToken(campi: Record<string, string>) {
  const { id, segreto } = await credenziali();
  if (!id || !segreto) throw new Fermo("Google Drive non è ancora attivo per il gestionale.", "aspetta", 60);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: segreto, ...campi }), signal: AbortSignal.timeout(15_000),
  });
  if (r.ok) return await r.json() as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
  const testo = await r.text();
  if (/invalid_grant/.test(testo)) throw new Fermo("Google ha chiuso il collegamento: va ricollegato.", "da_ricollegare");
  console.error("[google-drive] token rifiutato", r.status);
  throw new Fermo("Google non risponde: la copia riprende da sola.", "aspetta", 15);
}

async function start(req: Request): Promise<Response> {
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const db = admin();
  const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!user) return json({ error: "Accedi di nuovo e riprova." }, 401);
  const azienda = await resolveEffectiveCompanyId(db, user.id);
  if (!azienda || !(await eAdmin(db, user.id, azienda))) return json({ error: "Google Drive lo può collegare solo l'amministratore dell'azienda." }, 403);
  const { id } = await credenziali();
  if (!id || !(await attivo())) return json({ error: "Il collegamento con Google Drive non è ancora attivo." }, 409);
  const state = await creaStateFirmato({ userId: user.id, companyId: azienda, appOrigin: req.headers.get("origin") ?? undefined });
  const q = new URLSearchParams({
    client_id: id, redirect_uri: await ritorno(), response_type: "code", scope: `openid email ${PERMESSO}`, access_type: "offline", prompt: "consent select_account", state,
  });
  return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
}

async function callback(url: URL): Promise<Response> {
  const state = await leggiStateFirmato(url.searchParams.get("state") ?? "");
  if (!state) return chiudi("error", "Collegamento scaduto: riprova.");
  const codice = url.searchParams.get("code");
  if (!codice) return chiudi("error", "Non hai dato il permesso a Google.", state.appOrigin);
  const db = admin();
  if (!(await eAdmin(db, state.userId, state.companyId))) return chiudi("error", "Lo può collegare solo l'amministratore dell'azienda.", state.appOrigin);
  try {
    const t = await chiediToken({ code: codice, redirect_uri: await ritorno(), grant_type: "authorization_code" });
    // Su Google la casella si può togliere e proseguire: senza questo permesso non si crea niente.
    if (!t.scope?.split(" ").includes(PERMESSO)) return chiudi("error", "Manca il permesso su Google Drive: riprova e lascia la spunta.", state.appOrigin);
    if (!t.refresh_token) return chiudi("error", "Google non ha confermato il collegamento: riprova.", state.appOrigin);
    const chi = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(15_000) });
    const utente = chi.ok ? await chi.json() as { sub?: string; email?: string } : {};
    if (!utente.sub) return chiudi("error", "Google non ha risposto: riprova.", state.appOrigin);
    const { data: prima } = await db.from("google_drive_connessioni").select("google_sub").eq("company_id", state.companyId).maybeSingle();
    // Un altro account, o la cartella principale buttata via: si riparte da capo.
    const daCapo = !!prima && (prima.google_sub !== utente.sub || await radiceSparita(db, state.companyId, t.access_token));
    if (daCapo) {
      const { error } = await db.from("google_drive_elementi").delete().eq("company_id", state.companyId);
      if (error) throw error;
    }
    const k = getEncryptionKey();
    const { error } = await db.from("google_drive_connessioni").upsert({
      company_id: state.companyId, collegato_da: state.userId, google_sub: utente.sub, email: utente.email ?? null,
      accesso_cifrato: await encrypt(t.access_token, k), rinnovo_cifrato: await encrypt(t.refresh_token, k),
      accesso_scade: new Date(Date.now() + t.expires_in * 1000).toISOString(), stato: "collegato", ultimo_errore: null, ultimo_giro: null, fermo_fino: null, occupato_fino: null,
      // Anche la copia settimanale dei dati: senza, nella cartella nuova mancherebbe fino a sette giorni.
      ...(daCapo ? { ultima_copia_dati: null } : {}),
    }, { onConflict: "company_id" });
    if (error) throw error;
    return chiudi("ok", undefined, state.appOrigin);
  } catch (e) {
    console.error("[google-drive] collegamento non riuscito:", e instanceof Error ? e.message : e);
    return chiudi("error", e instanceof Fermo ? e.message : "Collegamento non salvato: riprova.", state.appOrigin);
  }
}

async function radiceSparita(db: Admin, azienda: string, token: string): Promise<boolean> {
  const { data } = await db.from("google_drive_elementi").select("drive_id").eq("company_id", azienda).eq("chiave", "cartella:radice").maybeSingle();
  if (!data) return false;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${data.drive_id}?fields=trashed`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  if (r.status === 404) return true;
  return r.ok && (await r.json() as { trashed?: boolean }).trashed === true;
}

function archivio(db: Admin, azienda: string): Archivio {
  const ok = <T,>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };
  return {
    daCopiare: async (max) => ok(await db.rpc("google_drive_da_copiare", { p_company: azienda, p_max: max })) as Documento[],
    elementi: async (chiavi) => ok(await db.from("google_drive_elementi").select("chiave, drive_id, impronta").eq("company_id", azienda).in("chiave", chiavi)) as Elemento[],
    salva: async (e) => { ok(await db.from("google_drive_elementi").upsert({ company_id: azienda, ...e }, { onConflict: "company_id,chiave" })); },
    dimentica: async (chiavi) => { ok(await db.from("google_drive_elementi").delete().eq("company_id", azienda).in("chiave", chiavi)); },
    leggi: async (bucket, path, da, a) => {
      const dove = `${URL_SB}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
      const r = await fetch(dove, { headers: { Authorization: `Bearer ${CHIAVE}`, apikey: CHIAVE, Range: `bytes=${da}-${a}` }, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error("Il file non si legge dal gestionale");
      return new Uint8Array(await r.arrayBuffer());
    },
  };
}

async function giroAzienda(db: Admin, c: Connessione, scade: () => boolean) {
  const fine: Record<string, unknown> = { occupato_fino: null, ultimo_errore: null, fermo_fino: null };
  let copiati = 0;
  try {
    const k = getEncryptionKey();
    let token: string;
    if (c.accesso_cifrato && c.accesso_scade && Date.parse(c.accesso_scade) > Date.now() + 5 * 60_000) token = await decrypt(c.accesso_cifrato, k);
    else {
      const t = await chiediToken({ refresh_token: await decrypt(c.rinnovo_cifrato, k), grant_type: "refresh_token" });
      token = t.access_token;
      Object.assign(fine, { accesso_cifrato: await encrypt(token, k), accesso_scade: new Date(Date.now() + t.expires_in * 1000).toISOString() });
    }
    const lavoro = copiatore(token, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(60_000) }), archivio(db, c.company_id));
    copiati = (await lavoro.giro(60, scade)).copiati;
    if (!scade() && (!c.ultima_copia_dati || Date.now() - Date.parse(c.ultima_copia_dati) > SETTIMANA)) {
      const { data, error } = await db.rpc("google_drive_dati", { p_company: c.company_id });
      if (error) throw new Error(error.message);
      if (await lavoro.dati(data as { nome: string; contenuto: string }[])) fine.ultima_copia_dati = new Date().toISOString();
    }
  } catch (e) {
    fine.ultimo_errore = e instanceof Fermo ? e.message : "La copia si è interrotta: riprende da sola.";
    if (e instanceof Fermo && e.tipo === "da_ricollegare") fine.stato = "da_ricollegare";
    else fine.fermo_fino = new Date(Date.now() + (e instanceof Fermo ? e.minuti : 15) * 60_000).toISOString();
    console.error("[google-drive] giro interrotto", c.company_id, e instanceof Error ? e.message : e);
  }
  // Chi si è scollegato durante il giro resta scollegato, e il nuovo accesso non torna in archivio.
  await db.from("google_drive_connessioni").update(fine).eq("company_id", c.company_id).eq("stato", "collegato").eq("rinnovo_cifrato", c.rinnovo_cifrato);
  return { copiati, errore: fine.ultimo_errore };
}

async function giro(): Promise<Response> {
  const db = admin();
  const inizio = Date.now();
  const scade = () => Date.now() - inizio > DURATA_GIRO;
  const { data, error } = await db.rpc("google_drive_prendi", { p_max: 3 });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const esiti = [];
  for (const c of (data ?? []) as Connessione[]) {
    if (scade()) { await db.from("google_drive_connessioni").update({ occupato_fino: null }).eq("company_id", c.company_id); continue; }
    esiti.push(await giroAzienda(db, c, scade));
  }
  return Response.json({ aziende: esiti.length, copiati: esiti.reduce((s, e) => s + e.copiati, 0), con_errore: esiti.filter((e) => e.errore).length });
}

serveConMetricheRapida("google-drive", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const url = new URL(req.url);
  const azione = url.searchParams.get("action");
  if (azione === "callback" && req.method === "GET") return callback(url);
  if (azione === "start" && req.method === "POST") return start(req);
  if (azione === "giro" && req.method === "POST") return cronSecretValido(req) ? giro() : Response.json({ error: "Non autorizzato" }, { status: 401 });
  return Response.json({ error: "Azione non prevista" }, { status: 400 });
});
