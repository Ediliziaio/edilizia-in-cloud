// Chi chiama può fare QUESTA cosa? (27/12/2026)
//
// Le funzioni lavorano con la chiave di servizio, dove le regole del database non valgono:
// controllare solo che la persona sia dell'azienda (requireCompanyAccess, canAccessCompany)
// lascia passare anche chi nell'app quella cosa non può né vederla né farla. Qui la domanda
// si fa al database col token di chi chiama, così la regola resta una sola: quella delle
// schermate. Un errore di lettura non è un sì: si risponde 503 e non si procede.
//
// x-azienda-scheda: chi lavora in più aziende è giudicato in quella della richiesta. Il
// database la accetta solo se la persona ci lavora davvero.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Intestazioni = Record<string, string>;
interface Esito { data: unknown; error: unknown }
/** Il minimo che serve del client: nelle prove se ne passa uno finto. */
export interface ClientChiamante {
  rpc(nome: string, argomenti: Record<string, unknown>): PromiseLike<Esito>;
  // deno-lint-ignore no-explicit-any
  from(tabella: string): any;
}

export function clientDelChiamante(req: Request, companyId: string): ClientChiamante {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "", "x-azienda-scheda": companyId } },
    auth: { autoRefreshToken: false, persistSession: false },
  }) as unknown as ClientChiamante;
}

function rifiuto(messaggio: string, stato: number, cors: Intestazioni): Response {
  return new Response(JSON.stringify({ error: messaggio }), {
    status: stato, headers: { ...cors, "Content-Type": "application/json" },
  });
}
const NON_VERIFICATO = "Non riesco a verificare i tuoi permessi: riprova tra poco.";

/** Basta una delle regole del database (funzioni sì/no che guardano chi chiama). */
export async function richiediRegola(
  client: ClientChiamante,
  regole: Array<{ nome: string; argomenti: Record<string, unknown> }>,
  cosa: string,
  cors: Intestazioni,
): Promise<void> {
  const esiti = await Promise.all(regole.map((r) => client.rpc(r.nome, r.argomenti)));
  if (esiti.some((e) => !e.error && e.data === true)) return;
  if (esiti.some((e) => e.error)) throw rifiuto(NON_VERIFICATO, 503, cors);
  throw rifiuto(`Non hai il permesso per ${cosa}.`, 403, cors);
}

/**
 * Basta uno dei permessi, nell'azienda indicata. Come le regole delle tabelle:
 * aziende_con_permesso (vale anche per venditori e altri ruoli senza «company_staff», che
 * has_permission_for_company rifiuterebbe), super admin sempre, utente bloccato mai.
 */
export async function richiediPermesso(
  client: ClientChiamante,
  userId: string,
  companyId: string,
  permessi: string[],
  cosa: string,
  cors: Intestazioni,
): Promise<void> {
  const [bloccato, superAdmin, ...elenchi] = await Promise.all([
    client.rpc("utente_bloccato", {}),
    client.rpc("has_role", { _user_id: userId, _role: "super_admin" }),
    ...permessi.map((p) => client.rpc("aziende_con_permesso", { _permission: p })),
  ]);
  if (bloccato.error) throw rifiuto(NON_VERIFICATO, 503, cors);
  if (bloccato.data !== true) {
    if (!superAdmin.error && superAdmin.data === true) return;
    if (elenchi.some((e) => !e.error && Array.isArray(e.data) && e.data.includes(companyId))) return;
    if (superAdmin.error || elenchi.some((e) => e.error)) throw rifiuto(NON_VERIFICATO, 503, cors);
  }
  throw rifiuto(`Non hai il permesso per ${cosa}.`, 403, cors);
}

/** Per chi scrive: l'accesso «in sola lettura» (staff_permissions.sola_lettura) non basta. */
export async function richiediScrittura(client: ClientChiamante, companyId: string, cors: Intestazioni): Promise<void> {
  const { data, error } = await client.rpc("utente_sola_lettura", { p_company_id: companyId });
  if (error) throw rifiuto(NON_VERIFICATO, 503, cors);
  if (data === true) throw rifiuto("Il tuo accesso è in sola lettura.", 403, cors);
}

/** Le righe, fra quelle chieste, che chi chiama vedrebbe anche nell'app. */
export async function righeVisibili(
  client: ClientChiamante, tabella: string, ids: string[], cors: Intestazioni,
): Promise<string[]> {
  if (!ids.length) return [];
  const { data, error } = await client.from(tabella).select("id").in("id", ids);
  if (error) throw rifiuto(NON_VERIFICATO, 503, cors);
  return ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
}

/** 404 come se non esistesse: non si conferma che la riga c'è a chi non può vederla. */
export async function richiediRigaVisibile(
  client: ClientChiamante, tabella: string, id: string, messaggio: string, cors: Intestazioni,
): Promise<void> {
  if (!(await righeVisibili(client, tabella, [id], cors)).includes(id)) throw rifiuto(messaggio, 404, cors);
}
