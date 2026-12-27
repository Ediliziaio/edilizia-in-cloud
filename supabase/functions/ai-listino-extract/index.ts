/**
 * Sprint C — Catalogo Esteso
 * Edge Function: ai-listino-extract
 *
 * Estrae righe di listino da un PDF caricato in storage (bucket "listini-tmp")
 * usando OpenAI GPT-4o. Logga l'uso in ai_usage_logs.
 *
 * Body payload:
 *   {
 *     storage_path: "user_id/<filename>.pdf",
 *     object_type: "product" | "tariffa",
 *     max_pages?: number   // default 10
 *   }
 *
 * Output:
 *   {
 *     rows: Array<{ code, name, unit, cost, list_price, ...}>,
 *     confidence: number,
 *     lettura: { pagine_mancanti, pagine_parziali, … },   // cosa NON è stato letto
 *     tokens: { input, output },
 *     cost_cents: number
 *   }
 */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { resolveEffectiveCompanyId as resolveCompanyId } from "../_shared/effectiveCompany.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { percorsoStorageSicuro } from "../_shared/storageAmmesso.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { type ControlliRighe, testoPerControllo, valoriAssenti, type ValoreLetto } from "../_shared/controlliSenzaAi.ts";
import { num } from "../_shared/controlliDocumento.ts";
import { sha256Hex } from "../_shared/improntaDocumento.ts";
import { leggiAPagine, notaPagine, preparaPdfAPagine, riepilogoLettura, righeLette, sommaToken } from "../_shared/letturaAPagine.ts";

/** Un listino fitto riempie da solo una risposta: due pagine per volta. */
const PAGINE_BLOCCO = 2;

interface ExtractPayload {
  storage_path: string;
  object_type?: "product" | "tariffa";
  max_pages?: number;
  /** Chi chiama da un'altra funzione ha già consumato parte dei 150 secondi: può solo accorciare. */
  tempo_ms?: number;
}

// Prezzi (USD) GPT-4o @ Apr 2026
const GPT4O_INPUT_PER_1M = 2.5; // $/M input tokens
const GPT4O_OUTPUT_PER_1M = 10.0; // $/M output tokens
const USD_TO_EUR_CENTS = 92; // stima: 1 USD ≈ 0.92 EUR = 92 cents

function estimateCostCents(tokensIn: number, tokensOut: number): number {
  const usd = (tokensIn / 1_000_000) * GPT4O_INPUT_PER_1M + (tokensOut / 1_000_000) * GPT4O_OUTPUT_PER_1M;
  const eurCents = usd * USD_TO_EUR_CENTS;
  return Math.round(eurCents * 10000) / 10000; // 4 decimali
}

// ─────────────────────────────────────────────────────────────────────────────

async function downloadPdf(supabaseAdmin: any, storagePath: string): Promise<Uint8Array> {
  const { data, error } = await supabaseAdmin.storage.from("listini-tmp").download(storagePath);
  if (error || !data) throw new Error(`Download storage error: ${error?.message ?? "empty"}`);
  return new Uint8Array(await data.arrayBuffer());
}

// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `Sei un assistente esperto nell'estrazione di dati strutturati da listini prezzi PDF del settore edilizia/serramenti.

TASK: leggi il PDF fornito e ritorna un JSON con la lista di articoli estratti.

STRUTTURA OUTPUT:
{
  "rows": [
    {
      "code": "string | null",        // codice articolo
      "name": "string",               // descrizione articolo (OBBLIGATORIO)
      "category": "string | null",    // categoria se deducibile
      "unit": "string | null",        // UM (pz/kg/m/mq)
      "base_price": "number | null",  // prezzo base / listino
      "list_price": "number | null",  // prezzo vendita
      "cost": "number | null",        // costo se presente
      "vat_rate": "number | null",    // aliquota IVA
      "notes": "string | null"        // note
    }
  ],
  "confidence": "number",             // 0..1 qualità estrazione
  "detected_supplier": "string | null" // nome fornitore rilevato nel listino
}

REGOLE:
- Non inventare codici o prezzi: se non leggibile → null.
- Usa "." come separatore decimale.
- Se il PDF non è un listino o non è leggibile → rows: [], confidence: 0.
- Estrai TUTTE le righe con un articolo, senza riassumere né saltarne.
- Rispondi SOLO con JSON valido. Nessun testo aggiuntivo.`;

/** Prezzi che nel PDF non ci sono, codici con due prezzi, articoli senza prezzo: si vedono senza AI. */
async function controllaListino(rows: Array<Record<string, unknown>>, bytes: Uint8Array, pagine: number | null): Promise<ControlliRighe> {
  const nome = (r: Record<string, unknown>) => String(r.code || r.name || r.nome || "?").slice(0, 60);
  const prezziDi = (r: Record<string, unknown>) =>
    [r.base_price, r.list_price, r.cost, r.costo_orario, r.prezzo_orario].map(num).filter((n): n is number => n !== null && n !== 0);
  const valori: ValoreLetto[] = rows.flatMap((r) => [...new Set(prezziDi(r))].map((valore) => ({ riga: nome(r), valore })));
  const testo = valori.length ? await testoPerControllo(bytes, pagine) : null;
  const perCodice = new Map<string, Set<number | null>>();
  for (const r of rows) {
    const codice = String(r.code ?? "").trim();
    if (codice) perCodice.set(codice, (perCodice.get(codice) ?? new Set()).add(num(r.base_price)));
  }
  return {
    importi_da_verificare: (testo && valoriAssenti(valori, testo)) || [],
    codici_prezzi_diversi: [...perCodice].filter(([, prezzi]) => prezzi.size > 1).map(([codice]) => codice),
    righe_senza_prezzo: rows.filter((r) => !prezziDi(r).length).length,
  };
}

async function leggiListino(
  bytes: Uint8Array,
  objectType: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  companyId: string | null,
  userId: string | null,
  durataMs: number,
) {
  const { aiOcrComplete: aiRouterComplete } = await import("../_shared/modelloOcr.ts");
  // L'impronta è del contenuto: il percorso cambia a ogni caricamento dello stesso file.
  const idempotencyKey = await buildStableAiIdempotencyKey("listino_extract", [companyId, userId, await sha256Hex(bytes), objectType]);
  const pdf = await preparaPdfAPagine(bytes, PAGINE_BLOCCO);
  const esito = await leggiAPagine({
    pagine: pdf.pagine,
    pagineBlocco: PAGINE_BLOCCO,
    elenco: "rows",
    parallelo: Math.min(6, pdf.insieme),
    durataMs,
    leggi: async (b) => await aiRouterComplete({
      supabase: supabaseAdmin,
      taskKey: "listino_extract",
      messages: [
        { role: "system" as const, content: conRegoleDocumento(SYSTEM_PROMPT) },
        {
          role: "user" as const,
          content: [
            { type: "text", text: `Estrai gli articoli da questo PDF (tipo: ${objectType}). Ritorna solo JSON.${notaPagine(b, pdf.pagine)}` },
            // PDF nativo (type:file): come image_url i modelli non lo leggono in modo affidabile.
            { type: "file", file: { filename: "listino.pdf", file_data: `data:application/pdf;base64,${await pdf.parte(b.dal, b.al)}` } },
          ],
        },
      ],
      params: { temperature: 0.1, max_tokens: 14000, timeoutMs: b.timeoutMs },
      responseFormat: { type: "json_object" },
      companyId,
      userId,
      idempotencyKey: `${idempotencyKey}${b.suffisso}`,
    }),
  });
  // Una copertina senza articoli risponde «affidabilità 0»: non abbassa quella delle pagine lette.
  const conRighe = esito.blocchi.filter((b) => Array.isArray(b.dati.rows) && b.dati.rows.length);
  const confidenze = conRighe.map((b) => Number(b.dati.confidence)).filter((n) => n > 0);
  const token = sommaToken(esito.risposte);
  const rows = righeLette(esito, "rows");
  return {
    rows,
    confidence: confidenze.length ? confidenze.reduce((s, n) => s + n, 0) / confidenze.length : 0,
    detected_supplier: esito.blocchi.map((b) => b.dati.detected_supplier).find((v): v is string => typeof v === "string" && !!v.trim()) ?? null,
    lettura: { ...riepilogoLettura(esito), controlli: await controllaListino(rows, bytes, pdf.pagine) },
    tokensIn: token.prompt,
    tokensOut: token.risposta,
  };
}

// ─────────────────────────────────────────────────────────────────────────────

async function logAiUsage(
  supabaseAdmin: any,
  companyId: string,
  userId: string,
  tokensIn: number,
  tokensOut: number,
  costCents: number,
  storagePath: string,
  status: "success" | "error" | "timeout" | "quota_exceeded",
  errorMessage?: string,
  resultPreview?: Record<string, unknown>,
): Promise<void> {
  try {
    await supabaseAdmin.from("ai_usage_logs").insert({
      company_id: companyId,
      user_id: userId,
      function_name: "ai-listino-extract",
      tokens_input: tokensIn,
      tokens_output: tokensOut,
      cost_cents: costCents,
      storage_path: storagePath,
      status,
      error_message: errorMessage ?? null,
      result_preview: resultPreview ?? null,
    });
  } catch (err) {
    console.error("[ai-listino-extract] Failed to log ai_usage:", err);
  }
}

// La società selezionata vale anche per superadmin senza azienda primaria
// e per gli utenti multi-azienda; l'accesso viene verificato prima dell'AI.

// ─────────────────────────────────────────────────────────────────────────────

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  let companyId: string | null = null;
  let userId: string | null = null;
  let storagePath = "";

  try {
    const auth = await requireAuth(req, corsHeaders);
    userId = auth.userId;
    const supabaseAdmin = auth.supabaseAdmin as any;

    companyId = await resolveCompanyId(supabaseAdmin, userId);
    if (!companyId) return errorResponse("Nessuna azienda associata", 400, corsHeaders);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, corsHeaders, { soloInterni: true });

    // Gate carta (audit AI 2026-06): strumento a costo senza controllo pagamento.
    const paymentBlock = await gateAiPayment(supabaseAdmin, companyId, corsHeaders);
    if (paymentBlock) return paymentBlock;

    const body = (await req.json()) as ExtractPayload;
    storagePath = body?.storage_path ?? "";
    const objectType = body?.object_type ?? "product";
    if (!storagePath) return errorResponse("storage_path mancante", 400, corsHeaders);

    // Verifica che storage_path inizi con userId (path-scoped policy)
    if (!storagePath.startsWith(`${userId}/`)) {
      return errorResponse("storage_path fuori scope utente", 403, corsHeaders);
    }
    // `startsWith` da solo non basta (30/10/2026): `<utente>/%2e%2e/…` lo passa e
    // il download esce dallo storage con la chiave di servizio (_shared/storageAmmesso.ts).
    if (!percorsoStorageSicuro(storagePath)) {
      return errorResponse("storage_path non valido", 400, corsHeaders);
    }

    const extracted = await leggiListino(await downloadPdf(supabaseAdmin, storagePath), objectType, supabaseAdmin, companyId, userId,
      Math.min(130_000, Math.max(30_000, Number(body.tempo_ms) || 130_000)));
    const costCents = estimateCostCents(extracted.tokensIn, extracted.tokensOut);

    await logAiUsage(
      supabaseAdmin,
      companyId,
      userId,
      extracted.tokensIn,
      extracted.tokensOut,
      costCents,
      storagePath,
      "success",
      undefined,
      { rows_count: extracted.rows.length, confidence: extracted.confidence },
    );

    return jsonResponse(
      {
        rows: extracted.rows,
        confidence: extracted.confidence,
        detected_supplier: extracted.detected_supplier,
        lettura: extracted.lettura,
        tokens: { input: extracted.tokensIn, output: extracted.tokensOut },
        cost_cents: costCents,
      },
      200,
      corsHeaders,
    );
  } catch (err) {
    if (err instanceof Response) return err;
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[ai-listino-extract] error:", msg);
    if (userId && companyId) {
      try {
        // best-effort log
        const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
        const sb = createClient(
          Deno.env.get("SUPABASE_URL")!,
          Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        );
        await logAiUsage(sb, companyId, userId, 0, 0, 0, storagePath, "error", msg);
      } catch { /* ignore */ }
    }
    const noto = erroreAiPerUtente(err);
    if (noto) return jsonResponse(noto.body, noto.status, corsHeaders);
    return errorResponse(msg, 500, corsHeaders);
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
