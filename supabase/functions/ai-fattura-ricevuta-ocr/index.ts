/**
 * Edge Function: ai-fattura-ricevuta-ocr
 *
 * OCR specializzato per fatture passive (fatture_ricevute):
 *   1. Riceve PDF/immagine fattura via storage_path
 *   2. Router AI estrae JSON e rilegge una sola volta eventuali problemi
 *   3. Solo se richiesto e completo, inserisce `fatture_ricevute` (idempotente per numero+cedente)
 *   4. Ritorna anteprima per conferma utente
 *
 * Lo stesso file non si legge due volte (14/11/2026): la risposta del modello si ricorda per
 * l'impronta SHA-256 del contenuto (ai_response_cache, 365 giorni, per azienda). Due caricamenti
 * dello stesso PDF, anche con nomi o percorsi diversi, fanno una sola lettura AI.
 *
 * Body:
 *   {
 *     storage_path: "company_id/file.pdf" | "user_id/file.pdf",
 *     storage_bucket?: "documenti-smart" | "silvio-uploads" | "...",
 *     bucket?: "silvio-uploads",         // legacy alias
 *     auto_create?: true                  // se true, crea record subito
 *   }
 */

import { puoCaricareFatturaRicevuta } from "../_shared/permessoDocumentoFiscale.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { aiOcrComplete as aiRouterComplete, chiaveModelloOcr } from "../_shared/modelloOcr.ts";
import { BUCKET_OCR_FATTURA, valutaFile } from "../_shared/storageAmmesso.ts";
import { conRegoleDocumento } from "../_shared/documentoNonFidato.ts";
import { controllaDocumento, conAvvisi } from "../_shared/controlliDocumento.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { erroreAiPerUtente } from "../_shared/erroriAi.ts";
import { chiaveLetturaFile, improntaFile } from "../_shared/improntaFile.ts";
import { sha256Hex } from "../_shared/improntaDocumento.ts";
import { normalizzaNumeriFattura } from "../../../shared/documenti/fattura.ts";
import { rimborsaAddebitoAi } from "../_shared/rimborsoAi.ts";
import { istruzioniRilettura, leggiDocumentoVerificato, LetturaDocumentoIncompleta } from "../_shared/letturaDocumentoVerificata.ts";
import { pagineDegliOriginali, partiPerRilettura } from "../_shared/partiRiletturaDocumento.ts";
import { MODELLO_OCR as MODELLO_LETTURA_ACCURATA } from "../_shared/modelloOcr.ts";

/** La fattura senza P.IVA già registrata (stesso fornitore, numero normalizzato, data), se c'è. */
async function fatturaSenzaPivaGiaRegistrata(
  // deno-lint-ignore no-explicit-any
  admin: any, companyId: string, ragioneSociale: unknown, numero: unknown, data: unknown,
): Promise<{ id: string; stato: string | null } | null> {
  const { data: righe, error } = await admin.rpc("fattura_ricevuta_doppione_senza_piva", {
    p_company: companyId,
    p_escludi: null,
    p_fornitore: null,
    p_ragione: typeof ragioneSociale === "string" ? ragioneSociale : null,
    p_numero: String(numero),
    p_data: String(data),
  });
  if (error) {
    console.error("[ai-fattura-ocr] controllo doppione senza P.IVA:", error.message);
    return null;
  }
  const r = Array.isArray(righe) ? righe[0] : null;
  return r ? { id: r.id as string, stato: (r.stato as string | null) ?? null } : null;
}

const SYSTEM_PROMPT = `Estrai da una fattura fornitore, italiana o estera, i seguenti campi in JSON.

Output SCHEMA (no commenti, no markdown):
{
  "numero_fattura": "string",
  "data_fattura": "YYYY-MM-DD",
  "data_scadenza": "YYYY-MM-DD | null",
  "tipo_documento": "TD01 (fattura) | TD04 (nota credito) | TD05 (nota debito) | other",
  "cedente": {
    "ragione_sociale": "string",
    "piva": "identificativo IVA come scritto sul documento | null",
    "cf": "string | null",
    "indirizzo": "string | null",
    "cap": "string | null",
    "comune": "string | null",
    "provincia": "string | null"
  },
  "imponibile_totale": number,
  "iva_totale": number,
  "totale_documento": number,
  "righe": [
    { "descrizione": "...", "quantita": number, "um": "...", "prezzo_unit": number, "totale_riga": number, "iva_pct": number }
  ],
  "riepilogo_iva": [
    { "aliquota": number, "imponibile": number, "imposta": number }
  ],
  "note": "string | null",
  "confidence": 0..1
}

Se un campo non è leggibile → null.
Numeri come number (no stringhe). Decimali con punto.
Conserva esattamente il prefisso nazionale della partita IVA del fornitore: per esempio DE123456789 resta DE123456789. Non aggiungere IT agli identificativi esteri e non sostituire il paese del fornitore con quello del destinatario. Se il prefisso non è scritto, non inventarlo.
Lingua italiano. Se è una NOTA CREDITO usa numeri positivi e segna tipo_documento='TD04'.
Quantità è soltanto il numero nella sua colonna: non ricavarlo da misure, confezioni, peso nella descrizione o dall'importo. Non convertire confezioni in pezzi e conserva i decimali.
Controlla tutte le pagine e tutte le righe, comprese continuazioni. Aggiungi "lettura":{"completa":true/false,"pagine_lette":[1],"righe_rilevate":numero delle righe viste,"problemi":[]}. Se una parte resta illeggibile, completa=false.
Aggiungi "evidenze":[{"campo":"numero_fattura oppure righe.0.quantita (indici da zero)","pagina":1,"testo":"citazione ESATTA del documento","riquadro":[0,0,1,1]}]. Coordinate facoltative 0..1 dall'angolo alto sinistro: omettile se non localizzabili. Se sul foglio è stampato un totale pagine (es.1di2), riporta anche lettura.pagine_totali_dichiarate=2; null se non indicato. Non inventare citazioni né coordinate. Usa i numeri di pagina ORIGINALI indicati nella rilettura.`;

interface OcrPayload {
  storage_path: string;
  bucket?: string;
  storage_bucket?: string;
  file_name?: string;
  mime_type?: string;
  company_id?: string;
  auto_create?: boolean;
}

Deno.serve(async (req: Request) => {
  const scadenza = Date.now() + 135_000;
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  try {
    const auth = await requireAuth(req, corsHeaders);
    const userId = auth.userId;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const supabaseAdmin = auth.supabaseAdmin as any;

    const body = (await req.json()) as OcrPayload;
    const storagePath = body?.storage_path?.trim();
    const bucket = body?.storage_bucket ?? body?.bucket ?? "silvio-uploads";
    const autoCreate = body?.auto_create ?? false;
    const requestedCompanyId = body?.company_id?.trim();

    if (!storagePath) return errorResponse("storage_path mancante", 400, corsHeaders);

    const { data: profile } = await supabaseAdmin
      .from("profiles").select("company_id").eq("id", userId).maybeSingle();
    const companyId: string | null = requestedCompanyId || profile?.company_id || null;
    if (!companyId) return errorResponse("Nessuna azienda associata", 400, corsHeaders);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, corsHeaders);

    // Gate carta (audit AI 2026-06): strumento a costo senza controllo pagamento.
    const paymentBlock = await gateAiPayment(supabaseAdmin, companyId, corsHeaders);
    if (paymentBlock) return paymentBlock;

    // Download e link firmato sono con la chiave di servizio. Il solo prefisso
    // utente/azienda non bastava (30/10/2026): il bucket era libero (con la
    // cartella della propria azienda si leggeva anche hr-documenti) e un
    // `%2e%2e` nel percorso faceva uscire la richiesta dallo storage. Ora bucket
    // e cartella devono essere tra quelli di _shared/storageAmmesso.ts.
    const fileAmmesso = valutaFile({ bucket, path: storagePath }, BUCKET_OCR_FATTURA, { companyId, userId });
    if (!fileAmmesso.ok) return errorResponse("Bucket o percorso del file non validi", 400, corsHeaders);
    if (!fileAmmesso.conChiaveDiServizio) {
      return errorResponse("storage_path fuori scope utente/azienda", 403, corsHeaders);
    }

    const { data: file, error: dlErr } = await supabaseAdmin.storage
      .from(bucket)
      .download(storagePath);
    if (dlErr || !file) {
      return errorResponse(`Download storage fallito: ${dlErr?.message ?? "file non trovato"}`, 500, corsHeaders);
    }
    const buffer = await (file as Blob).arrayBuffer();
    if (buffer.byteLength > 18 * 1024 * 1024) {
      return errorResponse("Documento troppo grande per OCR fattura (max 18MB)", 413, corsHeaders);
    }

    const mimeType = body?.mime_type || (file as Blob).type || "application/pdf";
    const impronta = await improntaFile(buffer);
    const base64 = bytesToBase64(buffer);
    const dataUrl = `data:${mimeType};base64,${base64}`;
    const isImage = mimeType.startsWith("image/");
    const userContent: unknown[] = [
      { type: "text", text: "Estrai dati fattura nel formato JSON specificato." },
      isImage
        ? { type: "image_url", image_url: { url: dataUrl, detail: "high" } }
        : {
            type: "file",
            file: {
              filename: body?.file_name ?? storagePath.split("/").pop() ?? "fattura.pdf",
              file_data: dataUrl,
            },
          },
    ];

    const { data: signed } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(storagePath, 600);
    const previewUrl = signed?.signedUrl ?? null;

    const originali = [{ bytes: new Uint8Array(buffer), mime: mimeType, nome: body?.file_name ?? storagePath.split("/").pop() ?? "fattura.pdf" }];
    const pagineAttese = await pagineDegliOriginali(originali);
    const cacheLetture = new WeakMap<object, string>();
    const verifica = await leggiDocumentoVerificato<Awaited<ReturnType<typeof aiRouterComplete>>>({
      tipo: "fattura", pagineAttese, scadenza,
      rimborsa: async (r, motivo) => {
        const rimborso = await rimborsaAddebitoAi(supabaseAdmin, { ledgerId: r.ledgerId, motivo });
        // Il router mette in cache le risposte terminate. Un JSON malformato con
        // finish_reason=stop deve poter essere riletto al prossimo caricamento.
        const chiave = cacheLetture.get(r);
        if (chiave) try {
          const inputHash = await sha256Hex(new TextEncoder().encode(`fattura_ricevuta_ocr|${chiave}|${JSON.stringify({ type: "json_object" })}`));
          const { error } = await supabaseAdmin.from("ai_response_cache").delete()
            .eq("task_key", "fattura_ricevuta_ocr").eq("company_id", companyId).eq("input_hash", inputHash);
          if (error) console.warn("[ai-fattura-ricevuta-ocr] cache incompleta non rimossa");
        } catch { console.warn("[ai-fattura-ricevuta-ocr] cache incompleta non rimossa"); }
        return rimborso;
      },
      leggi: async passo => {
        const selezionate = passo.tentativo ? await partiPerRilettura(originali, passo.pagine) : [];
        const cacheKey = chiaveModelloOcr(chiaveLetturaFile(`fattura_ricevuta_ocr_verificata_v2_${passo.tentativo}_${passo.modalita}`, impronta));
        const risposta = await aiRouterComplete({
          supabase: supabaseAdmin,
          taskKey: "fattura_ricevuta_ocr",
          messages: [
            { role: "system", content: conRegoleDocumento(SYSTEM_PROMPT) },
            { role: "user", content: [...(selezionate.length ? selezionate : userContent), ...(passo.tentativo ? [{ type: "text", text: istruzioniRilettura(passo) }] : [])] },
          ],
          turnControl: passo.controlloTempo,
      ...(passo.tentativo ? { forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true } : {}),
          params: { max_tokens: passo.tentativo && passo.modalita === "completa" ? 16000 : 10000, temperature: 0.0,
            timeoutMs: Math.max(1, Math.min(passo.timeoutMs, scadenza - Date.now())) },
          responseFormat: { type: "json_object" },
          companyId,
          userId,
          idempotencyKey: `ocr_fattura_${companyId}_${impronta}:verificata-v1:${passo.tentativo}:${passo.modalita}`,
          estimatedCostEur: 0.12,
          // Stesso contenuto = stessa lettura: la chiave è l'impronta del file, non il percorso.
          cacheTtlDays: 365,
          cacheSoloSeFinita: true,
          cacheKey,
          motivo: "lettura di un file mai letto (nessun XML)",
        });
        cacheLetture.set(risposta, cacheKey);
        return risposta;
      },
    });
    const aiResult = verifica.risposta;
    const parsed = normalizzaNumeriFattura(verifica.dati);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cedente = (parsed.cedente ?? {}) as any;

    // Già registrata? Lo dice l'indice univoco del database, ma solo a chi prova a salvarla:
    // qui lo si sa prima, anche per chi sta guardando l'anteprima (30/10/2026).
    let giaRegistrata: { id: string; stato: string | null } | null = null;
    const pivaLetta = typeof cedente.piva === "string" ? cedente.piva.replace(/\s+/g, "").toUpperCase() : "";
    if (pivaLetta && parsed.numero_fattura && parsed.data_fattura) {
      const senzaIt = pivaLetta.replace(/^IT/, "");
      const { data: gia } = await supabaseAdmin
        .from("fatture_ricevute")
        .select("id, stato")
        .eq("company_id", companyId)
        .in("cedente_piva", [...new Set([pivaLetta, senzaIt, `IT${senzaIt}`])])
        .eq("numero_fattura", String(parsed.numero_fattura))
        .eq("data_fattura", String(parsed.data_fattura))
        .limit(1)
        .maybeSingle();
      if (gia) giaRegistrata = { id: gia.id as string, stato: (gia.stato as string | null) ?? null };
    }
    // Senza P.IVA (fornitore estero, P.IVA non letta) l'indice univoco non vale: il 24/11/2026 la stessa
    // fattura è entrata tre volte. Si cerca per ragione sociale e numero normalizzati e data, come fa il
    // trigger trg_fattura_ricevuta_doppione_senza_piva (migrazione 20290816110000).
    if (!pivaLetta && parsed.numero_fattura && parsed.data_fattura) {
      giaRegistrata = await fatturaSenzaPivaGiaRegistrata(supabaseAdmin, companyId, cedente.ragione_sociale, parsed.numero_fattura, parsed.data_fattura);
    }
    const controlli = conAvvisi(
      controllaDocumento("fattura", parsed),
      giaRegistrata
        ? [{
            code: "fattura_gia_registrata",
            field: "numero_fattura",
            message: `Questa fattura risulta già registrata${giaRegistrata.stato ? ` (stato: ${giaRegistrata.stato})` : ""}`,
            severity: "warn" as const,
          }]
        : [],
    );

    // Auto-create record se richiesto (una fattura già registrata non si inserisce di nuovo)
    let createdId: string | null = autoCreate && giaRegistrata ? giaRegistrata.id : null;
    const tokenUtente = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    if (autoCreate && !giaRegistrata && !(await puoCaricareFatturaRicevuta(tokenUtente, companyId, req.headers.get("x-azienda-scheda")))) {
      return errorResponse("Per caricare una fattura ricevuta serve il permesso su fatture, costi o commesse.", 403, corsHeaders);
    }
    const revisione = parsed.revisione as { completa?: boolean; proposte?: Array<{ campo?: string }>; problemi?: Array<{ campo?: string }> };
    const autoCreateSospeso = autoCreate && !giaRegistrata && (revisione?.completa !== true || !!revisione?.proposte?.length
      || controlli.warnings.some(w => w.severity === "error" || /^(missing_|data_non_valida)/.test(w.code)));
    if (autoCreate && !giaRegistrata && !autoCreateSospeso) {
      const { data: ins, error: insErr } = await supabaseAdmin
        .from("fatture_ricevute")
        .insert({
          company_id: companyId,
          numero_fattura: parsed.numero_fattura,
          data_fattura: parsed.data_fattura,
          tipo_documento: parsed.tipo_documento ?? "TD01",
          cedente_ragione_sociale: cedente.ragione_sociale,
          cedente_piva: cedente.piva,
          cedente_cf: cedente.cf,
          cedente_indirizzo: cedente.indirizzo,
          cedente_cap: cedente.cap,
          cedente_comune: cedente.comune,
          cedente_provincia: cedente.provincia,
          imponibile_totale: parsed.imponibile_totale,
          iva_totale: parsed.iva_totale,
          totale_documento: parsed.totale_documento,
          righe: parsed.righe ?? [],
          riepilogo_iva: parsed.riepilogo_iva ?? [],
          pdf_url: previewUrl,
          pdf_storage_bucket: bucket,
          pdf_storage_path: storagePath,
          stato: "non_letta",
          note: `OCR Silvio (confidence ${parsed.confidence ?? "n/a"})`,
        })
        .select("id").single();
      if (insErr) {
        // 23505 = duplicato sull'unique index naturale PARZIALE ux_fatture_ricevute_natural
        // (company_id, cedente_piva, numero_fattura, data_fattura). Le upsert via PostgREST
        // non possono inferire un indice parziale (manca il predicato) → 42P10. Come
        // ricevi-sdi: insert semplice + recupero dell'id esistente se già registrata.
        if ((insErr as { code?: string }).code === "23505" && !pivaLetta) {
          createdId = (await fatturaSenzaPivaGiaRegistrata(supabaseAdmin, companyId, cedente.ragione_sociale, parsed.numero_fattura, parsed.data_fattura))?.id ?? null;
        } else if ((insErr as { code?: string }).code === "23505") {
          const { data: existing } = await supabaseAdmin
            .from("fatture_ricevute")
            .select("id")
            .eq("company_id", companyId)
            .eq("cedente_piva", cedente.piva)
            .eq("numero_fattura", parsed.numero_fattura)
            .eq("data_fattura", parsed.data_fattura)
            .maybeSingle();
          createdId = existing?.id ?? null;
        } else {
          console.error("[ai-fattura-ocr] insert failed:", insErr);
        }
      } else {
        createdId = ins?.id ?? null;
      }
    }

    return jsonResponse({
      ok: true,
      extracted: parsed,
      cost_real_eur: verifica.tentativi.reduce((s, r) => s + (r.costRealEur ?? 0), 0),
      duration_ms: verifica.tentativi.reduce((s, r) => s + (r.durationMs ?? 0), 0),
      model_used: aiResult.modelUsed,
      ledger_id: aiResult.ledgerId ?? null,
      // Stesso file già letto: risposta dalla cache, nessuna nuova lettura AI.
      letta_da_cache: verifica.tentativi.every(r => r.prechargeReason === "cache_hit"),
      letture: verifica.tentativi.length,
      impronta_file: impronta,
      created_invoice_id: createdId,
      auto_create_sospeso: autoCreateSospeso,
      preview_url: previewUrl,
      file_ref: { bucket, storage_path: storagePath },
      // Cosa non torna nella lettura (P.IVA, totali, riepilogo IVA, date, doppione) e quali campi guardare.
      controlli: { warnings: controlli.warnings, score: controlli.score, da_verificare: [...new Set([
        ...controlli.daVerificare,
        ...(revisione?.problemi ?? []).map(p => p.campo).filter((p): p is string => typeof p === "string"),
        ...(revisione?.proposte ?? []).map(p => p.campo).filter((p): p is string => typeof p === "string"),
      ])] },
      gia_registrata: giaRegistrata,
    }, 200, corsHeaders);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof LetturaDocumentoIncompleta) return errorResponse(err.message, 502, corsHeaders);
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[ai-fattura-ricevuta-ocr] error:", msg);
    const e = erroreAiPerUtente(err);
    if (e) return jsonResponse(e.body, e.status, corsHeaders);
    return errorResponse(msg, 500, corsHeaders);
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.

// 18/11/2026: ripubblicata per _shared/documentoNonFidato.ts (niente falso avviso «istruzioni rivolte all'AI») e _shared/estrazioneDdt.ts (niente numero d'esempio copiabile).
