import { dettaglioQuantita } from "../_shared/dettaglioQuantita.ts";
/**
 * ddt-ai-extract — Estrazione strutturata di un Documento di Trasporto (DDT)
 *
 * Riceve un PDF/immagine di un DDT, lo invia a Gemini Flash 2.5 (PDF native via
 * OpenRouter task `pdf_vision_extract`) con prompt dedicato, e ritorna struttura
 * con: intestazione, mittente, destinatario, vettore, righe merce, totali.
 *
 * Input:
 *   { storage_bucket, storage_path, file_name, mime_type, company_id }
 *
 * Output:
 *   { success, ddt: {...}, ai_meta: {...} }
 */
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { BUCKET_ANALISI_DOCUMENTI, valutaFile } from "../_shared/storageAmmesso.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { controllaDocumento } from "../_shared/controlliDocumento.ts";
import { base64ToBytes, bytesToBase64 } from "../_shared/base64.ts";
import { testoDentroIlPdf } from "../_shared/documentoTestoPrima.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";

import { DDT_EXTRACTION_PROMPT, DDT_EXTRACTION_VERSION, normalizeDdtPayload } from "../_shared/estrazioneDdt.ts";
import { istruzioniRilettura, leggiDocumentoVerificato, LetturaDocumentoIncompleta } from "../_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura } from "../_shared/partiRiletturaDocumento.ts";
import { tipoFileDdt } from "../_shared/tipoFileDdt.ts";
import { MODELLO_OCR as MODELLO_LETTURA_ACCURATA } from "../_shared/modelloOcr.ts";

Deno.serve(async (req) => {
  const scadenza = Date.now() + 135_000;
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);
    const body = await req.json();
    // FIX 14 (A9): accetta sia input "storage_path" (preferred) che "image_base64" (legacy
    // da ddt-ocr-extract) per consolidare le due funzioni.
    const {
      storage_bucket,
      storage_path,
      file_name,
      mime_type,
      company_id,
      image_base64,
      legacy_format,
    } = body as {
      storage_bucket?: string;
      storage_path?: string;
      file_name?: string;
      mime_type?: string;
      company_id?: string;
      image_base64?: string;
      legacy_format?: boolean;
    };
    if (!company_id) {
      return errorResponse("company_id required", 400, cors);
    }
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });

    let base64: string;
    let resolvedMimeType: string;
    let resolvedFileName: string;
    let fingerprintInput: string;

    if (image_base64) {
      // Modalità legacy: input diretto base64 (max ~18MB raw equivale a ~24MB base64)
      if (image_base64.length > 24 * 1024 * 1024) {
        return errorResponse("DDT troppo grande (max ~18MB raw)", 413, cors);
      }
      base64 = image_base64;
      resolvedMimeType = mime_type ?? "image/jpeg";
      resolvedFileName = file_name ?? "ddt-upload";
      // Hash del contenuto completo: intestazioni JPEG uguali non identificano la stessa bolla.
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(image_base64));
      fingerprintInput = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
    } else {
      if (!storage_bucket || !storage_path || !file_name) {
        return errorResponse(
          "Fornire (storage_bucket+storage_path+file_name) oppure image_base64",
          400,
          cors,
        );
      }
      // Dallo storage si legge con la chiave di servizio un bucket e un percorso
      // scelti da chi chiama (l'app manda il file in base64; questo ramo serve
      // ad ai-document-analyzer): solo quelli ammessi, vedi _shared/storageAmmesso.ts.
      const fileAmmesso = valutaFile({ bucket: storage_bucket, path: storage_path }, BUCKET_ANALISI_DOCUMENTI, { companyId: company_id, userId });
      if (!fileAmmesso.ok) return errorResponse("Bucket o percorso del file non validi", 400, cors);
      if (!fileAmmesso.conChiaveDiServizio) return errorResponse("File fuori dalle cartelle ammesse", 403, cors);
      const { data: file, error: dlErr } = await supabaseAdmin.storage
        .from(storage_bucket)
        .download(storage_path);
      if (dlErr || !file) return errorResponse(`Download fallito: ${dlErr?.message ?? "?"}`, 500, cors);
      const buffer = await (file as Blob).arrayBuffer();
      if (buffer.byteLength > 18 * 1024 * 1024) {
        return errorResponse("DDT troppo grande (max 18MB)", 413, cors);
      }
      base64 = bytesToBase64(buffer);
      resolvedMimeType = mime_type ?? "application/pdf";
      resolvedFileName = file_name;
      fingerprintInput = `${storage_bucket}/${storage_path}`;
    }

    let bytes = base64ToBytes(base64);
    if (bytes.byteLength > 18 * 1024 * 1024) return errorResponse("Documento troppo grande (max 18 MB)", 413, cors);
    let normalizedMimeType = tipoFileDdt(bytes);
    const improntaOriginale = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
    if (normalizedMimeType === "image/bmp") {
      const { bmpInPng } = await import("../_shared/conversioneBmp.ts");
      bytes = await bmpInPng(bytes); normalizedMimeType = "image/png"; base64 = bytesToBase64(bytes);
    } else if (normalizedMimeType === "image/heic") {
      const { heicInJpeg } = await import("../_shared/conversioneHeic.ts");
      bytes = await heicInJpeg(bytes); normalizedMimeType = "image/jpeg"; base64 = bytesToBase64(bytes);
    }
    if (!normalizedMimeType || !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(normalizedMimeType)) {
      return errorResponse("Carica un PDF o una foto JPEG, PNG o WebP valida. Converti HEIC e BMP prima della lettura.", 400, cors);
    }
    fingerprintInput = Array.from(improntaOriginale).map(b => b.toString(16).padStart(2, "0")).join("");
    const dataUrl = `data:${normalizedMimeType};base64,${base64}`;
    const isImage = normalizedMimeType.startsWith("image/");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userContent: any[] = [
      { type: "text", text: `Estrai i dati di questo DDT come JSON strutturato. Nome file: "${resolvedFileName}".` },
    ];
    // Una bolla uscita dal gestionale del fornitore è un PDF col testo dentro:
    // si manda il testo. Le foto dal telefono e le scansioni restano visione
    // (vedi `_shared/documentoTestoPrima.ts`).
    const testoPdf = isImage ? null : await testoDentroIlPdf(base64ToBytes(base64));
    if (testoPdf) {
      userContent.push({ type: "text", text: testoPdf });
    } else if (isImage) {
      userContent.push({ type: "image_url", image_url: { url: dataUrl } });
    } else {
      userContent.push({ type: "file", file: { filename: resolvedFileName, file_data: dataUrl } });
    }

    const t0 = Date.now();
    const idempotencyKey = await buildStableAiIdempotencyKey("ddt_ai_extract", [
      company_id,
      userId,
      fingerprintInput,
      resolvedFileName,
      resolvedMimeType,
      testoPdf ? "testo" : "file",
    ]);
    const originali = [{ bytes: base64ToBytes(base64), mime: normalizedMimeType, nome: resolvedFileName }];
    const pagineAttese = await pagineDegliOriginali(originali);
    const verifica = await leggiDocumentoVerificato<Awaited<ReturnType<typeof aiRouterComplete>>>({
      tipo: "ddt", pagineAttese, scadenza,
      rimborsa: (r, motivo) => rimborsaAddebitoAi(supabaseAdmin, { ledgerId: r.ledgerId, motivo }),
      leggi: async passo => {
        const dettagli = passo.tentativo ? await dettaglioQuantita(originali, passo) : [];
        const selezionate = passo.tentativo ? await partiPerRilettura(originali, passo.pagine) : [];
        const contenuto = selezionate.length ? selezionate : userContent;
        return aiRouterComplete({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      supabase: supabaseAdmin as any,
      taskKey: "pdf_vision_extract",
      messages: [
        { role: "system", content: conRegoleDocumento(DDT_EXTRACTION_PROMPT) },
        { role: "user", content: [...contenuto, ...dettagli, ...(passo.tentativo ? [{ type: "text", text: istruzioniRilettura(passo) }] : [])] },
      ],
      turnControl: passo.controlloTempo,
      ...(passo.tentativo ? { forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true } : {}),
      params: { temperature: 0.0, max_tokens: passo.tentativo && passo.modalita === "completa" ? 16000 : 10000, timeoutMs: Math.max(1, Math.min(passo.timeoutMs, scadenza - Date.now())) },
      responseFormat: { type: "json_object" },
      companyId: company_id,
      userId,
      idempotencyKey: `${idempotencyKey}:${DDT_EXTRACTION_VERSION}:${passo.tentativo}`,
        });
      },
    });
    const aiResult = verifica.risposta;
    const elapsedMs = Date.now() - t0;

    const ddt = normalizeDdtPayload(verifica.dati);
    // Cosa non torna nella lettura (mittente = destinatario, righe senza quantità, totali…) e quali campi guardare.
    const controlli = controllaDocumento("ddt", ddt);

    // FIX 14 (A9): se il client chiede legacy_format, mappiamo il JSON strutturato
    // sullo schema piatto di ddt-ocr-extract per backward compat con NewDDTDialog.tsx
    let extractedLegacy: Record<string, unknown> | undefined;
    if (legacy_format) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d: any = ddt ?? {};
      extractedLegacy = {
        numero_ddt: d.intestazione?.numero_ddt ?? null,
        data_ddt: d.intestazione?.data_ddt ?? null,
        fornitore_nome: d.mittente?.ragione_sociale ?? null,
        fornitore_piva: d.mittente?.partita_iva ?? null,
        fornitore_indirizzo: [
          d.mittente?.indirizzo,
          d.mittente?.cap,
          d.mittente?.comune,
          d.mittente?.provincia,
        ].filter(Boolean).join(", ") || null,
        destinatario_nome: d.destinatario?.ragione_sociale ?? null,
        destinatario_indirizzo: [
          d.destinatario?.indirizzo,
          d.destinatario?.cap,
          d.destinatario?.comune,
          d.destinatario?.provincia,
        ].filter(Boolean).join(", ") || null,
        luogo_destinazione: d.luogo_destinazione?.indirizzo ?? null,
        causale_trasporto: d.intestazione?.causale ?? null,
        porto: d.trasporto?.porto ?? null,
        corriere: d.vettore?.ragione_sociale ?? null,
        targa_mezzo: null, // non sempre presente nel nuovo schema; vettore.note può contenerlo
        autista_nome: null,
        data_inizio_trasporto: d.intestazione?.data_inizio_trasporto ?? null,
        ora_inizio_trasporto: d.intestazione?.ora_inizio_trasporto ?? null,
        totale_colli: d.trasporto?.n_colli ?? null,
        peso_totale_kg: d.trasporto?.peso_lordo_kg ?? d.trasporto?.peso_netto_kg ?? null,
        aspetto_esteriore: d.trasporto?.aspetto_esteriore_beni ?? null,
        articoli: Array.isArray(d.righe_merce)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ? d.righe_merce.map((r: any) => ({
              codice: r.codice_articolo ?? null,
              descrizione: r.descrizione ?? "",
              quantita: r.quantita ?? null,
              unita_misura: r.unita_misura ?? null,
              peso_kg: null,
              note: null,
            }))
          : [],
        note_documento: d.riferimenti?.note_libere ?? null,
        confidenza_estrazione: typeof d.confidence === "number"
          ? (d.confidence >= 0.85 ? "alta" : d.confidence >= 0.6 ? "media" : "bassa")
          : "media",
        campi_illeggibili: Array.isArray(d.warnings) ? d.warnings : [],
      };
    }

    return jsonResponse({
      success: true,
      ddt,
      // legacy alias per consumer ddt-ocr-extract:
      ...(extractedLegacy ? { extracted: extractedLegacy } : {}),
      controlli: { warnings: controlli.warnings, score: controlli.score, da_verificare: controlli.daVerificare },
      ai_meta: {
        model_used: aiResult.modelUsed,
        tokens: aiResult.totalTokens,
        cost_eur: verifica.tentativi.reduce((s, r) => s + (r.costRealEur ?? 0), 0),
        cost_billed_eur: verifica.tentativi.reduce((s, r) => s + (r.rimborsato || r.chargeSkipped ? 0 : r.costBilledEur ?? 0), 0),
        letture: verifica.tentativi.length,
        elapsed_ms: elapsedMs,
      },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof LetturaDocumentoIncompleta) return errorResponse(err.message, 502, cors);
    const e = erroreAiPerUtente(err);
    if (e) return jsonResponse(e.body, e.status, getCorsHeaders(req));
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
