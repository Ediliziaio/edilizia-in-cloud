/**
 * Edge Function: ai-customers-extract
 *
 * Estrae righe di anagrafica clienti da un file caricato nel bucket
 * "contacts-tmp" (PDF, Excel, immagine) usando OpenAI GPT-4o Vision.
 *
 * Body payload:
 *   {
 *     storage_path: "<user_id>/<filename>",
 *     mime_type?: string
 *   }
 *
 * Output:
 *   {
 *     rows: Array<{ first_name, last_name, email, phone, fiscal_code,
 *                   address, site_address, notes, confidence }>,
 *     detected_context: string | null,
 *     tokens: { input, output },
 *     cost_cents: number
 *   }
 */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { codiceFiscaleErrato } from "../_shared/controlliSenzaAi.ts";
import { sha256Hex } from "../_shared/improntaDocumento.ts";
import { leggiAPagine, notaPagine, preparaPdfAPagine, riepilogoLettura, righeLette, sommaToken } from "../_shared/letturaAPagine.ts";

const PAGINE_BLOCCO = 3;

interface ExtractPayload {
  storage_path: string;
  mime_type?: string;
}

const GPT4O_INPUT_PER_1M = 2.5;
const GPT4O_OUTPUT_PER_1M = 10.0;
const USD_TO_EUR_CENTS = 92;

function estimateCostCents(tokensIn: number, tokensOut: number): number {
  const usd = (tokensIn / 1_000_000) * GPT4O_INPUT_PER_1M + (tokensOut / 1_000_000) * GPT4O_OUTPUT_PER_1M;
  const eurCents = usd * USD_TO_EUR_CENTS;
  return Math.round(eurCents * 10000) / 10000;
}

// ─────────────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
async function scarica(supabaseAdmin: any, storagePath: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const { data, error } = await supabaseAdmin.storage.from("contacts-tmp").download(storagePath);
  if (error || !data) throw new Error(`Download storage error: ${error?.message ?? "empty"}`);
  return { bytes: new Uint8Array(await data.arrayBuffer()), contentType: (data as Blob).type || "application/octet-stream" };
}

// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `Sei un assistente esperto nell'estrazione di dati strutturati da documenti
(PDF, Excel, immagini, fatture, elenchi cartacei) contenenti anagrafiche CLIENTI per aziende edili.

TASK: estrai TUTTI i potenziali clienti individuabili nel documento e restituisci un JSON.

STRUTTURA OUTPUT (JSON valido, nessun altro testo):
{
  "rows": [
    {
      "first_name": "string",                    // OBBLIGATORIO (deduci se serve, usa "" se persona giuridica senza persona fisica)
      "last_name": "string",                     // OBBLIGATORIO (per persone giuridiche usa la ragione sociale come last_name, first_name="")
      "email": "string | null",                  // null se non presente
      "phone": "string | null",                  // solo cifre, +, spazi, - . ( ) ; null altrimenti
      "fiscal_code": "string | null",            // CF 16 char o P.IVA 11 cifre
      "address": "string | null",                // residenza / sede legale
      "site_address": "string | null",           // indirizzo cantiere se presente
      "notes": "string | null",                  // note aggiuntive utili (referenze, preferenze)
      "confidence": "number"                     // 0..1 certezza estrazione per questa riga
    }
  ],
  "detected_context": "string | null",           // descrizione breve del documento (es: "elenco contatti 2025", "scheda cliente")
  "warnings": ["string"]                         // eventuali avvisi (dati ambigui, dupl. possibili, ecc.)
}

REGOLE IMPORTANTI:
⚠️ REGOLA CRITICA — NO NUMERI IN NOMI/COGNOMI:
  - first_name e last_name DEVONO contenere SOLO lettere (eventualmente spazi, apostrofi, accenti).
  - Se vedi una stringa come "3209143982 LANZA": il numero va in "phone" e "LANZA" in "last_name".
  - Se una cella contiene "Mario Rossi 3331234567": first_name="Mario", last_name="Rossi", phone="3331234567".
  - Se non riesci a separare una persona da un numero, SALTA la riga o mettila con confidence: 0.2 e warning esplicito.
  - Mai, MAI, MAI inserire cifre in first_name o last_name. È un errore di estrazione grave.

ALTRE REGOLE:
- Non inventare dati: se un campo non è leggibile → null (o "" solo per first_name quando è persona giuridica).
- Email deve contenere "@" e un dominio valido, altrimenti null.
- Partita IVA = 11 cifre, Codice Fiscale = 16 caratteri alfanumerici; se ambiguo metti in fiscal_code il primo che matcha.
- Normalizza il telefono: rimuovi punti consecutivi, mantieni spazi e prefisso "+39 " se italiano.
- Se il documento non contiene nessun cliente o non è leggibile → rows: [], confidence: 0.
- Estrai TUTTE le righe delle pagine ricevute, senza saltarne.
- Ogni riga deve avere almeno 1 tra: email, phone, fiscal_code (altrimenti scarta la riga).
- Se una riga ha un nome che è CHIARAMENTE un numero di telefono, ricomponi: mettilo in phone e ricostruisci il nome dai dati vicini (righe adiacenti, colonne precedenti). Se non è possibile, lascia first_name="" e metti comunque il numero in phone.`;

async function leggiAnagrafiche(
  bytes: Uint8Array,
  contentType: string,
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  companyId: string,
  userId: string,
) {
  // Per i fogli Excel il client usa exceljs: qui arrivano solo PDF e immagini.
  const isPdf = contentType === "application/pdf";
  if (!isPdf && !contentType.startsWith("image/")) {
    throw new Error(`Tipo file non supportato per estrazione AI: ${contentType}. Carica PDF o immagini.`);
  }
  const { aiRouterComplete } = await import("../_shared/aiRouter.ts");
  const idempotencyKey = await buildStableAiIdempotencyKey("customers_extract", [companyId, userId, await sha256Hex(bytes), contentType]);
  const pdf = isPdf ? await preparaPdfAPagine(bytes, PAGINE_BLOCCO) : null;
  const esito = await leggiAPagine({
    pagine: pdf?.pagine ?? null,
    pagineBlocco: PAGINE_BLOCCO,
    elenco: "rows",
    parallelo: Math.min(5, pdf?.insieme ?? 1),
    leggi: async (b) => await aiRouterComplete({
      supabase: supabaseAdmin,
      taskKey: "customers_extract",
      // Il tempo vale per ogni modello: con una riserva si supererebbero i 150 secondi e si perderebbe tutto.
      modelloUnico: true,
      messages: [
        { role: "system", content: conRegoleDocumento(SYSTEM_PROMPT) },
        {
          role: "user",
          content: [
            { type: "text", text: `Estrai le anagrafiche dei clienti dal documento allegato. Ritorna SOLO JSON valido.${notaPagine(b, pdf?.pagine ?? null)}` },
            // PDF → type:file (image_url non legge i PDF in modo affidabile). Immagini → image_url.
            pdf
              ? { type: "file", file: { filename: "documento.pdf", file_data: `data:application/pdf;base64,${await pdf.parte(b.dal, b.al)}` } }
              : { type: "image_url", image_url: { url: `data:${contentType};base64,${bytesToBase64(bytes)}`, detail: "high" } },
          ],
        },
      ],
      params: { temperature: 0.1, max_tokens: 12000, timeoutMs: b.timeoutMs },
      responseFormat: { type: "json_object" },
      companyId,
      userId,
      idempotencyKey: `${idempotencyKey}${b.suffisso}`,
    }),
  });
  const token = sommaToken(esito.risposte);
  const rows = righeLette(esito, "rows");
  const errati = rows.filter((r) => codiceFiscaleErrato(r.fiscal_code))
    .map((r) => [r.first_name, r.last_name].filter(Boolean).join(" ") || String(r.fiscal_code));
  return {
    rows,
    detected_context: esito.blocchi.map((b) => b.dati.detected_context).find((v): v is string => typeof v === "string" && !!v.trim()) ?? null,
    warnings: [...new Set(esito.blocchi.flatMap((b) => Array.isArray(b.dati.warnings) ? b.dati.warnings : []).filter((w): w is string => typeof w === "string"))],
    lettura: { ...riepilogoLettura(esito), controlli: { codici_fiscali_errati: errati } },
    tokensIn: token.prompt,
    tokensOut: token.risposta,
  };
}

// ─────────────────────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
async function logAiUsage(
  supabaseAdmin: any,
  companyId: string,
  userId: string,
  tokensIn: number,
  tokensOut: number,
  costCents: number,
  storagePath: string,
  status: "success" | "error",
  errorMessage?: string,
  resultPreview?: Record<string, unknown>,
): Promise<void> {
  try {
    await supabaseAdmin.from("ai_usage_logs").insert({
      company_id: companyId,
      user_id: userId,
      function_name: "ai-customers-extract",
      tokens_input: tokensIn,
      tokens_output: tokensOut,
      cost_cents: costCents,
      storage_path: storagePath,
      status,
      error_message: errorMessage ?? null,
      result_preview: resultPreview ?? null,
    });
  } catch (err) {
    console.error("[ai-customers-extract] Failed to log ai_usage:", err);
  }
}

// deno-lint-ignore no-explicit-any
async function resolveCompanyId(supabaseAdmin: any, userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("profiles").select("company_id").eq("id", userId).maybeSingle();
  return (data as { company_id: string | null } | null)?.company_id ?? null;
}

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
    // deno-lint-ignore no-explicit-any
    const supabaseAdmin = auth.supabaseAdmin as any;

    companyId = await resolveCompanyId(supabaseAdmin, userId);
    if (!companyId) return errorResponse("Nessuna azienda associata", 400, corsHeaders);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, corsHeaders, { soloInterni: true });

    // Gate carta (audit AI 2026-06): strumento a costo senza controllo pagamento.
    const paymentBlock = await gateAiPayment(supabaseAdmin, companyId, corsHeaders);
    if (paymentBlock) return paymentBlock;

    const body = (await req.json()) as ExtractPayload;
    storagePath = body?.storage_path ?? "";
    if (!storagePath) return errorResponse("storage_path mancante", 400, corsHeaders);

    // Sicurezza: path deve iniziare con userId
    if (!storagePath.startsWith(`${userId}/`)) {
      return errorResponse("storage_path fuori scope utente", 403, corsHeaders);
    }

    const { bytes, contentType } = await scarica(supabaseAdmin, storagePath);
    if (bytes.length > 20 * 1024 * 1024) {
      return errorResponse("File troppo grande (>20MB)", 413, corsHeaders);
    }

    const extracted = await leggiAnagrafiche(bytes, body.mime_type || contentType, supabaseAdmin, companyId, userId);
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
      { rows_count: extracted.rows.length },
    );

    // Cleanup del file temporaneo (best-effort)
    try {
      await supabaseAdmin.storage.from("contacts-tmp").remove([storagePath]);
    } catch { /* ignore */ }

    return jsonResponse(
      {
        rows: extracted.rows,
        detected_context: extracted.detected_context,
        warnings: extracted.warnings,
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
    console.error("[ai-customers-extract] error:", msg);
    if (userId && companyId) {
      try {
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
