/**
 * oda-leggi-documento — legge un ordine d'acquisto su carta (24/11/2026).
 *
 * Il popup «Nuovo ordine d'acquisto», con «Su documento», manda il PDF o la foto del
 * modulo del fornitore o dell'ordine firmato; qui il modello trascrive fornitore,
 * numero, date, righe, prezzi e IVA (`_shared/estrazioneOrdineFornitore.ts`) e l'app
 * precompila il popup. Non scrive niente: l'ordine lo crea chi controlla la lettura.
 *
 * Stessa strada di `ddt-ai-extract`: router AI (`pdf_vision_extract`), addebito
 * all'azienda, allarme sul credito dentro il router, rimborso se la risposta non si legge.
 *
 * Input:  { company_id, document_base64, file_name, mime_type }
 * Output: { success, ordine: OrdineFornitoreLetto, ai_meta }
 */
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { ORDINE_FORNITORE_PROMPT, normalizzaOrdineFornitore } from "../_shared/estrazioneOrdineFornitore.ts";
import { testoDentroIlPdf } from "../_shared/documentoTestoPrima.ts";
import { base64ToBytes } from "../_shared/base64.ts";
import { istruzioniRilettura, leggiDocumentoVerificato, LetturaDocumentoIncompleta } from "../_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura } from "../_shared/partiRiletturaDocumento.ts";
import { MODELLO_OCR as MODELLO_LETTURA_ACCURATA } from "../_shared/modelloOcr.ts";

const MIME_AMMESSI = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/bmp"]);

Deno.serve(async (req) => {
  const scadenza = Date.now() + 135_000;
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);
    const body = await req.json().catch(() => ({}));
    const { company_id, document_base64, file_name, mime_type } = body as {
      company_id?: string; document_base64?: string; file_name?: string; mime_type?: string;
    };
    if (!company_id) return errorResponse("company_id required", 400, cors);
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });
    if (!document_base64 || typeof document_base64 !== "string") return errorResponse("Documento mancante", 400, cors);
    // ~18 MB di file diventano ~24 MB di base64.
    if (document_base64.length > 24 * 1024 * 1024) return errorResponse("Documento troppo grande: massimo 18 MB.", 413, cors);
    const mime = String(mime_type || "application/pdf").toLowerCase();
    if (!MIME_AMMESSI.has(mime)) return errorResponse("Formato non supportato: PDF o immagine.", 400, cors);
    const nome = String(file_name || "ordine").replace(/[\r\n"]/g, " ").slice(0, 120);

    const dataUrl = `data:${mime};base64,${document_base64}`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const contenuto: any[] = [{ type: "text", text: `Trascrivi questo ordine d'acquisto nel JSON richiesto. Nome file: "${nome}".` }];
    // Un ordine uscito da un gestionale è un PDF col testo dentro: si manda il
    // testo, non le pagine da guardare (vedi `_shared/documentoTestoPrima.ts`).
    const testoPdf = mime === "application/pdf" ? await testoDentroIlPdf(base64ToBytes(document_base64)) : null;
    if (testoPdf) contenuto.push({ type: "text", text: testoPdf });
    else if (mime.startsWith("image/")) contenuto.push({ type: "image_url", image_url: { url: dataUrl } });
    else contenuto.push({ type: "file", file: { filename: nome, file_data: dataUrl } });

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(document_base64));
    const impronta = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    const t0 = Date.now();
    const idempotencyKey = await buildStableAiIdempotencyKey("oda_leggi_documento", [company_id, userId, impronta, mime, testoPdf ? "testo" : "file"]);
    const originali = [{ bytes: base64ToBytes(document_base64), mime, nome }];
    const pagineAttese = await pagineDegliOriginali(originali);
    const verifica = await leggiDocumentoVerificato<Awaited<ReturnType<typeof aiRouterComplete>>>({
      tipo: "ordine_acquisto", pagineAttese, scadenza,
      rimborsa: (r, motivo) => rimborsaAddebitoAi(supabaseAdmin, { ledgerId: r.ledgerId, motivo }),
      leggi: async passo => {
        const selezionate = passo.tentativo ? await partiPerRilettura(originali, passo.pagine) : [];
        return aiRouterComplete({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          supabase: supabaseAdmin as any,
          taskKey: "pdf_vision_extract",
          messages: [
            { role: "system", content: conRegoleDocumento(ORDINE_FORNITORE_PROMPT) },
            { role: "user", content: [...(selezionate.length ? selezionate : contenuto), ...(passo.tentativo ? [{ type: "text", text: istruzioniRilettura(passo) }] : [])] },
          ],
          turnControl: passo.controlloTempo,
      ...(passo.tentativo ? { forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true } : {}),
          params: { temperature: 0.0, max_tokens: passo.tentativo && passo.modalita === "completa" ? 16000 : 10000,
            timeoutMs: Math.max(1, Math.min(passo.timeoutMs, scadenza - Date.now())) },
          responseFormat: { type: "json_object" },
          companyId: company_id,
          userId,
          idempotencyKey: `${idempotencyKey}:verificata-v1:${passo.tentativo}`,
        });
      },
    });
    const ai = verifica.risposta;

    return jsonResponse({
      success: true,
      ordine: normalizzaOrdineFornitore(verifica.dati),
      ai_meta: { model_used: ai.modelUsed, tokens: verifica.tentativi.reduce((s, r) => s + (r.totalTokens ?? 0), 0),
        cost_billed_eur: verifica.tentativi.reduce((s, r) => s + (r.rimborsato || r.chargeSkipped ? 0 : r.costBilledEur ?? 0), 0), letture: verifica.tentativi.length, elapsed_ms: Date.now() - t0 },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof LetturaDocumentoIncompleta) return errorResponse(err.message, 502, cors);
    const e = erroreAiPerUtente(err);
    if (e) return jsonResponse(e.body, e.status, getCorsHeaders(req));
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});

// 24/11/2026: ripubblicata per _shared/estrazioneOrdineFornitore.ts (date impossibili come «31/02» lette come null).
