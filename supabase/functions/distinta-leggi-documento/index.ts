/**
 * distinta-leggi-documento — gli effetti scritti in un PDF della banca (01/12/2026).
 *
 * Il banco di lavoro della distinta Ri.Ba. (`DistintaDocumentiArea`) legge da
 * sé l'Excel e il CSV dell'ufficio, nel browser, senza AI e senza spedire
 * niente. Qui arrivano solo i PDF e le foto, e si applica la regola del
 * progetto «prima il testo, poi la vista» (`_shared/documentoTestoPrima.ts`):
 *
 *   1. se il PDF ha lo strato di testo, la tabella si legge dalle righe del
 *      testo — nessuna chiamata AI, e l'esito lo dice (`senza_ai`);
 *   2. solo se il testo non c'è (le contabili di questa banca sono scansioni:
 *      zero frammenti di testo su tutte e dodici) si guarda il documento col
 *      modello di visione, addebitato all'azienda come ogni altra chiamata.
 *
 * L'aritmetica non la fa mai il modello: qui si trascrive una tabella, e
 * abbinamenti, somme e famiglie li calcola `distinta_confronto` in SQL.
 *
 * Input:  { company_id, movimento_id?, file_name, mime_type, document_base64 }
 * Output: { success, via: "testo" | "visione", effetti: [{numero, fornitore, importo, riga}], ai_meta }
 */
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { testoDentroIlPdf } from "../_shared/documentoTestoPrima.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { registraEsitoLavoroAi } from "../_shared/esitoLavoroAi.ts";
import {
  effettiDalTesto, MINIMO_EFFETTI_DAL_TESTO, type EffettoLetto,
} from "../_shared/distintaTestoEffetti.ts";

const MIME_AMMESSI = new Set([
  "application/pdf", "image/jpeg", "image/png", "image/webp",
  "image/heic", "image/heif", "image/bmp", "image/tiff",
]);

const PROMPT_VISIONE = `Trascrivi gli effetti (le singole Ri.Ba./RID) elencati in questa contabile bancaria o distinta.

Rispondi SOLO con JSON:
{"effetti":[{"numero":"numero della fattura o del documento, o null","fornitore":"ragione sociale del beneficiario","importo":1234.56}]}

Regole:
- un oggetto per ogni effetto elencato, nell'ordine in cui compaiono;
- "importo" è un numero con il punto decimale, SENZA simboli e separatori di migliaia;
- NON includere la riga del totale, le commissioni, le spese, i bolli di conto;
- se un campo non è leggibile, metti null: non inventarlo;
- non sommare, non arrotondare, non correggere nulla: trascrivi quello che c'è.`;

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);
    const body = await req.json().catch(() => ({}));
    const { company_id, movimento_id, file_name, mime_type, document_base64 } = body as {
      company_id?: string; movimento_id?: string; file_name?: string;
      mime_type?: string; document_base64?: string;
    };
    if (!company_id) return errorResponse("company_id required", 400, cors);
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });
    if (!document_base64 || typeof document_base64 !== "string") {
      return errorResponse("Documento mancante", 400, cors);
    }
    // ~18 MB di file diventano ~24 MB di base64.
    if (document_base64.length > 24 * 1024 * 1024) {
      return errorResponse("Documento troppo grande: massimo 18 MB.", 413, cors);
    }
    const mime = String(mime_type || "application/pdf").toLowerCase();
    if (!MIME_AMMESSI.has(mime)) {
      return errorResponse("Formato non supportato: PDF o immagine.", 400, cors);
    }
    const nome = String(file_name || "contabile").replace(/[\r\n"]/g, " ").slice(0, 120);

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(document_base64));
    const impronta = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0")).join("");

    // 1. Il testo dentro il PDF, se c'è: niente AI, e nessun byte spedito.
    const testo = mime === "application/pdf"
      ? await testoDentroIlPdf(base64ToBytes(document_base64))
      : null;
    if (testo) {
      const effetti = effettiDalTesto(testo);
      if (effetti.length >= MINIMO_EFFETTI_DAL_TESTO) {
        await registraEsitoLavoroAi(supabaseAdmin, {
          companyId: company_id, flusso: "distinta_leggi_documento",
          chiave: impronta, esito: "senza_ai",
          motivo: "tabella letta dal testo dentro il PDF",
        });
        return jsonResponse({
          success: true, via: "testo", effetti,
          ai_meta: { model_used: null, chiamate: 0, cost_billed_eur: 0 },
        }, 200, cors);
      }
    }

    // 2. La visione, solo su quello che il testo non sa dire.
    const dataUrl = `data:${mime};base64,${document_base64}`;
    const contenuto: Array<Record<string, unknown>> = [
      { type: "text", text: `Contabile o distinta Ri.Ba. Nome file: "${nome}".` },
    ];
    if (mime.startsWith("image/")) contenuto.push({ type: "image_url", image_url: { url: dataUrl } });
    else contenuto.push({ type: "file", file: { filename: nome, file_data: dataUrl } });

    const entrata = body.verso === "credit";
    const istruzioni = entrata ? PROMPT_VISIONE.replace("ragione sociale del beneficiario", "ragione sociale del debitore della singola Ri.Ba. o null se non indicato") : PROMPT_VISIONE;
    const idempotencyKey = await buildStableAiIdempotencyKey(
      "distinta_leggi_documento", [company_id, userId, impronta, mime, ...(entrata ? ["credit"] : [])],
    );
    const t0 = Date.now();
    const ai = await aiRouterComplete({
      // deno-lint-ignore no-explicit-any
      supabase: supabaseAdmin as any,
      taskKey: "pdf_vision_extract",
      messages: [
        { role: "system", content: conRegoleDocumento(istruzioni) },
        { role: "user", content: contenuto },
      ],
      params: { temperature: 0.0, max_tokens: 12000, timeoutMs: 120_000 },
      responseFormat: { type: "json_object" },
      companyId: company_id,
      userId,
      idempotencyKey,
    });

    let effetti: EffettoLetto[] = [];
    try {
      const risposta = JSON.parse(String(ai.content ?? "{}"));
      effetti = (Array.isArray(risposta?.effetti) ? risposta.effetti : [])
        .map((e: Record<string, unknown>, i: number) => ({
          numero: e?.numero == null ? null : String(e.numero).slice(0, 100),
          fornitore: e?.fornitore == null ? null : String(e.fornitore).slice(0, 200),
          importo: Number(e?.importo),
          riga: i + 1,
        }))
        .filter((e: EffettoLetto) => Number.isFinite(e.importo) && e.importo !== 0);
    } catch (_e) {
      // Il provider ha lavorato e noi non sappiamo leggere la risposta: si
      // rimborsa, perché l'errore è nostro (docs/ai-addebiti-censimento.md §9).
      await rimborsaAddebitoAi(supabaseAdmin, {
        ledgerId: ai.ledgerId, motivo: "risposta non leggibile in distinta-leggi-documento",
      });
      return errorResponse("La lettura del documento non è arrivata in un formato leggibile.", 502, cors);
    }
    if (!effetti.length) {
      await rimborsaAddebitoAi(supabaseAdmin, {
        ledgerId: ai.ledgerId, motivo: "nessun effetto riconosciuto in distinta-leggi-documento",
      });
      return errorResponse("Nel documento non ho trovato nessun effetto con un importo.", 422, cors);
    }

    await registraEsitoLavoroAi(supabaseAdmin, {
      companyId: company_id, flusso: "distinta_leggi_documento",
      chiave: impronta, esito: "con_ai", chiamateAi: 1,
      motivo: movimento_id ? `distinta ${movimento_id}` : null,
    });

    return jsonResponse({
      success: true, via: "visione", effetti,
      ai_meta: {
        model_used: ai.modelUsed, chiamate: 1,
        tokens: ai.totalTokens ?? null,
        cost_billed_eur: ai.chargeSkipped ? 0 : ai.costBilledEur ?? 0,
        elapsed_ms: Date.now() - t0,
      },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    const e = erroreAiPerUtente(err);
    if (e) return jsonResponse(e.body, e.status, getCorsHeaders(req));
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});
