/**
 * document-ai-router — Smart Document Router
 *
 * Riceve un file autorizzato dallo storage, lo classifica via il router AI configurato
 * e ritorna il tipo doc + i prossimi passi (autoflow per computo, redirect per
 * altri tipi).
 *
 * Input:
 *   JSON: { company_id, storage_bucket, storage_path, file_name, hint? }
 *
 * Output:
 *   {
 *     success: true,
 *     doc_type: "computo_metrico"|"ddt"|"fattura"|"contratto"|"listino_prezzi"|
 *               "biglietto_visita"|"foto_cantiere"|"tabella_finanziamento"|
 *               "documento_identita"|"altro",
 *     confidence: 0..1,
 *     reasoning: string,
 *     key_fields: { ... fields specific to doc_type ... },
 *     document_segments?: proposta verificata di confini documentali (vedi shared/documenti/segmentazione.ts),
 *     next_action: {
 *       kind: "autoflow"|"redirect"|"manual",
 *       autoflow_function?: string,    // edge function da invocare
 *       redirect_url?: string,         // pagina dove portare l'utente
 *       hint?: string,
 *     },
 *     ai_meta: { model_used, tokens, cost_eur }
 *   }
 *
 * Una sola chiamata di classificazione. Un PDF misto resta manuale: nessuno split né merge automatico.
 */
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { bloccoScritturaAnalisiDocumentale } from "../_shared/accessoAnalisiDocumentale.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { aiOcrComplete as aiRouterComplete } from "../_shared/modelloOcr.ts";
import { buildStableAiIdempotencyKey } from "../_shared/directAiLedger.ts";
import { BUCKET_ANALISI_DOCUMENTI, valutaFile } from "../_shared/storageAmmesso.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { testoDentroIlPdf } from "../_shared/documentoTestoPrima.ts";
import { leggiJsonDalModello } from "../_shared/rispostaModello.ts";
import { erroreAiPerUtente, letturaNonRiuscita } from "../_shared/erroriAi.ts";
import { tipoFileDdt } from "../_shared/tipoFileDdt.ts";
import { MAX_DOCUMENTO_OCR_BYTE } from "../../../shared/documenti/formati.ts";
import { valutaSegmentazioneDocumento } from "../../../shared/documenti/segmentazione.ts";
import { contaPaginePdfCompleto } from "../_shared/sceltaModelloLettura.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CLASSIFICATION_PROMPT = `Sei un classificatore di documenti per un'azienda edile italiana.
Analizza il PDF/immagine allegato e classifica il tipo di documento.

TIPI DOCUMENTO (usa SOLO queste chiavi):
- "computo_metrico": BoQ/computo metrico estimativo. Tabella voci con codice/descrizione/U.M./quantità/prezzo/importo, capitoli, totale lavori.
- "ddt": Documento di Trasporto. Numero DDT, data, mittente/vettore, destinatario, elenco merce trasportata, peso/colli, NO prezzi (o solo descrittivi).
- "fattura": Fattura emessa o ricevuta. Numero fattura, data, P.IVA cedente+cessionario, righe imponibili, IVA, totale.
- "ricevuta": Ricevuta di pagamento (non fattura). Generalmente più semplice, no P.IVA obbligatoria.
- "contratto": Contratto/scrittura privata firmata, condizioni generali, articoli, firme. Es. contratto d'appalto, subappalto, fornitura.
- "preventivo": Offerta commerciale strutturata, righe con prezzi, validità offerta. Più semplice di un computo, più articolato di una ricevuta.
- "listino_prezzi": Listino fornitore/produttore. Tabella prodotti con codici, descrizioni, prezzi a listino.
- "biglietto_visita": Business card. Nome, ruolo, azienda, telefono, email, indirizzo.
- "foto_cantiere": Foto di un cantiere/lavoro in corso. Immagine documentale di avanzamento, non-conformità, posa, sicurezza.
- "foto_generale": Altra foto NON di cantiere. Es. foto di un prodotto, di un luogo, di una situazione generica.
- "tabella_finanziamento": Piano ammortamento finanziamento (Fiditalia, Compass, Findomestic). Rate, capitale, interessi.
- "documento_identita": CIE, patente, passaporto, codice fiscale, tessera.
- "verbale_collaudo": Verbale di collaudo o certificato di regolare esecuzione. Esito (positivo/con riserve/negativo), opera collaudata, riserve, firme tecniche.
- "polizza_assicurativa": Polizza assicurativa (RC, fideiussione, all-risks cantiere, decennale postuma). Compagnia, contraente, massimali, decorrenza, scadenza.
- "documento_pa": Documento di Pubblica Amministrazione. SCIA, CILA, permesso di costruire, DURC, certificato urbanistico, autorizzazione paesaggistica, abitabilità.
- "scheda_tecnica": Scheda tecnica prodotto/materiale (sicurezza SDS, marcatura CE, prestazioni). Caratteristiche tecniche, codici, certificazioni.
- "documento_generico": Documento testuale o report che non rientra negli altri tipi (verbale riunione, analisi, lettera commerciale, FAQ).
- "altro": Nessuna delle precedenti / non riconoscibile.

REGOLE:
1. confidence 0.95+: il documento corrisponde chiaramente a un tipo
2. confidence 0.7-0.9: corrisponde ma con ambiguità (es. preventivo che assomiglia a contratto)
3. confidence < 0.5: non riesci a classificare con certezza
4. NON inventare. Se non capisci, ritorna "altro" con confidence bassa
5. reasoning: 1-2 frasi italiane che spiegano perché hai scelto quel tipo
6. Distingui "computo_metrico" (BoQ analitico, capitoli) da "preventivo" (offerta commerciale più sintetica).
7. "foto_cantiere" SOLO se vedi cantiere/lavori/operai/strutture in costruzione. Altrimenti "foto_generale".

EXTRA — estrai key_fields rilevanti per il tipo (in italiano, valori veri visti nel doc):
- computo_metrico: { oggetto_lavori, committente, impresa, totale_eur, iva_eur }
- ddt: { numero_ddt, data_ddt, mittente, destinatario, vettore, causale, n_righe, peso_kg, n_colli }
- fattura: { numero_fattura, data_fattura, partita_iva_emittente, ragione_sociale_emittente, partita_iva_cliente, imponibile_eur, iva_eur, totale_eur, scadenza }
- ricevuta: { data, importo_eur, beneficiario, modalita_pagamento }
- contratto: { tipo_contratto, parti, oggetto, importo_eur, data_firma, durata }
- preventivo: { numero_preventivo, data, cliente, oggetto, totale_eur, validita_giorni }
- listino_prezzi: { fornitore, anno_validita, n_prodotti_stimati, categorie }
- biglietto_visita: { nome, cognome, azienda, ruolo, telefono, email, indirizzo, sito_web }
- foto_cantiere: { soggetto, fase_lavoro, eventuali_anomalie, presenza_persone }
- foto_generale: { soggetto_principale, descrizione_libera }
- tabella_finanziamento: { finanziaria, importo_finanziato, n_rate, importo_rata, tan, taeg, decorrenza }
- documento_identita: { tipo_documento, nome_intestatario, numero_documento, scadenza }
- verbale_collaudo: { opera_collaudata, esito, data_collaudo, riserve, collaudatore, importo_lavori }
- polizza_assicurativa: { compagnia, numero_polizza, contraente, tipo_copertura, massimale_eur, decorrenza, scadenza, premio_eur }
- documento_pa: { tipo_documento, numero_protocollo, ente, oggetto, data, scadenza_validita }
- scheda_tecnica: { prodotto, fornitore, codice_articolo, certificazioni, classe_resistenza, anno }
- documento_generico: { titolo, autore, data, sintesi_oggetto }
- altro: { descrizione_libera }

PDF CON PIÙ PAGINE — riconosci i confini dei documenti nella STESSA chiamata:
- Restituisci document_segments con multiple_documents, uncertain e segments.
- Ogni segmento indica un documento distinto con start_page/end_page INCLUSIVI, numeri fisici
  del file a partire da 1 (non i numeri stampati), doc_type, confidence e label breve.
- Copri tutte le pagine, in ordine, senza sovrapposizioni. Una continuazione dello stesso
  documento resta nello stesso segmento. DDT con numeri diversi sono documenti separati
  anche se il tipo e il fornitore coincidono. Non sommare importi o unire le loro righe.
- Se non è chiaro dove inizi/finisca un documento, uncertain=true. Non inventare confini.
- Al massimo 32 segmenti: oltre questo limite uncertain=true, segments=[] e revisione umana.
- Anche per un singolo documento multipagina indica il segmento completo 1..ultima pagina.
- Questi segmenti sono soltanto una proposta per l'utente, non documenti già estratti o separati.

Ritorna SOLO JSON valido (no markdown):
{
  "doc_type": "...",
  "confidence": 0.X,
  "reasoning": "...",
  "key_fields": { ... },
  "document_segments": {
    "multiple_documents": false,
    "uncertain": false,
    "segments": [{ "start_page": 1, "end_page": 1, "doc_type": "...", "confidence": 0.9, "label": "..." }]
  }
}`;

interface ClassificationResult {
  doc_type: string;
  confidence: number;
  reasoning: string;
  key_fields: Record<string, unknown>;
  document_segments?: unknown;
}

// Mapping doc_type → next action
const NEXT_ACTION_MAP: Record<string, {
  kind: "autoflow" | "redirect" | "manual";
  autoflow_function?: string;
  redirect_url?: string;
  hint?: string;
}> = {
  computo_metrico: {
    kind: "autoflow",
    autoflow_function: "computo-ai-extract",
    hint: "Estrazione voci computo in corso…",
  },
  ddt: {
    kind: "autoflow",
    autoflow_function: "ddt-ai-extract",
    hint: "Estrazione DDT in corso…",
  },
  fattura: {
    kind: "autoflow",
    autoflow_function: "ai-fattura-ricevuta-ocr",
    hint: "OCR fattura in corso…",
  },
  ricevuta: {
    kind: "autoflow",
    autoflow_function: "ai-fattura-ricevuta-ocr",
    hint: "OCR ricevuta in corso…",
  },
  listino_prezzi: {
    kind: "autoflow",
    autoflow_function: "ai-listino-extract",
    hint: "Estrazione listino in corso…",
  },
  tabella_finanziamento: {
    kind: "autoflow",
    autoflow_function: "ai-tabella-finanziamento-extract",
    hint: "Estrazione piano di ammortamento…",
  },
  biglietto_visita: {
    kind: "autoflow",
    autoflow_function: "ai-biz-card-ocr",
    hint: "Estrazione contatto…",
  },
  preventivo: {
    kind: "autoflow",
    autoflow_function: "computo-ai-extract",
    hint: "Provo a estrarre il preventivo come computo. Rivedi le voci.",
  },
  // Nuovi tipi FASE 4 — gestiti da generic-doc-ai-extract
  verbale_collaudo: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Estrazione verbale collaudo (opera, esito, riserve)…",
  },
  polizza_assicurativa: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Estrazione polizza (compagnia, massimale, decorrenza, scadenza)…",
  },
  documento_pa: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Estrazione documento PA (numero protocollo, ente, scadenza)…",
  },
  scheda_tecnica: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Estrazione scheda tecnica (prodotto, certificazioni, classi)…",
  },
  documento_generico: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Estrazione contenuto + sintesi…",
  },
  foto_generale: {
    kind: "autoflow",
    autoflow_function: "generic-doc-ai-extract",
    hint: "Analisi visiva (soggetto, descrizione)…",
  },
  // Esistenti che restano redirect
  contratto: {
    kind: "redirect",
    redirect_url: "/azienda/contratti?tab=review",
    hint: "Per i contratti usa la sezione Contratti — review semantica AI",
  },
  foto_cantiere: {
    kind: "redirect",
    redirect_url: "/azienda/cantieri",
    hint: "Carica la foto direttamente nel cantiere di riferimento",
  },
  documento_identita: {
    kind: "manual",
    hint: "Documento d'identità rilevato — non viene processato automaticamente per privacy",
  },
  altro: {
    kind: "manual",
    hint: "Tipo documento non riconosciuto — verifica manualmente",
  },
};

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);

    const body = await req.json().catch(() => ({}));
    const {
      storage_bucket,
      storage_path,
      file_name,
      company_id,
      hint: _hint,
    } = body as {
      storage_bucket?: string;
      storage_path?: string;
      file_name?: string;
      file_size?: number;
      mime_type?: string;
      company_id?: string;
      hint?: string;
    };

    if (!storage_bucket || !storage_path || !file_name || !company_id) {
      return errorResponse(
        "storage_bucket, storage_path, file_name, company_id required",
        400, cors,
      );
    }
    await requireCompanyAccess(supabaseAdmin, userId, company_id, cors, { soloInterni: true });
    const writeBlock = await bloccoScritturaAnalisiDocumentale(req, company_id, cors);
    if (writeBlock) return writeBlock;

    // Download con la chiave di servizio di un bucket e un percorso scelti da chi
    // chiama (arrivano da ai-document-analyzer, che inoltra quelli del modale
    // «Importa documento»): solo quelli, vedi _shared/storageAmmesso.ts.
    const fileAmmesso = valutaFile({ bucket: storage_bucket, path: storage_path }, BUCKET_ANALISI_DOCUMENTI, { companyId: company_id, userId });
    if (!fileAmmesso.ok) return errorResponse("Bucket o percorso del file non validi", 400, cors);
    if (!fileAmmesso.conChiaveDiServizio) return errorResponse("File fuori dalle cartelle ammesse", 403, cors);

    // 1. Download file
    const { data: file, error: dlErr } = await supabaseAdmin.storage
      .from(storage_bucket)
      .download(storage_path);
    if (dlErr || !file) {
      return errorResponse(`Download fallito: ${dlErr?.message ?? "?"}`, 500, cors);
    }
    // file_size e mime_type del chiamante sono metadati, non autorizzano una
    // lettura. Verifica il Blob prima dell'allocazione e i byte prima dell'AI.
    if (file.size > MAX_DOCUMENTO_OCR_BYTE) return errorResponse("PDF e foto: massimo 18 MB.", 413, cors);
    const buffer = await (file as Blob).arrayBuffer();
    if (buffer.byteLength > MAX_DOCUMENTO_OCR_BYTE) return errorResponse("PDF e foto: massimo 18 MB.", 413, cors);
    let bytes: Uint8Array = new Uint8Array(buffer);
    const originalMimeType = tipoFileDdt(bytes);
    if (!originalMimeType) return errorResponse("Carica un PDF o una foto valida. Per Excel, XPWE e DCF usa l’importazione computi.", 400, cors);
    // Stesso percorso e dimensione non identificano il contenuto: un upload
    // sostitutivo non deve riusare la lettura/addebito di un documento diverso.
    const originalHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), b => b.toString(16).padStart(2, "0")).join("");
    let readingMimeType = originalMimeType;
    try {
      if (readingMimeType === "image/heic") {
        const { heicInJpeg } = await import("../_shared/conversioneHeic.ts");
        bytes = await heicInJpeg(bytes); readingMimeType = "image/jpeg";
      } else if (readingMimeType === "image/bmp") {
        const { bmpInPng } = await import("../_shared/conversioneBmp.ts");
        bytes = await bmpInPng(bytes); readingMimeType = "image/png";
      }
    } catch {
      return errorResponse("Foto non leggibile: salva una copia JPEG o PNG e riprova. L’originale è conservato.", 400, cors);
    }
    if (bytes.byteLength > MAX_DOCUMENTO_OCR_BYTE) return errorResponse("La copia per la lettura supera 18 MB: riduci la foto e riprova.", 413, cors);
    const base64 = bytesToBase64(bytes);

    // 2. Build multimodal message — supportiamo PDF e immagini
    const isImage = readingMimeType.startsWith("image/");
    // Conteggio strutturale sul file effettivo; mai usare pagine dichiarate dal chiamante o dall'AI.
    const pageCount = isImage ? 1 : await contaPaginePdfCompleto(bytes);
    const dataUrl = `data:${readingMimeType};base64,${base64}`;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userContent: any[] = [
      { type: "text", text: `Classifica questo documento. Nome file originale: "${file_name}". Pagine fisiche verificate: ${pageCount ?? "non determinabili"}. Restituisci JSON come specificato.` },
    ];
    // Per classificare un documento basta leggerlo: se il PDF ha il testo
    // dentro, la visione non serve (vedi `_shared/documentoTestoPrima.ts`).
    const testoPdf = isImage ? null : await testoDentroIlPdf(bytes);
    if (testoPdf) {
      userContent.push({ type: "text", text: testoPdf });
    } else if (isImage) {
      userContent.push({ type: "image_url", image_url: { url: dataUrl } });
    } else {
      userContent.push({
        type: "file",
        file: { filename: file_name, file_data: dataUrl },
      });
    }

    // 3. AI classify
    const t0 = Date.now();
    let aiResult;
    try {
      const idempotencyKey = await buildStableAiIdempotencyKey("document_ai_router", [
        company_id,
        userId,
        storage_bucket,
        storage_path,
        file_name,
        originalMimeType,
        buffer.byteLength,
        originalHash,
        "segments-v1",
        testoPdf ? "testo" : "file",
      ]);
      aiResult = await aiRouterComplete({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        supabase: supabaseAdmin as any,
        taskKey: "pdf_vision_extract",
        messages: [
          { role: "system", content: conRegoleDocumento(CLASSIFICATION_PROMPT) },
          { role: "user", content: userContent },
        ],
        params: { temperature: 0.0, max_tokens: pageCount !== null && pageCount > 1 ? 4000 : 1200 },
        responseFormat: { type: "json_object" },
        companyId: company_id,
        userId,
        idempotencyKey,
      });
    } catch (e) {
      // Prima ogni errore diventava «AI classifier error: <testo>» con 502, anche il credito finito
      // del provider: l'utente leggeva un testo tecnico e a volte si apriva la sua ricarica (30/10/2026).
      console.error("[document-ai-router] classificazione fallita:", e instanceof Error ? e.message : String(e));
      const noto = erroreAiPerUtente(e);
      if (noto) return jsonResponse(noto.body, noto.status, cors);
      return errorResponse(
        `AI classifier error: ${e instanceof Error ? e.message : String(e)}`,
        502, cors,
      );
    }
    const elapsedMs = Date.now() - t0;

    // 4. Parse
    const letto = leggiJsonDalModello(aiResult.content);
    if (!letto) {
      console.error("[document-ai-router] risposta del modello non leggibile:", String(aiResult.content ?? "").slice(0, 200));
      const e = letturaNonRiuscita();
      return jsonResponse(e.body, e.status, cors);
    }
    const parsed = letto as unknown as ClassificationResult;

    // 5. Sanitize doc_type
    const allowedTypes = Object.keys(NEXT_ACTION_MAP);
    if (!allowedTypes.includes(parsed.doc_type)) parsed.doc_type = "altro";
    parsed.confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));

    const fields = parsed.key_fields && typeof parsed.key_fields === "object" && !Array.isArray(parsed.key_fields)
      ? { ...parsed.key_fields } : {};
    // Chiavi di controllo riservate: una stringa nel documento non può autorizzare flussi client.
    for (const key of Object.keys(fields)) if (key.startsWith("_")) delete fields[key];
    const segmentazione = !isImage && (parsed.document_segments !== undefined || (pageCount !== null && pageCount > 1))
      ? valutaSegmentazioneDocumento({ proposta: parsed.document_segments,
        originale: { storage_bucket, storage_path, file_name, sha256: originalHash, page_count: pageCount },
        tipiConsentiti: allowedTypes, tipoClassificato: parsed.doc_type })
      : null;
    const revisioneSegmenti = segmentazione?.requires_human_decision === true;
    // Nessun parser verticale sul file misto intero, nessun totale/numero aggregato da collegare.
    const keyFields = revisioneSegmenti ? { _document_segments: segmentazione } : {
      ...fields, ...(segmentazione ? { _document_segments: segmentazione } : {}),
    };
    const next_action = revisioneSegmenti ? {
      kind: "manual",
      hint: "Questo PDF contiene più documenti o confini da verificare. Controlla i gruppi di pagine e separa i documenti prima di importarli. L’originale è conservato.",
    } : NEXT_ACTION_MAP[parsed.doc_type];

    return jsonResponse({
      success: true,
      doc_type: revisioneSegmenti ? "altro" : parsed.doc_type,
      confidence: parsed.confidence,
      reasoning: parsed.reasoning ?? "",
      key_fields: keyFields,
      ...(segmentazione ? { document_segments: segmentazione } : {}),
      next_action,
      file: {
        name: file_name,
        size: buffer.byteLength,
        pages_count: isImage ? 1 : pageCount,
        mime_type: originalMimeType,
        storage_bucket,
        storage_path,
      },
      ai_meta: {
        model_used: aiResult.modelUsed,
        tokens: aiResult.totalTokens,
        cost_eur: aiResult.costRealEur,
        cost_billed_eur: aiResult.costBilledEur,
        elapsed_ms: elapsedMs,
      },
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    const noto = erroreAiPerUtente(err);
    if (noto) return jsonResponse(noto.body, noto.status, getCorsHeaders(req));
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
