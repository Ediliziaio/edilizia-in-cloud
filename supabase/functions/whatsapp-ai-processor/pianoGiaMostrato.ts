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

/** La commessa indicata negli argomenti, come id: il modello a volte passa il codice, a volte l'id. */
async function idCommessa(db: Db, companyId: string, args: Record<string, unknown>): Promise<string | null> {
  if (typeof args.order_id === "string" && args.order_id.trim()) return args.order_id.trim();
  const codice = typeof args.commessa_codice === "string" ? args.commessa_codice.trim() : "";
  if (!codice) return null;
  const { data } = await db.from("orders").select("id").eq("company_id", companyId)
    .ilike("order_code", codice.replace(/[\\%_]/g, "\\$&")).is("deleted_at", null).limit(2);
  return Array.isArray(data) && data.length === 1 ? data[0].id : null;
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
  // Stessa commessa anche se una volta è indicata per codice e l'altra per id (07/12/2026).
  const voluta = await idCommessa(db, msg.company_id, argsApplica);
  if (!voluta) return false;
  for (const c of calcoli as { args_json: unknown }[]) {
    if (!c.args_json || typeof c.args_json !== "object") continue;
    if (await idCommessa(db, msg.company_id, c.args_json as Record<string, unknown>) === voluta) return true;
  }
  return false;
}

/**
 * «Ok procedi» (o un «sì» semplice) subito dopo il piano: si applica SENZA il
 * modello (07/12/2026). Prova simulata: col piano di ORD-2026-001 appena
 * mostrato, il modello ha ripreso la richiesta precedente («attività per
 * Giulia»), ha chiesto la conferma con lo strumento sbagliato e il piano non è
 * stato applicato. Qui la strada è fissa, e non costa AI.
 */
const SI_SEMPLICE = /^(?:s[iì]|ok|okay|va bene|certo|d'accordo|perfetto)[\s.!]*$/i;

export function eViaLiberaBreve(testo: string | null | undefined): boolean {
  const t = String(testo ?? "").trim();
  if (!t || t.length > 60) return false;
  return SI_SEMPLICE.test(t) || eViaLibera(t);
}

/** Gli argomenti del piano da applicare, se l'ultimo messaggio del bot era quel piano con la domanda «Applico…?». */
export async function pianoDaApplicareSubito(
  db: Db,
  msg: { id: string; company_id: string; wa_number_id: string | null; from_phone: string },
  adesso = Date.now(),
): Promise<Record<string, unknown> | null> {
  if (!msg.wa_number_id) return null;
  const dal = new Date(adesso - MINUTI * 60_000).toISOString();
  const { data: ultima, error: e0 } = await db.from("whatsapp_messages").select("content_text, created_at")
    .eq("company_id", msg.company_id).eq("wa_number_id", msg.wa_number_id).eq("to_phone", msg.from_phone)
    .eq("direction", "outbound").gte("created_at", dal).order("created_at", { ascending: false }).limit(1);
  const domanda = !e0 && Array.isArray(ultima) ? ultima[0] : null;
  if (!domanda || !/\bapplic(?:o|arlo|are|hiamo)\b[^?]*\?\s*$/i.test(String(domanda.content_text ?? "").trim())) return null;
  const { data: messaggi, error: e1 } = await db.from("whatsapp_messages").select("id")
    .eq("company_id", msg.company_id).eq("wa_number_id", msg.wa_number_id).eq("from_phone", msg.from_phone)
    .eq("direction", "inbound").gte("created_at", dal).neq("id", msg.id).limit(50);
  if (e1 || !messaggi?.length) return null;
  const { data: calcoli, error: e2 } = await db.from("wa_tool_calls").select("args_json, ts")
    .eq("company_id", msg.company_id).eq("tool_name", "calcola_piano_cantiere").eq("result_ok", true)
    .gte("ts", dal).in("wa_message_id", messaggi.map((m: { id: string }) => m.id))
    .order("ts", { ascending: false }).limit(1);
  const calcolo = !e2 && Array.isArray(calcoli) ? calcoli[0] : null;
  // La domanda deve venire DOPO il calcolo: è quel piano che l'utente ha visto.
  if (!calcolo || !calcolo.args_json || typeof calcolo.args_json !== "object" || Date.parse(String(domanda.created_at)) < Date.parse(String(calcolo.ts))) return null;
  const args = calcolo.args_json as Record<string, unknown>;
  if (typeof args.order_id === "string" && args.order_id.trim()) return { order_id: args.order_id.trim() };
  if (typeof args.commessa_codice === "string" && args.commessa_codice.trim()) return { commessa_codice: args.commessa_codice.trim() };
  return null;
}

type ChiamataStrumento = { id: string; type?: string; function: { name: string; arguments: string } };

/**
 * Il modello a volte chiede conferma di uno strumento di Silvio con chiedi_conferma
 * (azione: «applica_piano_cantiere»): chiedi_conferma conosce solo le azioni del bot e
 * rispondeva «Azione non disponibile per questa persona». Lo strumento di Silvio
 * prepara già la sua proposta col Sì/No: si chiama lui, coi parametri indicati.
 * Lo stesso id della chiamata resta, perché il modello riceva la sua risposta.
 */
export function confermaVersoSilvio(
  tc: ChiamataStrumento,
  silvio: Set<string> | undefined,
  bot: Set<string>,
): ChiamataStrumento {
  if (tc.function.name !== "chiedi_conferma" || !silvio) return tc;
  let args: Record<string, unknown>;
  try { args = JSON.parse(tc.function.arguments || "{}"); } catch { return tc; }
  const azione = typeof args?.azione === "string" ? args.azione : "";
  if (!azione || bot.has(azione) || !silvio.has(azione)) return tc;
  const parametri = args.parametri && typeof args.parametri === "object" && !Array.isArray(args.parametri) ? args.parametri : {};
  return { ...tc, function: { name: azione, arguments: JSON.stringify(parametri) } };
}
