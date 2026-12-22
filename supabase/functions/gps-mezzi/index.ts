/**
 * gps-mezzi — le soste dei furgoni dal programma GPS dell'azienda. Geotab o Webfleet.
 *
 *   POST { azione: "collega", fornitore, archivio, utente, password, chiave? }   amministratore: prova l'accesso, poi lo salva cifrato
 *   POST { azione: "giro" }                                   solo cron: gli ultimi tre giorni di ogni azienda
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { resolveEffectiveCompanyId } from "../_shared/effectiveCompany.ts";
import { decrypt, encrypt, getEncryptionKey } from "../_shared/encryption.ts";
import { type Accesso, AccessoNegato, sosteGeotab } from "../_shared/gpsGeotab.ts";
import { sosteWebfleet, TroppePresto } from "../_shared/gpsWebfleet.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type Admin = ReturnType<typeof admin>;
const GIORNO = 86_400_000;
const rete = (u: string, i: RequestInit) => fetch(u, { ...i, redirect: "error", signal: AbortSignal.timeout(45_000) });
const PROGRAMMI = { geotab: sosteGeotab, webfleet: sosteWebfleet };
type Fornitore = keyof typeof PROGRAMMI;

async function scarica(db: Admin, azienda: string, fornitore: Fornitore, accesso: Accesso, giorni: number): Promise<number> {
  const adesso = new Date();
  const soste = await PROGRAMMI[fornitore](accesso, new Date(adesso.getTime() - giorni * GIORNO), adesso, rete);
  for (let i = 0; i < soste.length; i += 500) {
    const { error } = await db.from("gps_soste").upsert(soste.slice(i, i + 500).map((s) => ({ company_id: azienda, ...s })), { onConflict: "company_id,chiave" });
    if (error) throw new Error(error.message);
  }
  // Dove sono stati i furgoni non si tiene per sempre: sei mesi bastano a chiudere i conti.
  await db.from("gps_soste").delete().eq("company_id", azienda).lt("partenza", new Date(adesso.getTime() - 180 * GIORNO).toISOString());
  return soste.length;
}

async function collega(req: Request, corpo: Record<string, unknown>): Promise<Response> {
  const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const db = admin();
  const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!user) return json({ error: "Accedi di nuovo e riprova." }, 401);
  const azienda = await resolveEffectiveCompanyId(db, user.id);
  const { data: puo } = azienda ? await db.rpc("mcp_e_admin_azienda", { p_user: user.id, p_company: azienda }) : { data: false };
  if (!azienda || puo !== true) return json({ error: "Il GPS lo può collegare solo l'amministratore dell'azienda." }, 403);
  const testo = (k: string) => (typeof corpo[k] === "string" ? (corpo[k] as string).slice(0, 200) : "");
  const fornitore: Fornitore = corpo.fornitore === "webfleet" ? "webfleet" : "geotab";
  const accesso: Accesso = { archivio: testo("archivio").trim(), utente: testo("utente").trim(), password: testo("password"), chiave: testo("chiave").trim() };
  if (!accesso.archivio || !accesso.utente || !accesso.password || (fornitore === "webfleet" && !accesso.chiave)) return json({ error: "Compila tutti i campi." }, 400);
  let soste: number;
  try { soste = await scarica(db, azienda, fornitore, accesso, 31); } catch (e) {
    const detto = e instanceof AccessoNegato || e instanceof TroppePresto;
    return json({ error: detto ? (e as Error).message : "Il programma del GPS non risponde: riprova tra qualche minuto." }, detto ? 422 : 502);
  }
  const { error } = await db.from("gps_connessioni").upsert({
    company_id: azienda, fornitore, archivio: accesso.archivio, utente: accesso.utente, segreto_cifrato: await encrypt(JSON.stringify({ password: accesso.password, chiave: accesso.chiave }), getEncryptionKey()),
    stato: "collegato", ultimo_giro: new Date().toISOString(), ultimo_errore: null, occupato_fino: null, collegato_da: user.id,
  }, { onConflict: "company_id" });
  return error ? json({ error: "Collegamento non salvato: riprova." }, 500) : json({ soste });
}

async function giro(): Promise<Response> {
  const db = admin();
  const { data, error } = await db.rpc("gps_prendi", { p_max: 10 });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  let fatte = 0;
  const fine = Date.now() + 100_000;
  for (const c of (data ?? []) as { company_id: string; fornitore: Fornitore; archivio: string; utente: string; segreto_cifrato: string }[]) {
    const esito: Record<string, unknown> = { occupato_fino: null };
    if (Date.now() < fine) {
      try {
        const segreto = JSON.parse(await decrypt(c.segreto_cifrato, getEncryptionKey())) as { password: string; chiave?: string };
        await scarica(db, c.company_id, c.fornitore, { archivio: c.archivio, utente: c.utente, ...segreto }, 3);
        esito.ultimo_errore = null; fatte++;
      } catch (e) {
        esito.ultimo_errore = e instanceof AccessoNegato ? e.message : "Il programma del GPS non risponde: riprovo da solo.";
        if (e instanceof AccessoNegato) esito.stato = "da_ricollegare";
      }
    }
    await db.from("gps_connessioni").update(esito).eq("company_id", c.company_id).eq("stato", "collegato").eq("segreto_cifrato", c.segreto_cifrato);
  }
  return Response.json({ aziende: fatte });
}

serveConMetricheRapida("gps-mezzi", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: getCorsHeaders(req) });
  const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (corpo.azione === "collega") return collega(req, corpo);
  if (corpo.azione === "giro") return cronSecretValido(req) ? giro() : Response.json({ error: "Non autorizzato" }, { status: 401 });
  return Response.json({ error: "Azione non prevista" }, { status: 400 });
});
