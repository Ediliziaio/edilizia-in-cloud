/**
 * modulo-traduci-etichette — Le etichette, gli aiuti, le opzioni e le voci che l'azienda ha aggiunto al
 * rapportino o al verbale, tradotti nelle lingue del cantiere. È una PROPOSTA: l'editor la mette nei campi e
 * l'azienda la corregge a mano prima di salvare. Qui non si salva niente.
 *
 * Input:  { company_id, testi: [frasi italiane], lingue: [codici] }  (al massimo 120 testi, 10 lingue)
 * Output: { success, traduzioni: { "<italiano>": { "<lingua>": "<testo>" } }, ai_meta }
 *
 * L'azienda che paga la decide il server: `requireCompanyAccess` controlla che chi chiama sia di
 * quell'azienda, e il permesso è quello che serve per cambiare il modulo («Configurazione Ordini» in
 * modifica). Gli errori del provider (credito finito, chiave rifiutata) li segnala aiRouterComplete con
 * segnalaErroreAI nel catch di ogni tentativo.
 */
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { leggiJson } from "../_shared/distintaAI.ts";
import { MAX_TRADUZIONE } from "../_shared/moduliCantiere.ts";
import { LINGUE, MAX_LINGUE, MAX_TESTI, PROMPT, messaggio, pulisciTraduzioni } from "../_shared/moduliTraduzioniAI.ts";

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);
    const body = await req.json().catch(() => ({}));
    const companyId = String(body?.company_id ?? "");
    const testi: string[] = (Array.isArray(body?.testi) ? body.testi : [])
      .map((t: unknown) => String(t ?? "").trim().slice(0, MAX_TRADUZIONE))
      .filter((t: string) => !!t);
    const lingue: string[] = [...new Set((Array.isArray(body?.lingue) ? body.lingue : [])
      .map((l: unknown) => String(l ?? ""))
      .filter((l: string) => l in LINGUE) as string[])];
    const unici = [...new Set(testi)];
    if (!companyId) return errorResponse("company_id obbligatorio", 400, cors);
    if (!unici.length) return errorResponse("Non c'è niente da tradurre: scrivi prima i nomi dei campi.", 400, cors);
    if (!lingue.length) return errorResponse("Nessuna lingua da tradurre", 400, cors);
    if (unici.length > MAX_TESTI) return errorResponse(`Al massimo ${MAX_TESTI} testi per volta`, 400, cors);
    if (lingue.length > MAX_LINGUE) return errorResponse(`Al massimo ${MAX_LINGUE} lingue per volta`, 400, cors);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, cors);

    const { data: puo } = await supabaseAdmin.rpc("has_permission_for_company", {
      _user_id: userId, _permission: "can_edit_settings_orders", _company_id: companyId,
    });
    if (puo !== true) return errorResponse("Non hai il permesso di cambiare il modulo del cantiere", 403, cors);

    const idempotencyKey = await buildStableAiIdempotencyKey("modulo_traduci_etichette", [
      companyId, PROMPT, messaggio(unici, lingue),
    ]);
    const ai = await aiRouterComplete({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: supabaseAdmin as any,
      taskKey: "modulo_traduci_etichette",
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: messaggio(unici, lingue) },
      ],
      params: { temperature: 0, max_tokens: Math.min(16000, 600 + unici.length * lingue.length * 40) },
      responseFormat: { type: "json_object" },
      companyId,
      userId,
      idempotencyKey,
      // Lo stesso modulo tradotto due volte non deve costare due volte: i testi sono gli stessi e la
      // risposta non dipende da altro.
      cacheTtlDays: 30,
      cacheSoloSeFinita: true,
      motivo: "traduzione delle etichette del modulo di cantiere",
    });

    if (["length", "max_tokens"].includes(String(ai.rawResponse?.choices?.[0]?.finish_reason ?? ""))) {
      return errorResponse("Risposta interrotta: traduci meno campi o meno lingue per volta.", 502, cors);
    }
    const traduzioni = pulisciTraduzioni(leggiJson(ai.content ?? ""), unici, lingue);
    if (!Object.keys(traduzioni).length) return errorResponse("Non ho ricevuto nessuna traduzione: riprova.", 502, cors);

    return jsonResponse({
      success: true,
      traduzioni,
      ai_meta: { model_used: ai.modelUsed, tokens: ai.totalTokens, costo_eur: ai.costBilledEur },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});
