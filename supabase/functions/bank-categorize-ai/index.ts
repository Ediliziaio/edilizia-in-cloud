import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { extractJsonFromLLM } from "../_shared/extractJson.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { aiRouterComplete } from "../_shared/aiRouter.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { clientDelChiamante, richiediRegola } from "../_shared/permessoChiamante.ts";

/**
 * bank-categorize-ai: Categorizza transazioni ambigue usando Claude API.
 * Prende transazioni con categoria "Non categorizzata" o "Entrata" generica
 * e chiede a Claude di assegnare la categoria corretta.
 * Opzionalmente aggiorna le bank_categorization_rules per apprendimento.
 */

const CATEGORIES = [
  "Stipendi", "Affitti", "Fornitori", "Tasse & Tributi", "Utenze",
  "Assicurazioni", "Ristorazione", "Trasferte", "Bancario", "Clienti", "Entrata",
];

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);

    const body = await req.json().catch(() => ({}));
    let companyId = body.company_id;
    const limit = body.limit || 20;
    const learnRules = body.learn_rules !== false; // default true

    if (!companyId) {
      const { data: profile } = await supabaseAdmin.from("profiles").select("company_id").eq("id", userId).single();
      companyId = profile?.company_id;
    }
    if (!companyId) return errorResponse("No company", 400, cors);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, cors);
    await richiediRegola(clientDelChiamante(req, companyId), [{ nome: "puo_riconciliare_banca", argomenti: { p_company: companyId } }], "modificare i movimenti bancari", cors);

    // Recupera API key Claude
    // claude_api_key non più richiesta — aiRouter usa OPENROUTER_API_KEY
    // (mantenuto check soft per backward-compat)

    // Transazioni da categorizzare: senza categoria (NULL) o generiche.
    const { data: transactions } = await supabaseAdmin
      .from("bank_transactions")
      .select("id, description, creditor_name, debtor_name, amount, transaction_type, category")
      .eq("company_id", companyId)
      .or("category.is.null,category.eq.Non categorizzata,category.eq.Entrata")
      .order("booking_date", { ascending: false })
      .limit(limit);

    if (!transactions || transactions.length === 0) {
      return jsonResponse({ success: true, categorized: 0, message: "Nessuna transazione da categorizzare" }, 200, cors);
    }

    // Regole custom esistenti (per contesto)
    const { data: customRules } = await supabaseAdmin
      .from("bank_categorization_rules")
      .select("match_value, category")
      .eq("company_id", companyId)
      .eq("auto_apply", true)
      .limit(50);

    // Prepara il prompt
    const txList = transactions.map((tx: any, i: number) => (
      `${i + 1}. "${tx.description || "N/A"}" | Creditore: "${tx.creditor_name || "N/A"}" | Debitore: "${tx.debtor_name || "N/A"}" | Importo: ${tx.amount}€ | Tipo: ${tx.transaction_type}`
    )).join("\n");

    const rulesContext = (customRules || []).length > 0
      ? `\nRegole personalizzate dell'azienda:\n${customRules!.map((r: any) => `- "${r.match_value}" → ${r.category}`).join("\n")}\n`
      : "";

    const prompt = `Sei un esperto contabile italiano. Categorizza queste transazioni bancarie.

Categorie disponibili: ${CATEGORIES.join(", ")}
${rulesContext}
Transazioni da categorizzare:
${txList}

Rispondi SOLO con JSON valido:
{ "items": [ { "index": numero, "category": "NomeCategoria", "confidence": 0-100, "pattern": "pattern suggerito per regola futura" } ] }
Esempio: {"items":[{"index":1,"category":"Utenze","confidence":95,"pattern":"ENEL ENERGIA"}]}`;

    // Migrato ad aiRouter: routing OpenRouter + charge_ai_call + ledger SuperAdmin
    let responseText = "";
    try {
      const idempotencyKey = await buildStableAiIdempotencyKey("bank_categorize", [
        companyId,
        userId,
        transactions.map((tx: any) => ({
          id: tx.id,
          description: tx.description,
          creditor_name: tx.creditor_name,
          debtor_name: tx.debtor_name,
          amount: tx.amount,
          category: tx.category,
        })),
        customRules ?? [],
      ]);
      const result = await aiRouterComplete({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supabase: supabaseAdmin as any,
        taskKey: "bank_categorize",
        messages: [{ role: "user", content: prompt }],
        params: { temperature: 0.1, max_tokens: 2000 },
        responseFormat: { type: "json_object" },
        companyId,
        userId,
        idempotencyKey,
        // Movimenti ricorrenti identici (stesso prompt) → risposta dalla
        // cache senza richiamare il modello (audit AI 2026-06).
        cacheTtlDays: 90,
      });
      responseText = result.content;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("timeout") || msg.toLowerCase().includes("aborted")) {
        return jsonResponse({ success: false, error: "Timeout servizio AI" }, 504, cors);
      }
      throw new Error(`AI Router error: ${msg}`);
    }

    // P2-4: extractJsonFromLLM gestisce fence markdown + prosa + array.
    let results: Array<{ index: number; category: string; confidence: number; pattern?: string }>;
    try {
      const parsed = extractJsonFromLLM(responseText) as
        | Array<{ index: number; category: string; confidence: number; pattern?: string }>
        | { items?: Array<{ index: number; category: string; confidence: number; pattern?: string }> };
      results = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
    } catch {
      return jsonResponse({ success: false, error: "Risposta AI non parsabile", raw: responseText }, 200, cors);
    }
    let categorized = 0;
    let rulesCreated = 0;

    for (const result of results) {
      const tx = transactions[result.index - 1];
      if (!tx || !CATEGORIES.includes(result.category)) continue;

      // Aggiorna la transazione
      await supabaseAdmin
        .from("bank_transactions")
        .update({ category: result.category })
        .eq("id", tx.id)
        .eq("company_id", companyId);
      categorized++;

      // Crea regola se confidence alta e learn_rules attivo
      if (learnRules && result.confidence >= 85 && result.pattern) {
        const matchValue = result.pattern.trim().toUpperCase();
        // Controlla se esiste già (stesso testo da cercare)
        const { count } = await supabaseAdmin
          .from("bank_categorization_rules")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .ilike("match_value", matchValue);

        if ((count ?? 0) === 0) {
          await supabaseAdmin.from("bank_categorization_rules").insert({
            company_id: companyId,
            match_value: matchValue,
            match_field: "any",
            match_type: "contains",
            category: result.category,
            category_icon: getCategoryIcon(result.category),
            priority: 50, // priorità media per regole AI
            auto_apply: true,
            is_case_sensitive: false,
          });
          rulesCreated++;
        }
      }
    }

    return jsonResponse({
      success: true,
      categorized,
      rules_created: rulesCreated,
      total_processed: transactions.length,
    }, 200, cors);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("bank-categorize-ai error:", e);
    return errorResponse(e instanceof Error ? e.message : String(e), 500, getCorsHeaders(req));
  }
});

function getCategoryIcon(category: string): string {
  const map: Record<string, string> = {
    Stipendi: "Users", Affitti: "Home", Fornitori: "Package",
    "Tasse & Tributi": "FileText", Utenze: "Zap", Assicurazioni: "Shield",
    Ristorazione: "UtensilsCrossed", Trasferte: "Plane", Bancario: "Landmark",
    Clienti: "TrendingUp", Entrata: "ArrowDownLeft",
  };
  return map[category] || "HelpCircle";
}
