import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { errorResponse, jsonResponse } from "./headers.ts";

/**
 * Dopo autenticazione e verifica azienda, prima di letture AI o scritture con
 * service_role. I helper dipendono da auth.uid(): usare il JWT del chiamante,
 * mai quello del worker. Nessuna autorizzazione implicita su errori del DB.
 *
 * Le analisi dei documenti sono dell'ufficio: il cliente del portale si ferma qui, come
 * chi lavora solo in cantiere (24/12/2026).
 */
export async function bloccoScritturaAnalisiDocumentale(
  req: Request,
  companyId: string,
  cors: Record<string, string>,
): Promise<Response | null> {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ") || !authorization.slice(7).trim()) {
    return errorResponse("Autenticazione richiesta.", 401, cors);
  }
  if (!companyId || typeof companyId !== "string") return errorResponse("Azienda non autorizzata.", 403, cors);
  const failure = () => errorResponse("Non è stato possibile verificare i permessi di analisi. Riprova tra poco.", 503, cors);
  try {
    const url = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anonKey) return failure();
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const permissions = await Promise.all([
      userClient.rpc("utente_sola_lettura", { p_company_id: companyId }),
      userClient.rpc("utente_bloccato"), userClient.rpc("e_solo_campo"),
      userClient.rpc("utente_e_cliente_esterno"),
    ]);
    if (permissions.some(p => p.error || typeof p.data !== "boolean")) return failure();
    const [readOnly, blocked, fieldOnly, portalCustomer] = permissions.map(p => p.data);
    if (blocked || fieldOnly || portalCustomer) return errorResponse("Non hai il permesso di avviare questa analisi documentale.", 403, cors);
    if (readOnly) return jsonResponse({ code: "read_only", error: "Il tuo accesso è in sola lettura. Puoi visualizzare le analisi esistenti, ma non avviare una lettura AI o modificare le associazioni." }, 403, cors);
    return null;
  } catch {
    return failure();
  }
}
