/**
 * «Ok procedi» dopo aver visto il piano: non si richiede il permesso (07/12/2026).
 *
 * Florin: «se ho scritto ok procedi non mi devi richiedere un'altra volta il
 * permesso». Vale SOLO per applica_piano_cantiere, e solo se:
 *  - il messaggio è un via libera esplicito («procedi», «applicalo»…);
 *  - negli ultimi 30 minuti, su questo numero e da questo telefono, il bot ha
 *    calcolato davvero il piano della STESSA commessa (calcola_piano_cantiere
 *    riuscito, registrato in wa_tool_calls).
 * Altrimenti resta il Sì/No. Il piano applicato si ricalcola uguale sul server.
 */
// deno-lint-ignore no-explicit-any
type Db = any;

const VIA_LIBERA = /\b(?:procedi|procediamo|applica(?:lo|la|li)?|applica il piano|esegui|vai pure|fallo|confermo|s[iì],? (?:applica|procedi))\b/i;
const MINUTI = 30;

export function eViaLibera(testo: string | null | undefined): boolean {
  return VIA_LIBERA.test(String(testo ?? ""));
}

function stessaCommessa(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const codice = (x: Record<string, unknown>) => typeof x.commessa_codice === "string" ? x.commessa_codice.trim().toUpperCase() : "";
  const id = (x: Record<string, unknown>) => typeof x.order_id === "string" ? x.order_id.trim() : "";
  return (!!codice(a) && codice(a) === codice(b)) || (!!id(a) && id(a) === id(b));
}

export async function pianoGiaMostrato(
  db: Db,
  msg: { company_id: string; wa_number_id: string | null; from_phone: string },
  argsApplica: Record<string, unknown>,
  adesso = Date.now(),
): Promise<boolean> {
  if (!msg.wa_number_id) return false;
  const dal = new Date(adesso - MINUTI * 60_000).toISOString();
  const { data: messaggi, error: e1 } = await db.from("whatsapp_messages").select("id")
    .eq("company_id", msg.company_id).eq("wa_number_id", msg.wa_number_id).eq("from_phone", msg.from_phone)
    .eq("direction", "inbound").gte("created_at", dal).limit(50);
  if (e1 || !messaggi?.length) return false;
  const { data: calcoli, error: e2 } = await db.from("wa_tool_calls").select("args_json")
    .eq("company_id", msg.company_id).eq("tool_name", "calcola_piano_cantiere").eq("result_ok", true)
    .gte("ts", dal).in("wa_message_id", messaggi.map((m: { id: string }) => m.id));
  if (e2 || !calcoli?.length) return false;
  return calcoli.some((c: { args_json: unknown }) =>
    c.args_json && typeof c.args_json === "object" && stessaCommessa(c.args_json as Record<string, unknown>, argsApplica));
}
