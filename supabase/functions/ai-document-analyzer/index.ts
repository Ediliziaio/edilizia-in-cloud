/**
 * Edge Function: ai-document-analyzer (MP-07)
 *
 * Sessione 3 / MP-07 — Orchestratore unificato per analisi documenti AI.
 * Sopra al `document-ai-router` esistente, aggiunge:
 *
 *   1. Idempotenza forte via sha256 (skip re-processing).
 *   2. Chiamata document-ai-router per classification + dispatch.
 *   3. Validation strutturata post-parsing:
 *      - Fatture/ricevute: P.IVA italiana 11 cifre (Luhn check), totali == imponibile + IVA,
 *        somma righe == subtotale (tolleranza 0.05€).
 *      - Computi/preventivi: somma righe == totale lavori (tolleranza 1€).
 *      - DDT: presenza mittente + destinatario + righe.
 *   4. Upsert in document_analysis_results con status (success / review_required / failed).
 *   5. Hand-off a document-ai-linker per cross-reference (best-effort).
 *
 * Input:
 *   { storage_bucket, storage_path, file_name, mime_type, file_size, hint? }
 *
 * Output:
 *   {
 *     analysis_id,
 *     doc_type, classification_confidence,
 *     parser_used, structured_fields,
 *     validation: { valid, warnings: [], score: 0..1 },
 *     status, processing_time_ms, cost_eur
 *   }
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { gateAiPayment } from "../_shared/requirePaymentMethod.ts";
import { BUCKET_ANALISI_DOCUMENTI, valutaFile } from "../_shared/storageAmmesso.ts";
import { controllaDocumento, statoAnalisi } from "../_shared/controlliDocumento.ts";
import { bytesToBase64 } from "../_shared/base64.ts";
import { erroreAiPerUtente, erroreDaCorpo, type ErroreAiPerUtente } from "../_shared/erroriAi.ts";
import { ESTENSIONI_COMPUTO_NATIVO, MAX_DOCUMENTO_OCR_BYTE, estensioneDocumento, limiteImportazioneDocumento, mimeDocumentoOcr } from "../../../shared/documenti/formati.ts";
import { tipoFileDdt } from "../_shared/tipoFileDdt.ts";
import { richiedeRevisioneSegmenti } from "../../../shared/documenti/segmentazione.ts";
import { propostaSenzaImporti, type PropostaOrdine } from "../../../shared/documenti/proposteOrdine.ts";

interface AnalyzeRequest {
  storage_bucket: string;
  storage_path: string;
  company_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  original_storage_bucket?: string;
  original_storage_path?: string;
  original_file_name?: string;
  original_mime_type?: string;
  original_file_size?: number;
  hint?: string;
  /** Soltanto lettura RLS del risultato richiesto: nessun claim, file o provider. */
  cached_only_analysis_id?: string;
  /** La persona ha chiesto di ripetere una lettura rimasta senza esito, sapendo che può costare di nuovo. */
  ripeti_esito_incerto?: boolean;
}

type AnyRecord = Record<string, unknown>;

interface ValidationWarning {
  code: string;
  field?: string;
  message: string;
  severity: "info" | "warn" | "error";
}

interface ParserInvocation {
  functionName: string;
  body: AnyRecord;
  metadata?: AnyRecord;
}

class ErroreFileDocumento extends Error {
  constructor(message: string, public status: number) { super(message); }
}

function verificaDimensioneDocumento(nome: string, size: unknown, mime = ""): void {
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0) throw new ErroreFileDocumento("Il documento è vuoto o la dimensione non è valida.", 400);
  const limite = mime === "application/pdf" || mime.startsWith("image/") ? MAX_DOCUMENTO_OCR_BYTE : limiteImportazioneDocumento(nome);
  if (size > limite) throw new ErroreFileDocumento(limite === MAX_DOCUMENTO_OCR_BYTE
    ? "PDF e foto: massimo 18 MB. Dividi il documento o usa l'importazione computi dedicata."
    : "Il computo supera il limite di 50 MB.", 413);
}

/** Un errore di un'altra funzione, già nella forma da dare al client (codice e stato): si rilancia com'è. */
class ErroreRilanciato extends Error {
  constructor(public noto: ErroreAiPerUtente) {
    super(noto.body.error);
  }
}

/**
 * supabase-js maschera il corpo con «Edge Function returned a non-2xx status code»: il motivo
 * vero, e il nostro codice se c'è, sta nel corpo della risposta.
 */
async function leggiErroreFunzione(err: unknown): Promise<{ corpo: unknown; messaggio: string }> {
  const ctx = (err as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.text === "function") {
    try {
      const testo = await ctx.text();
      try {
        const corpo = JSON.parse(testo) as { error?: string; message?: string };
        return { corpo, messaggio: corpo.error ?? corpo.message ?? (testo.slice(0, 300) || "errore") };
      } catch {
        return { corpo: null, messaggio: testo.slice(0, 300) || "errore" };
      }
    } catch { /* corpo già letto o assente */ }
  }
  return { corpo: null, messaggio: err instanceof Error ? err.message : String(err) };
}

// ──────────────────────────────────────────────────────────────────────────
// Hash file da storage (sha256)
// ──────────────────────────────────────────────────────────────────────────
async function hashStorageFile(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  bucket: string,
  path: string,
  fileName: string,
  mimeType: string,
): Promise<{ sha256: string; size: number }> {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) throw new ErroreFileDocumento("Documento non trovato nello storage: caricalo di nuovo.", 404);
  // Conta i byte reali prima di allocare/base64/invocare altri parser: file_size del client non è una prova.
  verificaDimensioneDocumento(fileName, data.size, mimeType);
  if (typeof data.type === "string") verificaDimensioneDocumento(fileName, data.size, data.type.toLowerCase());
  const buffer = await data.arrayBuffer();
  verificaDimensioneDocumento(fileName, buffer.byteLength, mimeType);
  // Un PDF rinominato .xlsx non ottiene il limite riservato ai computi nativi.
  const formatoReale = tipoFileDdt(new Uint8Array(buffer));
  if (formatoReale) verificaDimensioneDocumento(fileName, buffer.byteLength, formatoReale);
  const hashBuf = await crypto.subtle.digest("SHA-256", buffer);
  return {sha256: Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, "0")).join(""), size: buffer.byteLength};
}

function safeStorageName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 140) || "documento.pdf";
}

function inferComputoFileType(fileName?: string, mimeType?: string): "pdf" | "xlsx" | "xls" | "xpwe" | "dcf" | "image" {
  const lower = String(fileName ?? "").toLowerCase();
  if ((mimeType ?? "").startsWith("image/")) return "image";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".xls")) return "xls";
  if (lower.endsWith(".xpwe")) return "xpwe";
  if (lower.endsWith(".dcf")) return "dcf";
  return "pdf";
}

async function downloadStorageAsBase64(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  bucket: string,
  path: string,
): Promise<{ base64: string; blob: Blob; bytes: number }> {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) {
    throw new Error(`download storage: ${error?.message ?? "file non trovato"}`);
  }
  const blob = data as Blob;
  const buffer = await blob.arrayBuffer();
  const bytes = buffer.byteLength;
  return { base64: bytesToBase64(buffer), blob, bytes };
}

async function copyStorageForParser(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  params: {
    fromBucket: string;
    fromPath: string;
    toBucket: string;
    toPath: string;
    mimeType?: string;
  },
): Promise<string> {
  if (params.fromBucket === params.toBucket && params.fromPath === params.toPath) {
    return params.toPath;
  }
  const { blob } = await downloadStorageAsBase64(supabase, params.fromBucket, params.fromPath);
  const { error } = await supabase.storage
    .from(params.toBucket)
    .upload(params.toPath, blob, {
      contentType: params.mimeType ?? "application/pdf",
      upsert: false,
    });
  if (error && !String(error.message ?? "").toLowerCase().includes("already exists")) {
    throw new Error(`copy ${params.toBucket}: ${error.message}`);
  }
  return params.toPath;
}

async function ensureComputoUpload(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  params: {
    companyId: string;
    userId: string;
    storageBucket: string;
    storagePath: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    analysisId: string;
  },
): Promise<string> {
  let computoStoragePath = params.storagePath;
  const fileName = params.fileName ?? params.storagePath.split("/").pop() ?? "computo.pdf";

  if (params.storageBucket !== "computi") {
    const { blob, bytes } = await downloadStorageAsBase64(
      supabaseAdmin,
      params.storageBucket,
      params.storagePath,
    );
    computoStoragePath = `${params.companyId}/document-ai/${params.analysisId}-${safeStorageName(fileName)}`;
    const { error: upErr } = await supabaseAdmin.storage
      .from("computi")
      .upload(computoStoragePath, blob, {
        contentType: params.mimeType ?? "application/pdf",
        upsert: false,
      });
    if (upErr && !String(upErr.message ?? "").toLowerCase().includes("already exists")) {
      throw new Error(`copy computo: ${upErr.message}`);
    }
    params.fileSize = params.fileSize ?? bytes;
  }

  const { data: upload, error } = await supabaseAdmin
    .from("computo_uploads")
    .insert({
      company_id: params.companyId,
      uploaded_by: params.userId,
      file_name: fileName,
      file_type: inferComputoFileType(fileName, params.mimeType),
      file_size: params.fileSize ?? 0,
      storage_path: computoStoragePath,
      extraction_status: "uploading",
    })
    .select("id")
    .single();

  if (error || !upload?.id) {
    throw new Error(`computo_uploads insert: ${error?.message ?? "id mancante"}`);
  }
  return upload.id as string;
}

async function buildParserInvocation(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  params: {
    parserName: string;
    docType: string;
    companyId: string;
    userId: string;
    analysisId: string;
    storageBucket: string;
    storagePath: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    hint?: string;
    tempoMs: number;
  },
): Promise<ParserInvocation | null> {
  const resolvedFileName = params.fileName ?? params.storagePath.split("/").pop() ?? "documento";
  const baseStorageBody = {
    storage_bucket: params.storageBucket,
    storage_path: params.storagePath,
    file_name: resolvedFileName,
    mime_type: params.mimeType ?? "application/pdf",
    company_id: params.companyId,
  };

  switch (params.parserName) {
    case "ddt-ai-extract":
      return { functionName: params.parserName, body: baseStorageBody };

    case "generic-doc-ai-extract":
      return {
        functionName: params.parserName,
        body: { ...baseStorageBody, doc_type: params.docType },
      };

    case "ai-fattura-ricevuta-ocr":
      return {
        functionName: params.parserName,
        body: {
          storage_bucket: params.storageBucket,
          bucket: params.storageBucket,
          storage_path: params.storagePath,
          file_name: resolvedFileName,
          mime_type: params.mimeType ?? "application/pdf",
          company_id: params.companyId,
          auto_create: false,
        },
      };

    case "computo-ai-extract": {
      const computoUploadId = await ensureComputoUpload(supabaseAdmin, {
        companyId: params.companyId,
        userId: params.userId,
        storageBucket: params.storageBucket,
        storagePath: params.storagePath,
        fileName: params.fileName,
        fileSize: params.fileSize,
        mimeType: params.mimeType,
        analysisId: params.analysisId,
      });
      return {
        functionName: params.parserName,
        body: { computoUploadId },
        metadata: { computo_upload_id: computoUploadId },
      };
    }

    case "ai-tabella-finanziamento-extract":
      {
        const financeStoragePath = params.storageBucket === "finanziamenti-tabelle"
          ? params.storagePath
          : await copyStorageForParser(supabaseAdmin, {
              fromBucket: params.storageBucket,
              fromPath: params.storagePath,
              toBucket: "finanziamenti-tabelle",
              toPath: `${params.companyId}/document-ai/${params.analysisId}-${safeStorageName(resolvedFileName)}`,
              mimeType: params.mimeType,
            });
        if (!financeStoragePath.startsWith(`${params.companyId}/`)) return null;
        return {
          functionName: params.parserName,
          body: { storage_path: financeStoragePath, hint: params.hint ? { note: params.hint } : undefined, tempo_ms: params.tempoMs },
        };
      }

    case "ai-listino-extract":
      {
        const listinoStoragePath = params.storageBucket === "listini-tmp" && params.storagePath.startsWith(`${params.userId}/`)
          ? params.storagePath
          : await copyStorageForParser(supabaseAdmin, {
              fromBucket: params.storageBucket,
              fromPath: params.storagePath,
              toBucket: "listini-tmp",
              toPath: `${params.userId}/document-ai/${params.analysisId}-${safeStorageName(resolvedFileName)}`,
              mimeType: params.mimeType,
            });
        if (!listinoStoragePath.startsWith(`${params.userId}/`)) return null;
        return {
          functionName: params.parserName,
          // Il gateway conta 150 secondi da quando è partita l'analisi, non da quando parte il lettore.
          body: { storage_path: listinoStoragePath, object_type: "product", tempo_ms: params.tempoMs },
        };
      }

    case "ai-biz-card-ocr": {
      if (!(params.mimeType ?? "").startsWith("image/")) return null;
      const { base64 } = await downloadStorageAsBase64(supabaseAdmin, params.storageBucket, params.storagePath);
      return {
        functionName: params.parserName,
        body: {
          image_base64: base64,
          mime: params.mimeType ?? "image/jpeg",
          company_id: params.companyId,
          auto_create_contact: false,
        },
      };
    }

    default:
      return null;
  }
}

/** Le pagine o le fasce che il lettore dichiara di non aver letto per intero; `null` se ha letto tutto. */
function parteNonLetta(res: AnyRecord): string | null {
  const l = (res.lettura ?? {}) as { pagine_mancanti?: number[]; pagine_parziali?: number[]; parziale?: boolean };
  const pagine = [...new Set([...(l.pagine_mancanti ?? []), ...(l.pagine_parziali ?? [])])].sort((a, b) => a - b);
  const fasce = Array.isArray(res.fasce_mancanti) ? res.fasce_mancanti : [];
  if (pagine.length) return `Lettura incompleta: controlla le pagine ${pagine.join(", ")}.`;
  if (fasce.length) return `Lettura incompleta: controlla le fasce ${fasce.join(", ")}.`;
  return l.parziale ? "Lettura incompleta: il documento non è stato letto fino in fondo." : null;
}

function normalizeParserResult(
  parserName: string,
  parserRes: unknown,
  metadata?: AnyRecord,
): AnyRecord {
  const res = (parserRes && typeof parserRes === "object" ? parserRes : {}) as AnyRecord;
  let extracted: AnyRecord;

  if (parserName === "ddt-ai-extract") {
    extracted = ((res.ddt as AnyRecord | undefined) ?? res) as AnyRecord;
  } else if (parserName === "generic-doc-ai-extract" || parserName === "ai-fattura-ricevuta-ocr" || parserName === "ai-biz-card-ocr") {
    extracted = ((res.extracted as AnyRecord | undefined) ?? res) as AnyRecord;
  } else if (parserName === "ai-listino-extract") {
    extracted = {
      rows: res.rows ?? [],
      confidence: res.confidence ?? null,
      detected_supplier: res.detected_supplier ?? null,
      lettura: res.lettura ?? null,
    };
  } else if (parserName === "ai-tabella-finanziamento-extract") {
    extracted = {
      rows: res.rows ?? [],
      detected: res.detected ?? null,
      confidence: res.confidence ?? null,
      fasce_mancanti: res.fasce_mancanti ?? [],
    };
  } else {
    extracted = res;
  }

  return metadata ? { ...extracted, _parser_meta: metadata } : extracted;
}

// ──────────────────────────────────────────────────────────────────────────
// Main handler
// ──────────────────────────────────────────────────────────────────────────
// Confronto atomico su versione della riga: updated_at viene aggiornato dal trigger DB.
// Un processing scaduto NON è un permesso di ripetere una chiamata già addebitata.
const ATTESA_ANALISI_MS = 5 * 60_000;
const ANALYSIS_COLUMNS = "id, updated_at, doc_type, classification_confidence, parser_used, structured_fields, validation_warnings, status, error_message, pages_count, processing_time_ms, cost_eur, storage_bucket, storage_path, file_name, mime_type, file_size_bytes";
/** Il token di concorrenza resta nel record, non nei DTO pubblici. */
function campiPubbliciAnalisi(fields: unknown): AnyRecord | null {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return null;
  const publicFields = { ...fields as AnyRecord };
  delete publicFields._analysis_claim;
  return publicFields;
}
function rispostaRiconciliazione(analysisId: string, cors: Record<string, string>): Response {
  return jsonResponse({ analysis_id: analysisId, status: "processing", code: "analysis_reconciliation_required",
    error: "L'esito della lettura precedente non è ancora certo. Verifica l'analisi prima di ripeterla: non sono state avviate altre chiamate AI." }, 409, cors);
}
/** Il lavoro si è chiuso senza sapere com'è andata, oppure è fermo da più tempo di quanto una funzione possa vivere. */
function senzaEsito(row: AnyRecord): boolean {
  if (row.status !== "processing") return false;
  const age = Date.now() - Date.parse(String(row.updated_at ?? ""));
  return !Number.isFinite(age) || age >= ATTESA_ANALISI_MS || row.error_message === "analysis_outcome_uncertain";
}
function rispostaAnalisiEsistente(row: AnyRecord, cors: Record<string, string>): Response | null {
  if (row.status === "success" || row.status === "review_required") {
    const segmentiDaRivedere = richiedeRevisioneSegmenti(row.structured_fields as AnyRecord | null);
    const warnings = (row.validation_warnings ?? []) as ValidationWarning[];
    const fields = campiPubbliciAnalisi(row.structured_fields) ?? {};
    const review = fields._analysis_review && typeof fields._analysis_review === "object" && !Array.isArray(fields._analysis_review)
      ? fields._analysis_review as AnyRecord : {};
    // Le analisi precedenti non conservavano il riepilogo del classificatore.
    // Mostra solo valori realmente estratti, senza riaprire file o chiamare l'AI.
    const legacyFields: AnyRecord = {};
    for (const [key, value] of Object.entries(fields)) {
      if (key.startsWith("_") || ["raw_text", "full_text", "ocr_text", "document_text"].includes(key)) continue;
      if (value === null || ["string", "number", "boolean"].includes(typeof value)) legacyFields[key] = value;
      else if (value && typeof value === "object" && !Array.isArray(value)) {
        for (const [childKey, childValue] of Object.entries(value)) {
          if (!childKey.startsWith("_") && !["raw_text", "full_text", "ocr_text", "document_text"].includes(childKey) && (childValue === null || ["string", "number", "boolean"].includes(typeof childValue))) legacyFields[`${key}_${childKey}`] = childValue;
        }
      }
    }
    const haParser = typeof row.parser_used === "string" && !["pending", "router_only", "router_classified"].includes(row.parser_used);
    return jsonResponse({ analysis_id: row.id, cached: true, doc_type: row.doc_type,
      classification_confidence: row.classification_confidence, parser_used: row.parser_used,
      reasoning: review.reasoning ?? null,
      key_fields: review.key_fields ?? legacyFields,
      // È solo la CTA di revisione: non invoca il parser e non registra dati.
      next_action: segmentiDaRivedere ? { kind: "manual" } : review.next_action ?? (haParser && Object.keys(fields).some(key => !key.startsWith("_")) ? { kind: "autoflow" } : { kind: "manual" }),
      structured_fields: campiPubbliciAnalisi(row.structured_fields),
      validation: { warnings, valid: !segmentiDaRivedere && !warnings.some(w => w.severity === "error"), score: review.score ?? null },
      status: segmentiDaRivedere ? "review_required" : row.status,
      pages_count: row.pages_count ?? null, processing_time_ms: row.processing_time_ms ?? null, cost_eur: row.cost_eur ?? null,
      file: { storage_bucket: row.storage_bucket, storage_path: row.storage_path, name: row.file_name, mime_type: row.mime_type, size: row.file_size_bytes },
    }, 200, cors);
  }
  if (row.status !== "processing") return null;
  if (senzaEsito(row)) return rispostaRiconciliazione(String(row.id), cors);
  return jsonResponse({ analysis_id: row.id, status: "processing", retry_after_seconds: 3 }, 202, { ...cors, "Retry-After": "3" });
}

serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return errorResponse("POST only", 405, cors);

  const t0 = Date.now();
  try {
    const { userId, supabaseAdmin } = await requireAuth(req, cors);
    const body = (await req.json()) as AnalyzeRequest;
    const { storage_bucket, storage_path, company_id, file_name, mime_type, file_size, hint } = body;
    const cachedOnlyId = body.cached_only_analysis_id;
    if (cachedOnlyId !== undefined && (typeof cachedOnlyId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(cachedOnlyId))) {
      return errorResponse("Riferimento all'analisi non valido", 400, cors);
    }
    if ((!storage_bucket || !storage_path) && cachedOnlyId === undefined) {
      return errorResponse("storage_bucket and storage_path required", 400, cors);
    }
    // Resolve company_id dell'utente, ma rispetta l'azienda effettiva passata dal client
    // (necessario per super admin / company switcher).
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("company_id")
      .eq("id", userId)
      .single();
    const companyId = company_id ?? profile?.company_id;
    if (!companyId) return errorResponse("company_id non risolto per utente", 403, cors);
    await requireCompanyAccess(supabaseAdmin, userId, companyId, cors);
    const clientUtente = () => {
      const url = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY");
      if (!url || !anonKey) throw errorResponse("Lettura dell'analisi non disponibile.", 503, cors);
      return createClient(url, anonKey, {
        global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
    };

    // Le analisi dei documenti sono dell'ufficio: il cliente del portale si ferma prima dell'archivio, del file e
    // dell'AI. Gli altri permessi si guardano più sotto, solo per una lettura nuova.
    const esterno = await clientUtente().rpc("utente_e_cliente_esterno");
    if (esterno.error || typeof esterno.data !== "boolean") return errorResponse("Non è stato possibile verificare i permessi di analisi. Riprova tra poco.", 503, cors);
    if (esterno.data) return errorResponse("Non hai il permesso di avviare questa analisi documentale.", 403, cors);

    if (cachedOnlyId !== undefined) {
      // L'ID non autorizza una lettura con service role: valgono anche le policy
      // d'ufficio/ruolo, come nel polling client. Nessun fallback alla nuova AI.
      const supabaseUser = clientUtente();
      const { data: cached, error: cacheError } = await supabaseUser.from("document_analysis_results")
        .select(ANALYSIS_COLUMNS).eq("id", cachedOnlyId).eq("company_id", companyId).maybeSingle();
      if (cacheError) return errorResponse("Lettura dell'analisi non disponibile.", cacheError.code === "42501" ? 403 : 503, cors);
      if (!cached) return errorResponse("Analisi non disponibile o non accessibile.", 404, cors);
      return rispostaAnalisiEsistente(cached, cors) ?? jsonResponse({ analysis_id: cachedOnlyId,
        status: cached.status, code: "analysis_not_ready", error: "L'analisi non è pronta. Nessuna nuova lettura è stata avviata." }, 409, cors);
    }

    const resolvedFileName = file_name ?? storage_path?.split("/").pop() ?? "documento";
    const resolvedMimeType = (mime_type || mimeDocumentoOcr({name: resolvedFileName}) || "application/octet-stream").split(";")[0].trim().toLowerCase();
    const haOriginale = body.original_storage_bucket !== undefined || body.original_storage_path !== undefined;
    if (haOriginale && (!body.original_storage_bucket || !body.original_storage_path)) return errorResponse("Riferimento all'originale incompleto", 400, cors);
    const originalBucket = body.original_storage_bucket ?? storage_bucket;
    const originalPath = body.original_storage_path ?? storage_path;
    const originalName = body.original_file_name ?? (haOriginale ? originalPath?.split("/").pop() ?? resolvedFileName : resolvedFileName);
    const originalMime = (body.original_mime_type || (haOriginale ? mimeDocumentoOcr({name: originalName}) || resolvedMimeType : resolvedMimeType)).split(";")[0].trim().toLowerCase();

    // Bucket e percorso li sceglie chi chiama, e da qui partono il download, la
    // COPIA in altri bucket e l'inoltro ai parser, tutti con la chiave di servizio:
    // solo i file che il modale «Importa documento» carica nella cartella
    // dell'azienda (30/10/2026; un `%2e%2e` farebbe uscire la richiesta dallo
    // storage, vedi _shared/storageAmmesso.ts).
    const fileAmmesso = valutaFile({ bucket: storage_bucket, path: storage_path }, BUCKET_ANALISI_DOCUMENTI, { companyId, userId });
    if (!fileAmmesso.ok) return errorResponse("Bucket o percorso del file non validi", 400, cors);
    if (!fileAmmesso.conChiaveDiServizio) return errorResponse("File fuori dalle cartelle ammesse", 403, cors);
    const originaleAmmesso = valutaFile({ bucket: originalBucket, path: originalPath }, BUCKET_ANALISI_DOCUMENTI, { companyId, userId });
    if (!originaleAmmesso.ok) return errorResponse("Bucket o percorso dell'originale non validi", 400, cors);
    if (!originaleAmmesso.conChiaveDiServizio) return errorResponse("Originale fuori dalle cartelle ammesse", 403, cors);
    if (file_size !== undefined) verificaDimensioneDocumento(resolvedFileName, file_size, resolvedMimeType);
    if (body.original_file_size !== undefined) verificaDimensioneDocumento(originalName, body.original_file_size, originalMime);

    // ── 1) Hash file (idempotency) ──────────────────────────────────────
    const letto = await hashStorageFile(supabaseAdmin, storage_bucket, storage_path, resolvedFileName, resolvedMimeType);
    const originale = originalBucket === storage_bucket && originalPath === storage_path ? letto
      : await hashStorageFile(supabaseAdmin, originalBucket, originalPath, originalName, originalMime);
    const sha256 = originale.sha256;
    const originalFile = {storage_bucket: originalBucket, storage_path: originalPath, name: originalName, mime_type: originalMime, size: originale.size};
    const documentFiles = { originale: originalFile, lettura: {storage_bucket, storage_path, name: resolvedFileName, mime_type: resolvedMimeType, size: letto.size} };
    // ── 2) Rivendicazione atomica, anche quando due INSERT partono insieme ──
    const claimToken = crypto.randomUUID();
    const pendingFields = {
      company_id: companyId, storage_bucket: originalBucket, storage_path: originalPath,
      file_name: originalName, mime_type: originalMime, file_size_bytes: originale.size,
      structured_fields: { _document_files: documentFiles, _analysis_claim: claimToken }, sha256_hash: sha256,
      doc_type: "documento_generico", parser_used: "pending", status: "processing", uploaded_by: userId,
      error_message: null,
    };
    let owned: { id: string; updated_at: string } | null = null;
    let scritturaVerificata = false;
    for (let attempt = 0; attempt < 3 && !owned; attempt++) {
      const { data: existingAdmin, error: readError } = await supabaseAdmin.from("document_analysis_results")
        .select(ANALYSIS_COLUMNS).eq("company_id", companyId).eq("sha256_hash", sha256).maybeSingle();
      if (readError) return errorResponse("L'analisi non è verificabile adesso. Riprova tra poco.", 503, cors);
      let existing = existingAdmin;
      if (existing) {
        // Anche la cache trovata tramite hash deve rispettare la RLS del lettore,
        // senza trasformare la ricerca con service_role in una lettura privilegiata.
        const { data: visible, error: visibilityError } = await clientUtente().from("document_analysis_results")
          .select(ANALYSIS_COLUMNS).eq("id", existing.id).eq("company_id", companyId).maybeSingle();
        if (visibilityError) return errorResponse("Lettura dell'analisi non disponibile.", visibilityError.code === "42501" ? 403 : 503, cors);
        if (!visible) return errorResponse("Analisi non disponibile o non accessibile.", 404, cors);
        existing = visible;
        // «Ripeti la lettura» lo decide una persona, e solo su un'analisi senza esito: mai un retry automatico, e mai
        // sopra un lavoro ancora vivo. Il confronto su updated_at qui sotto lascia passare una sola richiesta.
        const ripeti = body.ripeti_esito_incerto === true && senzaEsito(existing);
        const response = ripeti ? null : rispostaAnalisiEsistente(existing, cors);
        if (response) return response;
        if (!ripeti && !["pending", "failed"].includes(existing.status) || typeof existing.updated_at !== "string") return rispostaRiconciliazione(existing.id, cors);
      }
      if (!scritturaVerificata) {
        // Il worker usa service_role per l'audit, quindi la sola RLS non basta.
        // Questa funzione dipende da auth.uid(): va chiamata con il JWT utente.
        const userClient = clientUtente();
        const permessi = await Promise.all([
          userClient.rpc("utente_sola_lettura", { p_company_id: companyId }),
          userClient.rpc("utente_bloccato"), userClient.rpc("e_solo_campo"),
        ]);
        if (permessi.some(p => p.error || typeof p.data !== "boolean")) return errorResponse("Non è stato possibile verificare i permessi di analisi. Riprova tra poco.", 503, cors);
        const [solaLettura, bloccato, soloCampo] = permessi.map(p => p.data);
        if (bloccato || soloCampo) return errorResponse("Non hai il permesso di avviare questa analisi documentale.", 403, cors);
        if (solaLettura) return jsonResponse({ code: "read_only", error: "Il tuo accesso è in sola lettura. Puoi visualizzare le analisi esistenti, ma non avviare o ripetere una lettura AI." }, 403, cors);
        const paymentBlock = await gateAiPayment(supabaseAdmin, companyId, cors);
        if (paymentBlock) return paymentBlock;
        scritturaVerificata = true;
      }
      const claim = existing
        ? await supabaseAdmin.from("document_analysis_results").update(pendingFields)
          .eq("id", existing.id).eq("company_id", companyId).eq("status", existing.status).eq("updated_at", existing.updated_at)
          .select("id,updated_at").maybeSingle()
        : await supabaseAdmin.from("document_analysis_results").insert(pendingFields).select("id,updated_at").single();
      if (claim.error) {
        if (!existing && claim.error.code === "23505") continue;
        return errorResponse("L'analisi non può essere avviata adesso. Riprova tra poco.", 503, cors);
      }
      if (claim.data && typeof claim.data.updated_at === "string") owned = claim.data;
      else if (claim.data) return errorResponse("Versione dell'analisi non disponibile.", 503, cors);
    }
    if (!owned) return errorResponse("Analisi aggiornata da un'altra richiesta. Riprova tra poco.", 503, cors);
    const analysisId = owned.id;
    let version = owned.updated_at;
    // Azienda, stato e versione restano obbligatori. Il token distingue due
    // generazioni anche quando il clock restituisce lo stesso updated_at.
    const saveOwned = async (fields: AnyRecord, expectedStatus = "processing") => {
      const payload = { ...fields };
      if (Object.hasOwn(fields, "structured_fields")) payload.structured_fields = {
        ...(campiPubbliciAnalisi(fields.structured_fields) ?? {}), _analysis_claim: claimToken,
      };
      const { data, error } = await supabaseAdmin.from("document_analysis_results").update(payload)
        .eq("id", analysisId).eq("company_id", companyId).eq("status", expectedStatus).eq("updated_at", version)
        .eq("structured_fields->>_analysis_claim", claimToken)
        .select("id,updated_at").maybeSingle();
      if (error) throw errorResponse("Non è stato possibile confermare il salvataggio dell'analisi. Verifica prima di riprovare.", 503, cors);
      if (!data || typeof data.updated_at !== "string") throw rispostaRiconciliazione(analysisId, cors);
      version = data.updated_at;
    };
    const esitoIncerto = async () => {
      await saveOwned({ error_message: "analysis_outcome_uncertain", processing_time_ms: Date.now() - t0 });
      return rispostaRiconciliazione(analysisId, cors);
    };

    // ── 3) Classify via document-ai-router ──────────────────────────────
    let routerOut: {
      success?: boolean;
      doc_type?: string;
      confidence?: number;
      reasoning?: string;
      key_fields?: Record<string, unknown>;
      next_action?: { kind?: string; autoflow_function?: string };
      ai_meta?: { model_used?: string; cost_eur?: number };
      file?: { pages_count?: number | null };
    } = {};
    const fileExt = estensioneDocumento(resolvedFileName);
    const formatoComputoNativo = (ESTENSIONI_COMPUTO_NATIVO as readonly string[]).includes(fileExt)
      && resolvedMimeType !== "application/pdf" && !resolvedMimeType.startsWith("image/");

    if (formatoComputoNativo) {
      routerOut = {
        success: true,
        doc_type: "computo_metrico",
        confidence: 0.55,
        reasoning: "Formato nativo Excel/XPWE/DCF: lettura nel parser computi dedicato; verifica il contenuto prima di importarlo.",
        key_fields: {
          file_name: resolvedFileName,
          file_size_mb: Math.round((letto.size / (1024 * 1024)) * 10) / 10,
        },
        next_action: {
          kind: "autoflow",
          autoflow_function: "computo-ai-extract",
        },
        ai_meta: { model_used: "native-computo-format", cost_eur: 0 },
      };
    } else try {
      const { data: routerRes, error: routerErr } = await supabaseAdmin.functions.invoke(
        "document-ai-router",
        {
          body: {
            storage_bucket,
            storage_path,
            file_name: resolvedFileName,
            file_size: letto.size,
            mime_type: resolvedMimeType,
            hint,
            company_id: companyId,
          },
          headers: { Authorization: req.headers.get("Authorization") ?? "" },
        },
      );
      if (routerErr) {
        // Il motivo VERO sta nel corpo della risposta. Se è un errore nostro (credito, servizio
        // fermo, lettura non riuscita) arriva all'utente com'è: senza il prefisso «router:» e
        // con lo stato giusto, così la finestra di ricarica si apre solo quando serve.
        const { corpo, messaggio } = await leggiErroreFunzione(routerErr);
        const noto = erroreDaCorpo(corpo);
        if (noto) throw new ErroreRilanciato(noto);
        throw new Error(messaggio);
      }
      routerOut = (routerRes ?? {}) as typeof routerOut;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const noto = e instanceof ErroreRilanciato ? e.noto : erroreAiPerUtente(e);
      if (e instanceof Response) throw e;
      if (!noto || noto.status >= 500 || noto.body.code === "esito_incerto") return await esitoIncerto();
      await saveOwned({ status: "failed", error_message: msg, processing_time_ms: Date.now() - t0 });
      return jsonResponse(noto.body, noto.status, cors);
    }

    const docType = routerOut.doc_type ?? "documento_generico";
    const classificationConfidence = typeof routerOut.confidence === "number" ? routerOut.confidence : null;
    const keyFields = routerOut.key_fields ?? null;
    const segmentiDaRivedere = richiedeRevisioneSegmenti(keyFields);

    // Un controllo della versione prima del secondo passo a costo impedisce che
    // una correzione intervenuta durante la classificazione venga ignorata.
    await saveOwned({ doc_type: docType, classification_confidence: classificationConfidence,
      structured_fields: { ...(keyFields ?? {}), _document_files: documentFiles }, parser_used: "router_classified" });

    // ── 4) Optionally invoke vertical parser (next_action.autoflow_function) ──
    let parserUsed: string = segmentiDaRivedere ? "router_only" : (routerOut.next_action?.autoflow_function as string | undefined) ?? "router_only";
    let structuredFields: Record<string, unknown> | null = keyFields;
    const parserWarnings: ValidationWarning[] = segmentiDaRivedere ? [{ code: "document_segments_review_required", severity: "warn",
      message: "Il file contiene documenti distinti o confini incerti. Verifica le pagine prima di estrarre o associare dati." }] : [];
    let parserFallito = false;
    if (!segmentiDaRivedere && routerOut.next_action?.kind === "autoflow" && routerOut.next_action.autoflow_function) {
      try {
        const invocation = await buildParserInvocation(supabaseAdmin, {
          parserName: routerOut.next_action.autoflow_function,
          docType,
          companyId,
          userId,
          analysisId,
          storageBucket: storage_bucket,
          storagePath: storage_path,
          fileName: resolvedFileName,
          fileSize: letto.size,
          mimeType: resolvedMimeType,
          hint,
          tempoMs: 130_000 - (Date.now() - t0),
        });

        if (!invocation) {
          parserUsed = "router_only";
          parserWarnings.push({
            code: "parser_requires_dedicated_flow",
            message: `Il parser ${routerOut.next_action.autoflow_function} richiede un flusso dedicato o un bucket specifico.`,
            severity: "info",
          });
        } else {
          const { data: parserRes, error: parserErr } = await supabaseAdmin.functions.invoke(
            invocation.functionName,
            {
              body: invocation.body,
              headers: { Authorization: req.headers.get("Authorization") ?? "" },
            },
          );
          if (parserErr) {
            // Prima l'avviso diceva solo «Edge Function returned a non-2xx status code» e l'analisi
            // monca restava in cache: dopo la ricarica del credito, rimandare lo stesso documento
            // dava lo stesso risultato senza i dati.
            const { corpo, messaggio } = await leggiErroreFunzione(parserErr);
            console.warn("[ai-document-analyzer] parser fallito:", invocation.functionName, messaggio);
            const noto = erroreDaCorpo(corpo);
            if (noto && (noto.body.code === "insufficient_credits" || noto.body.code === "payment_method_required")) {
              await saveOwned({ status: "failed", error_message: noto.body.error, processing_time_ms: Date.now() - t0 });
              return jsonResponse(noto.body, noto.status, cors);
            }
            if (!noto || noto.status >= 500 || noto.body.code === "esito_incerto") return await esitoIncerto();
            parserFallito = true;
            parserWarnings.push({
              code: "parser_failed",
              message: noto ? noto.body.error : `Lettura dei dati non riuscita (${invocation.functionName}): ${messaggio}`,
              severity: "warn",
            });
          } else if (parserRes && typeof parserRes === "object") {
            structuredFields = normalizeParserResult(invocation.functionName, parserRes, invocation.metadata);
            parserUsed = invocation.functionName;
            // Monca si mostra, ma non si salva come riuscita: rimandare lo stesso file la ridarebbe uguale per sempre.
            const manca = parteNonLetta(parserRes as AnyRecord);
            if (manca) {
              parserFallito = true;
              parserWarnings.push({ code: "parser_partial", severity: "warn", message: manca });
            }
          }
        }
      } catch (e) {
        if (e instanceof Response) throw e;
        return await esitoIncerto();
      }
    }

    // ── 5) Validate ─────────────────────────────────────────────────────
    const validation = controllaDocumento(docType, structuredFields);
    const warnings = [...parserWarnings, ...validation.warnings];
    const score = Math.max(0, validation.score - parserWarnings.filter((w) => w.severity === "warn").length * 0.1);
    const hasErrors = warnings.some((w) => w.severity === "error");
    // Se il passo che legge i dati è fallito il risultato è parziale: si mostra «da rivedere» ma NON si salva
    // come riuscito, altrimenti la cache per impronta del file lo riproporrebbe per sempre.
    const stato = segmentiDaRivedere ? { mostrato: "review_required", salvato: "review_required" }
      : statoAnalisi({ haErrori: hasErrors, score, passoFallito: parserFallito });
    const finalStatus = stato.mostrato;
    const savedStatus = stato.salvato;

    // ── 6) Update document_analysis_results ─────────────────────────────
    // Costo della sola classificazione: parser e riletture hanno ledger propri.
    const costEur = typeof routerOut.ai_meta?.cost_eur === "number" && Number.isFinite(routerOut.ai_meta.cost_eur) && routerOut.ai_meta.cost_eur >= 0 ? routerOut.ai_meta.cost_eur : null;
    const pageCount = typeof routerOut.file?.pages_count === "number" && Number.isSafeInteger(routerOut.file.pages_count) && routerOut.file.pages_count > 0 ? routerOut.file.pages_count : null;
    const processingMs = Date.now() - t0;
    structuredFields = { ...(structuredFields ?? {}),
      ...(keyFields?._document_segments ? { _document_segments: keyFields._document_segments } : {}),
      _document_files: documentFiles,
      _analysis_review: { reasoning: routerOut.reasoning ?? null, key_fields: campiPubbliciAnalisi(keyFields), next_action: routerOut.next_action ?? null, score },
      _analysis_metrics: { page_count: pageCount, classifier_model: routerOut.ai_meta?.model_used ?? null, classifier_cost_eur: costEur, cost_scope: "classification_only" } };

    await saveOwned({
        doc_type: docType,
        classification_confidence: classificationConfidence,
        parser_used: parserUsed,
        structured_fields: structuredFields,
        validation_warnings: warnings,
        status: stato.salvato,
        error_message: parserFallito ? (parserWarnings.find((w) => w.code === "parser_failed" || w.code === "parser_partial" || w.code === "parser_exception")?.message ?? null) : null,
        pages_count: pageCount,
        processing_time_ms: processingMs,
        cost_eur: costEur,
      });

    // ── 7) Hand-off cross-reference (best-effort, non bloccante) ────────
    if (!segmentiDaRivedere && savedStatus !== "failed") try {
      const { data: linkerRes } = await supabaseAdmin.functions.invoke("document-ai-linker", {
        body: {
          doc_type: docType,
          extracted: structuredFields ?? {},
          company_id: companyId,
          file_info: {
            storage_bucket: originalBucket,
            storage_path: originalPath,
            file_name: originalName,
          },
        },
        headers: { Authorization: req.headers.get("Authorization") ?? "" },
      });
      if (linkerRes && typeof linkerRes === "object") {
        // L'archivio delle analisi lo legge tutto l'ufficio: gli importi degli ordini non ci vanno, chiunque abbia caricato il file.
        const proposte = (linkerRes as { suggestions?: PropostaOrdine[] }).suggestions ?? [];
        await saveOwned({ related_entities: proposte.map(propostaSenzaImporti) }, savedStatus);
      }
    } catch (e) {
      if (e instanceof Response) throw e;
      console.warn("[ai-document-analyzer] linker exception (graceful):", e instanceof Error ? e.message : e);
    }

    return jsonResponse({
      analysis_id: analysisId,
      cached: false,
      doc_type: docType,
      classification_confidence: classificationConfidence,
      reasoning: routerOut.reasoning ?? null,
      key_fields: campiPubbliciAnalisi(keyFields),
      next_action: routerOut.next_action ?? null,
      parser_used: parserUsed,
      structured_fields: campiPubbliciAnalisi(structuredFields),
      validation: { warnings, valid: !hasErrors && !segmentiDaRivedere, score },
      status: finalStatus,
      pages_count: pageCount,
      processing_time_ms: processingMs,
      cost_eur: costEur,
      file: originalFile,
    }, 200, cors);
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof ErroreFileDocumento) return errorResponse(err.message, err.status, getCorsHeaders(req));
    const noto = erroreAiPerUtente(err);
    if (noto) return jsonResponse(noto.body, noto.status, getCorsHeaders(req));
    return errorResponse(err instanceof Error ? err.message : String(err), 500, getCorsHeaders(req));
  }
});

// 11/11/2026: ripubblicata per _shared/erroriAi.ts — anche «Abbonamento sospeso o scaduto» risponde 402 payment_method_required col testo vero.
