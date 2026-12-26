/**
 * SmartDocumentImportModal — Importa qualsiasi documento, l'AI capisce cos'è
 * e lo smista al modulo giusto.
 *
 * Pipeline:
 *   1. Upload (drag/drop, qualsiasi formato compatibile)
 *   2. Storage upload bucket "documenti-smart" o fallback "computi"
 *   3. Invoke ai-document-analyzer → classifica, salva audit e lancia parser verticale
 *   4. Mostra risultato + CTA (review computo / dati estratti / redirect / manuale)
 */
import { useState, useCallback, useLayoutEffect, useRef, useId } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  FileCode,
  Image as ImageIcon,
  XCircle,
  Sparkles,
  ArrowRight,
  Brain,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  Zap,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { AIProcessingStage } from "@/components/computo/AIProcessingStage";
import {
  SMART_ACCEPTED_EXT,
  SMART_DOC_TYPE_EMOJI,
  SMART_DOC_TYPE_LABEL,
  SMART_DOC_TYPE_OPTIONS,
  SMART_IMPORT_MAX_SIZE,
  getSmartImportMaxSize,
  buildSmartImportRedirectPath,
  buildSmartImportActionPlan,
  getSmartImportFileKind,
  getSmartImportRiskLevel,
  requiresDocTypeConfirmation,
  isReviewInternalKey,
  type SmartValidationWarning,
} from "@/lib/documenti/smartDocumentImport";
import type { JSX } from "react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { preparaDocumento, mimeDocumento } from "@/lib/ddt/preparaDocumento";
import { QualitaDocumento } from "./QualitaDocumento";
import { useConfermaQualitaFoto } from "./useConfermaQualitaFoto";
import { PdfSeparatiDocumento } from "./PdfSeparatiDocumento";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import { attendiAnalisiDocumento, ErroreAttesaAnalisi } from "@/lib/documenti/attendiAnalisiDocumento";
import { leggiSegmentazioneDocumento, richiedeRevisioneSegmenti } from "../../../shared/documenti/segmentazione";
import { collegaDocumento, scollegaDocumento } from "@/lib/documenti/collegaDocumento";

// Sostituiamo i tip di AIProcessingStage iniettando un wrapper minimale.
// (Per non duplicare tutto il file riusiamo lo stesso componente — i tip
//  generici "Sto leggendo…" funzionano anche qui.)

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComputoReady?: (computoUploadId: string) => void;
  /** Bucket dove caricare. Default "documenti-smart"; fallback "computi". */
  storageBucket?: string;
  /** File pre-selezionato (es. da drag&drop esterno). Verrà caricato automaticamente sullo step 1. */
  initialFile?: File | null;
  onAnalysisReady?: (file: File) => void;
}

const ACCEPTED_EXT = [...SMART_ACCEPTED_EXT];
const MAX_SIZE = SMART_IMPORT_MAX_SIZE;
const DOC_TYPE_LABEL = SMART_DOC_TYPE_LABEL;
const DOC_TYPE_EMOJI = SMART_DOC_TYPE_EMOJI;

function safeStorageName(name: string): string {
  const ext = name.includes(".") ? `.${name.split(".").pop()}` : "";
  const base = name.replace(/\.[^.]+$/, "");
  const cleaned = base
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${cleaned || "documento"}${ext.toLowerCase()}`;
}

interface ClassifyResponse {
  success: boolean;
  analysis_id?: string;
  doc_type: string;
  confidence: number;
  reasoning: string | null;
  key_fields: Record<string, unknown>;
  next_action: {
    kind: "autoflow" | "redirect" | "manual";
    autoflow_function?: string;
    redirect_url?: string;
    hint?: string;
  };
  ai_meta: {
    model_used: string | null;
  };
  file?: {
    storage_bucket: string;
    storage_path: string;
    name: string;
    size: number | null;
    mime_type: string | null;
  };
  cached?: boolean;
  parser_used?: string | null;
  structured_fields?: Record<string, unknown> | null;
  validation?: {
    warnings: SmartValidationWarning[];
    valid: boolean;
    score?: number;
  };
  status?: "success" | "review_required" | "failed" | string;
  processing_time_ms?: number;
  cost_eur?: number | null;
}

interface AnalyzerResponse {
  analysis_id?: string;
  cached?: boolean;
  doc_type?: string;
  classification_confidence?: number | null;
  reasoning?: string | null;
  key_fields?: Record<string, unknown> | null;
  next_action?: ClassifyResponse["next_action"] | null;
  parser_used?: string | null;
  structured_fields?: Record<string, unknown> | null;
  validation?: {
    warnings?: SmartValidationWarning[];
    valid?: boolean;
    score?: number;
  };
  status?: string;
  processing_time_ms?: number;
  cost_eur?: number | null;
  file?: ClassifyResponse["file"];
}

interface DeepExtractResponse {
  success: boolean;
  // ddt-ai-extract returns { ddt: {...} }
  ddt?: Record<string, unknown>;
  // generic-doc-ai-extract returns { extracted: {...}, summary, confidence }
  extracted?: Record<string, unknown>;
  summary?: string;
  confidence?: number;
  warnings?: string[];
}

interface LinkerSuggestion {
  entity_table: string;
  entity_id: string;
  label: string;
  summary: Record<string, unknown>;
  scores: { layer1_supplier: number; layer2_heuristic: number; layer3_ai: number; combined: number };
  reasoning: string;
  rank: number;
}

interface LinkerResponse {
  success: boolean;
  doc_type: string;
  supplier_match?: { id: string; name: string; match_kind: string; score: number };
  suggestions: LinkerSuggestion[];
  best_reasoning?: string;
  policy: { auto_execute_threshold: number; always_confirm: boolean; show_alternatives: boolean };
  auto_executable: boolean;
  message?: string;
  ai_meta?: { model_used: string; cost_billed_eur: number; elapsed_ms: number };
}

function getFileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return <FileText className="h-8 w-8 text-red-500" />;
  if (["xlsx", "xls"].includes(ext || "")) return <FileSpreadsheet className="h-8 w-8 text-green-600" />;
  if (["jpg", "jpeg", "png", "heic", "heif", "bmp", "webp"].includes(ext || ""))
    return <ImageIcon className="h-8 w-8 text-purple-500" />;
  return <FileCode className="h-8 w-8 text-slate-400" />;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SmartFilePreview({
  file,
  resultFile,
}: {
  file: File | null;
  resultFile?: ClassifyResponse["file"];
}) {
  const t = useT();
  const name = file?.name ?? resultFile?.name ?? "Documento";
  const mime = file?.type || resultFile?.mime_type || "";
  const size = file?.size ?? resultFile?.size ?? null;
  const kind = getSmartImportFileKind(name, mime);
  const imageRef = useRef<HTMLImageElement>(null), pdfRef = useRef<HTMLIFrameElement>(null);
  // L'URL appartiene al nodo del browser: aggiornalo e liberalo nello stesso
  // ciclo, senza uno stato derivato che potrebbe mostrare la foto precedente.
  useLayoutEffect(() => {
    const element = kind === "image" ? imageRef.current : kind === "pdf" ? pdfRef.current : null;
    if (!file || !element) return;
    let attivo = true, url: string | null = null;
    const mostra = (lettura: File) => {
      if (!attivo) return;
      url = URL.createObjectURL(lettura); element.setAttribute("src", url);
    };
    const mime = mimeDocumento(file);
    if (/image\/hei[cf]/.test(mime) || mime === "image/bmp") {
      void copiaLeggibileDocumento(file).then(mostra, () => {
        if (attivo) element.setAttribute("aria-label", t("Anteprima visuale non disponibile per questo formato."));
      });
    } else mostra(file);
    return () => { attivo = false; element.removeAttribute("src"); element.removeAttribute("aria-label"); if (url) URL.revokeObjectURL(url); };
  }, [file, kind, t]);

  return (
    <div className="overflow-hidden rounded-lg border bg-slate-50">
      <div className="flex items-center gap-3 border-b bg-white p-3">
        {getFileIcon(name)}
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900" title={name}>{name}</p>
          <p className="text-xs text-muted-foreground">
            {kind === "computo_data" ? t("File computo") : kind}
            {size ? ` · ${formatBytes(size)}` : ""}
          </p>
        </div>
      </div>

      {kind === "image" && file ? (
        <div className="flex h-[360px] items-center justify-center bg-slate-100">
          <img ref={imageRef} loading="lazy" alt={name} className="max-h-full max-w-full object-contain" />
        </div>
      ) : kind === "pdf" && file ? (
        <iframe ref={pdfRef} title={name} className="h-[360px] w-full bg-white" />
      ) : (
        <div className="flex h-[220px] flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
          {getFileIcon(name)}
          <p>{t("Anteprima visuale non disponibile per questo formato.")}</p>
          <p className="text-xs">{t("Il file resta comunque collegato al job AI e al modulo di destinazione.")}</p>
        </div>
      )}
    </div>
  );
}

export function SmartDocumentImportModal(props: Props) {
  const [origine, setOrigine] = useState({file: props.initialFile, revisione: 0});
  // Un nuovo allegato esterno avvia una nuova sessione, anche se ha lo stesso
  // nome. React riavvia questo render prima di renderizzare i figli.
  if (origine.file !== props.initialFile) setOrigine({file: props.initialFile, revisione: origine.revisione + 1});
  return props.open ? <SmartDocumentImportSession key={origine.revisione} {...props} /> : null;
}

function SmartDocumentImportSession({
  open,
  onOpenChange,
  onComputoReady,
  storageBucket = "documenti-smart",
  initialFile,
  onAnalysisReady,
}: Props) {
  const t = useT();
  const descrizioneId = useId();
  const confermaQualita = useConfermaQualitaFoto();
  const [verificandoFoto, setVerificandoFoto] = useState(false);
  const preflightAttivo = useRef(false);
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const companyId = effectiveCompany?.id;

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [file, setFile] = useState<File | null>(initialFile ?? null);
  const [dragOver, setDragOver] = useState(false);
  const [classifyStatus, setClassifyStatus] =
    useState<"uploading" | "extracting_text" | "analyzing_ai" | "validating" | "review" | "failed" | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Falso quando l'ultima lettura è rimasta senza esito: si ripete solo se lo chiede la persona, col pulsante dedicato. */
  const [riprovaConsentita, setRiprovaConsentita] = useState(true);
  const [result, setResult] = useState<ClassifyResponse | null>(null);
  const [selectedDocType, setSelectedDocType] = useState<string>("altro");
  const [deepResult, setDeepResult] = useState<DeepExtractResponse | null>(null);
  const [linkerResult, setLinkerResult] = useState<LinkerResponse | null>(null);
  const [linking, setLinking] = useState(false);
  /** Il collegamento fatto in automatico, finché non lo si annulla. */
  const [lastAttachId, setLastAttachId] = useState<string | null>(null);
  const [salvandoCollegamento, setSalvandoCollegamento] = useState(false);
  const collegamentoInCorso = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const operazione = useRef(0);
  const caricamento = useRef<{ file: File; companyId: string; bucketRichiesto: string; bucket: string; path: string; lettura: File; percorsoLettura: string; copiaCaricata: boolean } | null>(null);
  useLayoutEffect(() => () => { operazione.current++; }, []);

  const reset = () => {
    operazione.current++;
    setStep(1);
    setFile(null);
    setClassifyStatus(null);
    setProgress("");
    setError(null);
    setRiprovaConsentita(true);
    setResult(null);
    setSelectedDocType("altro");
    setDeepResult(null);
    setLinkerResult(null);
    setLinking(false);
    setLastAttachId(null);
    setVerificandoFoto(false);
  };

  const handleClose = () => {
    reset();
    onOpenChange(false);
  };

  const handleFileSelect = useCallback((f: File) => {
    if (preflightAttivo.current) return;
    const ext = "." + f.name.split(".").pop()?.toLowerCase();
    if (!ACCEPTED_EXT.some(accepted => accepted === ext)) {
      toast.error(t("Formato non supportato. Usa PDF, immagine, Excel, XPWE o DCF."));
      return;
    }
    const limite = getSmartImportMaxSize(f.name);
    if (!f.size) { toast.error(t("Il documento è vuoto.")); return; }
    if (f.size > limite) {
      toast.error(t("File troppo grande (max {MAX_SIZE}).", { MAX_SIZE: formatBytes(limite) }), {
        description: limite < MAX_SIZE ? t("PDF e foto: massimo 18 MB. Dividi il documento; per un computo PDF più grande usa l'importazione computi dedicata.") : undefined,
      });
      return;
    }
    setFile(f);
  }, [t]);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files[0];
      if (f) handleFileSelect(f);
    },
    [handleFileSelect]
  );

  const handleStartClassify = async (ripetiEsitoIncerto = false) => {
    if (!file || !companyId || !user || preflightAttivo.current) return;
    const estensione = "." + file.name.split(".").pop()?.toLowerCase();
    if (!ACCEPTED_EXT.includes(estensione)) { toast.error(t("Formato non supportato. Usa PDF, immagine, Excel, XPWE o DCF.")); return; }
    const limite = getSmartImportMaxSize(file.name);
    if (!file.size || file.size > limite) { toast.error(t("File troppo grande o vuoto (max {MAX_SIZE}).", { MAX_SIZE: formatBytes(limite) })); return; }
    const tentativo = ++operazione.current;
    const attuale = () => tentativo === operazione.current;
    preflightAttivo.current = true;
    setVerificandoFoto(true);
    let procedi: boolean;
    try {
      procedi = await confermaQualita([file], attuale);
    } finally {
      preflightAttivo.current = false;
      if (attuale()) setVerificandoFoto(false);
    }
    if (!procedi || !attuale()) return;
    setStep(2);
    setError(null);
    setRiprovaConsentita(true);
    setClassifyStatus("uploading");
    setProgress(t("Carico il file…"));

    try {
      // Conserva l'originale. I formati fotografici non accettati dall'AI hanno
      // una copia di lettura distinta; allegati e download restano sull'originale.
      const tipoFile = getSmartImportFileKind(file.name, file.type);
      const precedente = caricamento.current;
      const riusa = precedente?.file === file && precedente.companyId === companyId && precedente.bucketRichiesto === storageBucket ? precedente : null;
      const lettura = riusa?.lettura ?? (["pdf", "image"].includes(tipoFile) ? (await preparaDocumento(file)).lettura : file);
      if (!attuale()) return;
      // 1. Upload to storage. Try preferred bucket first, fallback su "computi"
      const path = riusa?.path ?? `${companyId}/smart-${Date.now()}-${safeStorageName(file.name)}`;

      let usedBucket = riusa?.bucket ?? storageBucket;
      if (!riusa) {
        let upErr = (await supabase.storage.from(storageBucket).upload(path, file)).error;
        if (!attuale()) return;
        if (upErr && upErr.message?.includes("Bucket not found")) {
          usedBucket = "computi";
          upErr = (await supabase.storage.from("computi").upload(path, file)).error;
          if (!attuale()) return;
        }
        if (upErr) throw new Error(`Upload: ${upErr.message}`);
      }
      const percorsoLettura = riusa?.percorsoLettura ?? (lettura === file ? path : `${path}-lettura-${safeStorageName(lettura.name)}`);
      const ricevuta = riusa ?? { file, companyId, bucketRichiesto: storageBucket, bucket: usedBucket, path, lettura, percorsoLettura, copiaCaricata: percorsoLettura === path };
      caricamento.current = ricevuta;
      if (!ricevuta.copiaCaricata) {
        const { error: erroreCopia } = await supabase.storage.from(usedBucket).upload(percorsoLettura, lettura);
        if (!attuale()) return;
        if (erroreCopia) throw new Error(t("Originale conservato. La copia per la lettura non si è caricata: riprova."));
        ricevuta.copiaCaricata = true;
      }

      setClassifyStatus("extracting_text");
      setProgress(t("Preparo il documento per l'AI…"));

      // 2. Invoke analyzer: classifica, salva audit e prova il parser verticale.
      setClassifyStatus("analyzing_ai");
      setProgress(t("L'AI classifica il documento ed estrae i dati utili…"));
      const { data, error: fnErr } = await attendiAnalisiDocumento({
        attiva: attuale,
        leggiStato: async (id) => {
          const esito = await supabase.from("document_analysis_results").select("status,error_message")
            .eq("id", id).eq("company_id", companyId).maybeSingle();
          return { status: esito.data?.status ?? null, error: esito.error, errorMessage: esito.data?.error_message ?? null };
        },
        invoca: (cachedOnlyAnalysisId) => supabase.functions.invoke<AnalyzerResponse>(
        "ai-document-analyzer",
        {
          body: {
            // Solo sulla prima chiamata: chi poi aspetta lo stato non deve far ripartire niente.
            ...(ripetiEsitoIncerto && !cachedOnlyAnalysisId ? { ripeti_esito_incerto: true } : {}),
            ...(cachedOnlyAnalysisId ? { cached_only_analysis_id: cachedOnlyAnalysisId } : {}),
            storage_bucket: usedBucket,
            storage_path: percorsoLettura,
            file_name: lettura.name,
            file_size: lettura.size,
            mime_type: lettura.type || mimeDocumento(lettura) || "application/octet-stream",
            original_storage_bucket: usedBucket,
            original_storage_path: path,
            original_file_name: file.name,
            original_file_size: file.size,
            original_mime_type: mimeDocumento(file) || file.type,
            company_id: companyId,
          },
        }
        ),
      });
      if (!attuale()) return;

      if (fnErr || !data?.doc_type) {
        // supabase-js maschera il body dell'errore con "Edge Function returned
        // a non-2xx status code": qui si ripesca il messaggio vero (es. crediti
        // AI esauriti, saldo OpenRouter, documento illeggibile…).
        let realMsg = fnErr?.message || t("Analisi documento fallita");
        const ctx = (fnErr as unknown as { context?: Response } | null)?.context;
        if (ctx && typeof ctx.text === "function") {
          try {
            const body = await ctx.clone().text();
            const parsed = JSON.parse(body) as { error?: string; message?: string; error_message?: string; code?: string };
            realMsg = parsed.error ?? parsed.message ?? realMsg;
            if (realMsg === "analysis_outcome_uncertain" || parsed.error_message === "analysis_outcome_uncertain" || parsed.code === "analysis_reconciliation_required") {
              setRiprovaConsentita(false);
              realMsg = t("L'invio è già stato avviato e l'esito è da verificare prima di riprovare. L'originale è conservato.");
            }
          } catch { /* body non-JSON */ }
        }
        if (realMsg === "analysis_outcome_uncertain") {
          setRiprovaConsentita(false);
          realMsg = t("L'invio è già stato avviato e l'esito è da verificare prima di riprovare. L'originale è conservato.");
        }
        throw new Error(realMsg);
      }

      const metriche = data.structured_fields?._analysis_metrics;
      const modelloClassificatore = metriche && typeof metriche === "object" && !Array.isArray(metriche)
        ? (metriche as Record<string, unknown>).classifier_model : null;
      const normalized: ClassifyResponse = {
        success: true,
        analysis_id: data.analysis_id,
        cached: data.cached,
        doc_type: data.doc_type,
        confidence: data.classification_confidence ?? 0,
        reasoning: data.reasoning ?? "",
        key_fields: data.key_fields ?? {},
        next_action: data.next_action ?? {
          kind: "manual",
          hint: t("Documento analizzato. Verifica manualmente il tipo prima di proseguire."),
        },
        ai_meta: {
          model_used: typeof modelloClassificatore === "string" && modelloClassificatore.trim() ? modelloClassificatore.trim() : null,
        },
        file: data.file ? { ...data.file, storage_bucket: usedBucket, storage_path: path, name: file.name, size: file.size, mime_type: mimeDocumento(file) || file.type } : data.file,
        parser_used: data.parser_used,
        structured_fields: data.structured_fields ?? null,
        validation: {
          warnings: data.validation?.warnings ?? [],
          valid: data.validation?.valid ?? true,
          score: data.validation?.score,
        },
        status: data.status,
        processing_time_ms: data.processing_time_ms,
        cost_eur: data.cost_eur,
      };

      setClassifyStatus("validating");
      setProgress(t("Riconosciuto: {tipo}", { tipo: DOC_TYPE_LABEL[normalized.doc_type] ? t(DOC_TYPE_LABEL[normalized.doc_type]) : normalized.doc_type }));
      // Lascia un attimo per mostrare il "validating" pulse
      await new Promise((r) => setTimeout(r, 400));
      if (!attuale()) return;
      setClassifyStatus("review");
      setResult(normalized);
      if (normalized.analysis_id && normalized.status !== "failed") onAnalysisReady?.(file);
      setSelectedDocType(normalized.doc_type);
      setStep(3);
    } catch (e) {
      if (!attuale()) return;
      setClassifyStatus("failed");
      if (e instanceof ErroreAttesaAnalisi) {
        if (e.motivo === "riconciliazione_richiesta") setRiprovaConsentita(false);
        const messaggi = {
          scaduta: t("L'analisi è ancora in corso. Riapri il documento tra poco, senza caricarlo di nuovo."),
          annullata: t("Analisi annullata."),
          stato_non_disponibile: t("Non riesco a verificare lo stato dell'analisi. Riprova senza caricare di nuovo il file."),
          analisi_fallita: t("La lettura del documento non è riuscita. Riprova dall'originale conservato."),
          risposta_non_valida: t("La lettura non è ancora pronta per la revisione. Riprova senza caricare di nuovo il file."),
          riconciliazione_richiesta: t("L'invio è già stato avviato e l'esito è da verificare prima di riprovare. L'originale è conservato."),
        };
        setError(messaggi[e.motivo]);
      } else setError(messaggioErrore(e));
    }
  };

  const handleAction = async () => {
    if (!result) return;
    if (richiedeRevisioneSegmenti(result.structured_fields) || richiedeRevisioneSegmenti(result.key_fields)) return;

    const isAiType = selectedDocType === result.doc_type;
    const plan = buildSmartImportActionPlan({
      docType: selectedDocType,
      nextAction: isAiType ? result.next_action : null,
      parserUsed: isAiType ? result.parser_used : null,
      structuredFields: isAiType ? result.structured_fields : null,
    });

    if (plan.kind === "computo_review") {
      toast.success(t("Computo estratto: apro la revisione delle voci."));
      handleClose();
      if (onComputoReady) {
        onComputoReady(plan.computoUploadId);
      } else {
        navigate(`/azienda/marketing/preventivi?action=import-computo&computo_id=${encodeURIComponent(plan.computoUploadId)}`);
      }
      return;
    }

    if (plan.kind === "review_extracted") {
      const extracted = result.structured_fields ?? result.key_fields ?? {};
      setDeepResult({
        success: true,
        extracted,
        summary: result.analysis_id ? t("Documento analizzato e salvato (#{id}).", { id: result.analysis_id.slice(0, 8) }) : t("Documento analizzato e salvato."),
        confidence: result.validation?.score ?? result.confidence,
        warnings: result.validation?.warnings?.map((warning) => warning.message ?? t("Verifica consigliata")),
      });
      setStep(4);
      if (selectedDocType === "ddt" && result.file) {
        await runLinker(selectedDocType, extracted, result.file);
      }
      return;
    }

    if (plan.kind === "redirect") {
      const redirectPath = buildSmartImportRedirectPath(plan.url, {
        analysisId: result.analysis_id,
        docType: selectedDocType,
      });
      handleClose();
      navigate(redirectPath);
      toast.info(t("Documento salvato: continuo nel modulo corretto."));
      return;
    }

    toast.info(plan.hint ?? t("Verifica manualmente il documento."));
    handleClose();
  };

  // ── Linker: cerca match nel DB e propone / auto-esegue ─────────────────
  const runLinker = async (
    docType: string,
    extracted: Record<string, unknown>,
    fileInfo?: ClassifyResponse["file"],
  ) => {
    if (!companyId) return;
    // Chi chiude la finestra mentre si cercano gli ordini non deve ritrovarsi un documento collegato da solo.
    const tentativo = operazione.current;
    const attuale = () => tentativo === operazione.current;
    setLinking(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke<LinkerResponse>(
        "document-ai-linker",
        {
          body: {
            doc_type: docType,
            extracted,
            company_id: companyId,
            file_info: fileInfo
              ? {
                  storage_bucket: fileInfo.storage_bucket,
                  storage_path: fileInfo.storage_path,
                  file_name: fileInfo.name,
                }
              : undefined,
          },
        }
      );
      if (!attuale()) return;
      if (fnErr || !data?.success) {
        toast.error(t("Linker fallito: {messaggio}", { messaggio: fnErr?.message ?? "?" }));
        return;
      }
      setLinkerResult(data);

      // Auto-execute se policy lo permette E top suggestion supera soglia
      if (data.auto_executable && data.suggestions[0]) {
        const top = data.suggestions[0];
        const id = await attachToEntity(top, true, data.doc_type, fileInfo);
        if (id) {
          setLastAttachId(id);
          toast.success(
            t("🔗 Allegato automaticamente a {label} (confidence {valore}%)", { label: String(top.label ?? ""), valore: (top.scores.combined * 100).toFixed(0) }),
            // Con la finestra aperta il resto della pagina non riceve clic: senza la classe «Annulla» si vede ma non si preme.
            { id: `collegamento-${id}`, className: "pointer-events-auto", duration: 6000, action: { label: t("Annulla"), onClick: () => void undoAttach(id) } }
          );
        }
        if (!attuale()) return;
      }
      // Con delle proposte si sceglie; senza, lo dice il passo 5.
      setStep(5);
    } catch (e) {
      toast.error(t("Linker errore: {messaggio}", { messaggio: messaggioErrore(e) }));
    } finally {
      setLinking(false);
    }
  };

  /** L'id del collegamento salvato, o `null` se non si è salvato: solo con l'id si può dire «Allegato». */
  const attachToEntity = async (
    suggestion: LinkerSuggestion,
    aiSuggested: boolean,
    docType: string,
    fileInfo: ClassifyResponse["file"],
  ): Promise<string | null> => {
    // Il secondo clic di un doppio clic può arrivare prima che il pulsante sia spento.
    if (!companyId || !user || !fileInfo || collegamentoInCorso.current) return null;
    // «Caricare documento» (trasversale.6.3) negato: il database lo ferma comunque.
    if (azioneNegata(permessi, "trasversale.6.3")) {
      toast.error(t("Collegare documenti non ti è consentito."));
      return null;
    }
    collegamentoInCorso.current = true;
    setSalvandoCollegamento(true);
    try {
      return await collegaDocumento({
        company_id: companyId,
        entity_table: suggestion.entity_table,
        entity_id: suggestion.entity_id,
        storage_bucket: fileInfo.storage_bucket,
        storage_path: fileInfo.storage_path,
        file_name: fileInfo.name,
        file_size: fileInfo.size,
        mime_type: fileInfo.mime_type,
        doc_type: docType,
        attached_by: user.id,
        ai_suggested: aiSuggested,
        user_confirmed: !aiSuggested,
        link_confidence: suggestion.scores.combined,
      });
    } catch (e) {
      toast.error(t("Allegato fallito: {message}", { message: messaggioErrore(e) }));
      return null;
    } finally {
      collegamentoInCorso.current = false;
      setSalvandoCollegamento(false);
    }
  };

  /** L'id arriva da chi chiama: l'avviso resta a video anche a finestra chiusa, quando lo stato non c'è più. */
  const undoAttach = async (id: string) => {
    setSalvandoCollegamento(true);
    try {
      if (!(await scollegaDocumento(id, user?.id ?? null))) {
        toast.error(t("Annullamento non riuscito"));
        return;
      }
      toast.dismiss(`collegamento-${id}`);
      toast.info(t("Allegato annullato"));
      setLastAttachId((attuale) => (attuale === id ? null : attuale));
    } catch (e) {
      toast.error(t("Annullamento non riuscito"), { description: messaggioErrore(e) });
    } finally {
      setSalvandoCollegamento(false);
    }
  };

  const handleConfirmManual = async (suggestion: LinkerSuggestion) => {
    if (!linkerResult) return;
    const tentativo = operazione.current;
    const id = await attachToEntity(suggestion, false, linkerResult.doc_type, result?.file);
    if (!id) return;
    toast.success(t("Allegato a {label}", { label: String(suggestion.label ?? "") }));
    // Se nel frattempo la finestra è stata chiusa e riaperta, quella aperta adesso non è la sua.
    if (tentativo === operazione.current) handleClose();
  };

  const creaFornitoreAlVolo = async (
    ddt: Record<string, unknown>,
    { ragSoc, piva, indirizzo, comune, provincia, paese }: Record<"ragSoc" | "piva" | "indirizzo" | "comune" | "provincia" | "paese", string>,
  ) => {
    if (!linkerResult) return;
    if (!companyId) return;
    try {
      const isForeign = paese && !/italia|italy/i.test(paese);
      const { error: insErr } = await supabase
        .from("suppliers" as never)
        .insert({
          company_id: companyId,
          name: ragSoc,
          vat_number: piva || null,
          address: indirizzo || null,
          city: comune || null,
          province: provincia || null,
          country: paese || "Italia",
          is_foreign: !!isForeign,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        .select("id, name")
        .single();
      if (insErr) {
        toast.error(t("Creazione fornitore: {message}", { message: String(insErr.message ?? "") }));
        return;
      }
      toast.success(t("Fornitore \"{ragSoc}\" creato. Ricerco i collegamenti…", { ragSoc: String(ragSoc ?? "") }));
      // Re-run linker per cercare di nuovo (ora con il fornitore esistente, troverà OdA se ce ne sono)
      await runLinker(linkerResult.doc_type, ddt, result?.file);
    } catch (e) {
      toast.error(`Errore: ${messaggioErrore(e)}`);
    }
  };

  // Helper: render JSON nidificato come tree leggibile
  const renderValue = (val: unknown, depth = 0): JSX.Element => {
    if (val === null || val === undefined) {
      return <span className="text-muted-foreground italic">—</span>;
    }
    if (typeof val === "boolean") {
      return <span className={val ? "text-green-600" : "text-red-600"}>{val ? t("sì") : t("no")}</span>;
    }
    if (typeof val === "number") {
      return <span className="tabular-nums">{val.toLocaleString(intlCampo())}</span>;
    }
    if (typeof val === "string") {
      return <span title={val}>{val.length > 100 ? val.slice(0, 100) + "…" : val}</span>;
    }
    if (Array.isArray(val)) {
      if (val.length === 0) return <span className="text-muted-foreground italic">{t("vuoto")}</span>;
      if (typeof val[0] !== "object") {
        return (
          <span>
            {val.slice(0, 6).map((x, i) => (
              <span key={i} className="inline-block bg-slate-100 px-1.5 py-0.5 rounded text-xs mr-1 mb-1">
                {String(x)}
              </span>
            ))}
            {val.length > 6 && <span className="text-xs text-slate-500">+{val.length - 6}</span>}
          </span>
        );
      }
      return (
        <ul className="list-disc list-inside space-y-1">
          {val.slice(0, 8).map((item, i) => (
            <li key={i} className="text-xs">
              {item !== null && typeof item === "object"
                ? Object.entries(item as Record<string, unknown>).filter(([k]) => !isReviewInternalKey(k)).slice(0, 4).map(([k, v]) => (
                    <span key={k} className="mr-2">
                      <span className="text-slate-500">{k}:</span> {String(v ?? "—")}
                    </span>
                  ))
                : item == null ? "—" : String(item)}
            </li>
          ))}
          {val.length > 8 && <li className="text-xs text-slate-500">{t("…+{n} altre", { n: val.length - 8 })}</li>}
        </ul>
      );
    }
    if (typeof val === "object") {
      const entries = Object.entries(val as Record<string, unknown>).filter(([k]) => !isReviewInternalKey(k));
      if (entries.length === 0) return <span className="text-muted-foreground italic">—</span>;
      if (depth >= 2) return <span className="text-muted-foreground italic">…</span>;
      return (
        <dl className={`grid grid-cols-[max-content_1fr] gap-x-2 gap-y-0.5 ${depth > 0 ? "pl-3 border-l border-slate-200" : ""}`}>
          {entries.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-xs text-slate-500 capitalize">{k.replace(/_/g, " ")}</dt>
              <dd className="text-xs text-slate-800">{renderValue(v, depth + 1)}</dd>
            </div>
          ))}
        </dl>
      );
    }
    return <span>{String(val)}</span>;
  };

  const selectedMatchesAi = result ? selectedDocType === result.doc_type : true;
  const segmentazione = result ? leggiSegmentazioneDocumento(result.structured_fields) ?? leggiSegmentazioneDocumento(result.key_fields) : null;
  const segmentiDaVerificare = result ? richiedeRevisioneSegmenti(result.structured_fields) || richiedeRevisioneSegmenti(result.key_fields) : false;
  const actionPlan = result
    ? buildSmartImportActionPlan({
        docType: selectedDocType,
        nextAction: selectedMatchesAi ? result.next_action : null,
        parserUsed: selectedMatchesAi ? result.parser_used : null,
        structuredFields: selectedMatchesAi ? result.structured_fields : null,
      })
    : null;
  const riskLevel = result ? getSmartImportRiskLevel(result.confidence, result.validation?.warnings) : "ok";
  const selectedDocLabel = DOC_TYPE_LABEL[selectedDocType] ? t(DOC_TYPE_LABEL[selectedDocType]) : selectedDocType;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        aria-describedby={step === 1 ? descrizioneId : undefined}
        className={step === 3 || step === 4
          ? "sm:max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
          : "sm:max-w-xl"}
        onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.closest("[data-sonner-toaster]")) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-orange-500" />
            {step === 1 && t("Importa documento intelligente")}
            {step === 2 && t("Analisi documento in corso…")}
            {step === 3 && t("Documento riconosciuto")}
            {step === 4 && result && (
              <>
                <span>{DOC_TYPE_EMOJI[result.doc_type] ?? "📄"}</span>
                {t("Dati estratti: {tipo}", { tipo: DOC_TYPE_LABEL[result.doc_type] ? t(DOC_TYPE_LABEL[result.doc_type]) : result.doc_type })}
              </>
            )}
            {step === 5 && (
              <>
                <Link2 className="h-5 w-5 text-orange-500" />
                {t("Collegamenti suggeriti dall'AI")}
              </>
            )}
          </DialogTitle>
          {/* Mobile: niente spiegazione, basta il riquadro per scegliere il file. */}
          {step === 1 && (
            <p id={descrizioneId} className="text-sm text-muted-foreground max-sm:hidden">
              {t("Carica un PDF, una foto, un Excel o un file computo. L'AI lo classifica, prova a estrarre i dati e lo porta al modulo corretto senza farti ricaricare il documento.")}
            </p>
          )}
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <div
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer max-sm:p-5 ${
                dragOver ? "border-orange-400 bg-orange-50" : "border-slate-200 hover:border-slate-300"
              }`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                disabled={verificandoFoto}
                className="hidden"
                accept={ACCEPTED_EXT.join(",")}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileSelect(f);
                }}
              />
              {file ? (
                <div className="flex items-center gap-3 justify-center">
                  {getFileIcon(file.name)}
                  <div className="text-left">
                    <p className="font-medium text-sm">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={verificandoFoto}
                    aria-label={t("Rimuovi documento")}
                    onClick={(e) => { e.stopPropagation(); setFile(null); }}
                  >
                    <XCircle className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <Upload className="h-10 w-10 mx-auto text-slate-300 mb-3 max-sm:mb-2 max-sm:h-8 max-sm:w-8" />
                  {/* Sul telefono non si trascina: si tocca il riquadro. */}
                  <p className="text-sm font-medium max-sm:hidden">{t("Trascina qui un documento")}</p>
                  <p className="text-sm font-medium sm:hidden">{t("Tocca per scegliere il file")}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t("PDF e foto fino a 18 MB · Excel, XPWE e DCF fino a 50 MB")}</p>
                </>
              )}
            </div>

            {file && <QualitaDocumento files={[file]} primaInvio />}

            <div className="flex justify-end">
              <Button onClick={() => void handleStartClassify()} disabled={!file || verificandoFoto} className="max-sm:w-full">
                <Sparkles className="h-4 w-4 mr-1" /> {verificandoFoto ? t("Controllo le foto…") : t("Analizza e prepara importazione")}
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <AIProcessingStage
            status={classifyStatus}
            progress={progress}
            error={error}
            onRetry={() => { reset(); }}
            onRetryRead={riprovaConsentita ? () => void handleStartClassify() : undefined}
            onCancel={handleClose}
          />
        )}
        {step === 2 && classifyStatus === "failed" && !riprovaConsentita && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p>{t("Puoi ripetere la lettura dello stesso file. Se la precedente era arrivata in fondo, potresti consumare credito AI due volte.")}</p>
            <Button variant="outline" size="sm" onClick={() => void handleStartClassify(true)}>{t("Ripeti comunque la lettura")}</Button>
          </div>
        )}

        {step === 3 && result && (
          <div className="grid gap-4 overflow-y-auto pr-1 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] max-sm:gap-3 max-sm:pr-0">
            {/* Mobile: il file l'ha appena scelto, l'anteprima non serve. */}
            <div className="max-sm:hidden">
              <SmartFilePreview file={file} resultFile={result.file} />
            </div>
            <div className="space-y-4 max-sm:space-y-3">
            {/* Hero risultato — mobile: una riga (icona, tipo, affidabilità). */}
            <div
              className={`text-center py-4 rounded-xl border max-sm:flex max-sm:items-center max-sm:gap-3 max-sm:px-3 max-sm:py-2.5 max-sm:text-left ${
                riskLevel === "error"
                  ? "bg-red-50 border-red-200"
                  : riskLevel === "warn"
                    ? "bg-amber-50 border-amber-200"
                    : "bg-gradient-to-br from-orange-50 to-amber-50 border-orange-100"
              }`}
            >
              <div className="text-5xl mb-2 max-sm:mb-0 max-sm:text-2xl">{DOC_TYPE_EMOJI[result.doc_type] ?? "📄"}</div>
              <div className="max-sm:min-w-0 max-sm:flex-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide max-sm:hidden">
                {t("Tipo documento rilevato")}
              </p>
              <p className="text-xl font-semibold text-slate-800 mt-0.5 max-sm:mt-0 max-sm:truncate max-sm:text-base">
                {DOC_TYPE_LABEL[result.doc_type] ? t(DOC_TYPE_LABEL[result.doc_type]) : result.doc_type}
              </p>
              </div>
              <div className="mt-2 flex items-center justify-center gap-2 max-sm:mt-0 max-sm:shrink-0">
                <Badge
                  variant="outline"
                  className={
                    result.confidence >= 0.85
                      ? "border-green-400 text-green-700"
                      : result.confidence >= 0.6
                        ? "border-amber-400 text-amber-700"
                        : "border-red-400 text-red-700"
                  }
                >
                  <span className="max-sm:hidden">{t("Confidence:")} </span>{(result.confidence * 100).toFixed(0)}%
                </Badge>
                {result.parser_used && (
                  <Badge variant="secondary" className="max-sm:hidden">
                    {result.parser_used === "router_only" ? t("solo classificazione") : t("parser attivo")}
                  </Badge>
                )}
              </div>
            </div>

            {segmentiDaVerificare && <section aria-label={t("Verifica i gruppi di pagine")} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
              <p className="font-semibold">{t("Verifica i gruppi di pagine")}</p>
              <p>{t("Gruppi di pagine proposti: verifica e separa i documenti prima di importarli. L'originale è conservato.")}</p>
              {segmentazione && <ul className="list-disc space-y-1 pl-4">{segmentazione.segments.map((segmento, i) => <li key={i}>
                {t("Pagine {da}–{a} · {tipo}", { da: segmento.start_page, a: segmento.end_page,
                  tipo: DOC_TYPE_LABEL[segmento.doc_type] ? t(DOC_TYPE_LABEL[segmento.doc_type]) : segmento.doc_type })}
                {segmento.label ? ` · ${segmento.label}` : ""}
              </li>)}</ul>}
              <p className="text-xs text-muted-foreground">{t("Le pagine indicate sono quelle del file caricato.")}</p>
              {segmentazione && <PdfSeparatiDocumento key={result.analysis_id ?? file?.name} file={file} segmentazione={segmentazione} analysisId={result.analysis_id} />}
            </section>}

            {/* Override tipo documento */}
            <div className="rounded-lg border bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    {t("Conferma destinazione")}
                  </p>
                  <p className="text-sm text-slate-700 max-sm:hidden">
                    {t("Se l'AI ha sbagliato, scegli il modulo corretto prima di proseguire.")}
                  </p>
                </div>
                {requiresDocTypeConfirmation(result.confidence) && (
                  <Badge variant="outline" className="border-amber-400 text-amber-700 shrink-0">
                    {t("verifica richiesta")}
                  </Badge>
                )}
              </div>
              <Select value={selectedDocType} onValueChange={setSelectedDocType} disabled={segmentiDaVerificare}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Tipo documento")} />
                </SelectTrigger>
                <SelectContent>
                  {SMART_DOC_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {DOC_TYPE_EMOJI[option.value] ?? "📄"} {t(option.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!selectedMatchesAi && (
                <p className="text-xs text-amber-700">
                  {t("Procedo come {tipo}", { tipo: selectedDocLabel })}<span className="max-sm:hidden">{t(": uso il modulo dedicato e conservo il job AI come audit")}</span>.
                </p>
              )}
            </div>

            {/* Reasoning — mobile no: spiegazione, non serve per proseguire. */}
            {result.reasoning && <div className="text-sm bg-slate-50 rounded-lg p-3 max-sm:hidden">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">
                {t("Perché?")}
              </p>
              <p className="text-slate-700 italic">{result.reasoning}</p>
            </div>}

            {result.validation?.warnings && result.validation.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                <p className="text-xs font-semibold text-amber-800 uppercase tracking-wide mb-1">
                  {t("Controlli qualità")}
                </p>
                <ul className="space-y-1 text-amber-900">
                  {result.validation.warnings.slice(0, 3).map((warning, index) => (
                    <li key={`${warning.message ?? "warning"}-${index}`}>
                      {warning.severity === "error" ? `${t("Errore:")} ` : `${t("Avviso:")} `}
                      {warning.message ?? t("Verifica consigliata")}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Key fields */}
            {Object.keys(result.key_fields).length > 0 && (
              <div className="text-sm">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                  {t("Dati estratti")}
                </p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {Object.entries(result.key_fields).filter(([k]) => !isReviewInternalKey(k)).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-slate-500">{k.replace(/_/g, " ")}</dt>
                      <dd className="text-slate-800 font-medium truncate" title={String(v)}>
                        {v == null || v === "" ? "—" : String(v)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* AI meta — mobile no: modello, tempi e costo sono dati tecnici. */}
            <p className="text-[10px] text-muted-foreground text-right max-sm:hidden">
              {result.analysis_id ? t("job {analysis_id} · ", { analysis_id: result.analysis_id.slice(0, 8) }) : ""}
              {result.ai_meta.model_used}
            </p>

            {/* CTA — mobile: il passo avanti riempie la riga. */}
            <div className="flex justify-between gap-2 pt-2 border-t">
              <Button variant="outline" onClick={handleClose}>
                {t("Chiudi")}
              </Button>
              <Button onClick={handleAction} disabled={segmentiDaVerificare} className="gap-1 max-sm:flex-1">
                {segmentiDaVerificare ? t("Separa i documenti prima di continuare") : actionPlan?.label ?? t("Continua")}
                {actionPlan?.kind === "redirect" && <ExternalLink className="h-4 w-4" />}
                {actionPlan?.kind === "computo_review" && <ArrowRight className="h-4 w-4" />}
                {actionPlan?.kind === "review_extracted" && <ArrowRight className="h-4 w-4" />}
                {actionPlan?.kind === "manual" && <CheckCircle2 className="h-4 w-4" />}
              </Button>
            </div>
            </div>
          </div>
        )}

        {/* ── Step 4: Deep extract result ──────────────────────────────── */}
        {step === 4 && deepResult && result && (
          <div className="flex-1 overflow-hidden flex flex-col gap-3">
            {/* Sintesi narrativa */}
            {deepResult.summary && (
              <div className="bg-orange-50 border border-orange-100 rounded-lg p-3 text-sm">
                <p className="text-xs font-semibold text-orange-700 uppercase tracking-wide mb-1">
                  {t("Sintesi")}
                </p>
                <p className="text-slate-700">{deepResult.summary}</p>
              </div>
            )}

            {/* Warnings */}
            {deepResult.warnings && deepResult.warnings.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-800">
                <p className="font-semibold mb-1">{t("⚠️ Attenzione")}</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {deepResult.warnings.map((w, i) => (<li key={i}>{w}</li>))}
                </ul>
              </div>
            )}

            {/* Dati estratti — JSON tree readable */}
            <div className="flex-1 overflow-auto border rounded-lg p-3 bg-slate-50/50">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                {t("Dati estratti")}<span className="max-sm:hidden"> {t("(JSON strutturato)")}</span>
              </p>
              {renderValue(deepResult.ddt ?? deepResult.extracted ?? {})}
            </div>

            {/* Footer meta + actions */}
            <div className="flex items-center justify-between border-t pt-3">
              <div className="text-[10px] text-muted-foreground max-sm:hidden">
                {deepResult.confidence != null && (
                  <span className="ml-2">{t("· confidence {valore}%", { valore: (deepResult.confidence * 100).toFixed(0) })}</span>
                )}
              </div>
              <div className="flex gap-2 max-sm:w-full">
                <Button variant="outline" size="sm" className="max-sm:hidden" onClick={() => {
                  const payload = JSON.stringify(deepResult.ddt ?? deepResult.extracted ?? {}, null, 2);
                  navigator.clipboard?.writeText(payload).then(
                    () => toast.success(t("JSON copiato negli appunti")),
                    () => toast.error(t("Copia non riuscita")),
                  );
                }}>
                  {t("Copia JSON")}
                </Button>
                {linking && (
                  <div className="flex items-center text-xs text-muted-foreground gap-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t("Cerco collegamenti…")}
                  </div>
                )}
                <Button onClick={handleClose} className="max-sm:flex-1">
                  <CheckCircle2 className="h-4 w-4 mr-1" /> {t("Fatto")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Step 5: Collegamenti suggeriti dal Linker ─────────────────── */}
        {step === 5 && linkerResult && (
          <div className="space-y-4">
            {/* Banner riepilogo */}
            {linkerResult.supplier_match && (
              <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-sm">
                <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-1">
                  {t("Fornitore identificato")}
                </p>
                <p className="text-slate-800 font-medium">
                  {linkerResult.supplier_match.name}
                  <span className="ml-2 text-xs text-blue-600 max-sm:hidden">
                    ({linkerResult.supplier_match.match_kind === "vat_exact" ? t("match P.IVA esatto") : t("match nome fuzzy")})
                  </span>
                </p>
              </div>
            )}

            {/* Best reasoning AI */}
            {/* Mobile no: è la spiegazione dell'AI, non serve per scegliere. */}
            {linkerResult.best_reasoning && (
              <div className="bg-orange-50 border border-orange-100 rounded-lg p-3 text-sm max-sm:hidden">
                <p className="text-xs font-semibold text-orange-700 uppercase tracking-wide mb-1">
                  {t("💡 Cosa ha capito l'AI")}
                </p>
                <p className="text-slate-700 italic">{linkerResult.best_reasoning}</p>
              </div>
            )}

            {/* Empty state — con CTA "Crea fornitore al volo" se DDT senza supplier */}
            {linkerResult.suggestions.length === 0 && (
              <div className="text-center py-5 px-4 bg-slate-50 rounded-lg space-y-3">
                <div>
                  <p className="text-sm text-slate-700 font-medium mb-1">{t("Nessun collegamento trovato")}</p>
                  <p className="text-xs text-muted-foreground">
                    {linkerResult.message ?? t("L'AI non ha trovato un OdA o entità a cui collegare questo documento.")}
                  </p>
                </div>
                {linkerResult.doc_type === "ddt" && (() => {
                  // Estrai suggerimento fornitore da DDT estratto
                  const ddt = (deepResult?.ddt ?? {}) as Record<string, unknown>;
                  const mittente = (ddt.mittente ?? {}) as Record<string, unknown>;
                  const ragSoc = String(mittente.ragione_sociale ?? "");
                  const piva = String(mittente.partita_iva ?? "");
                  const indirizzo = String(mittente.indirizzo ?? "");
                  const comune = String(mittente.comune ?? "");
                  const provincia = String(mittente.provincia ?? "");
                  const paese = String(mittente.paese ?? "");
                  if (!ragSoc) return null;
                  return (
                    <div className="bg-white border border-orange-200 rounded-lg p-3 text-left">
                      <p className="text-xs font-semibold text-orange-700 uppercase tracking-wide mb-1.5">
                        {t("💡 Crea il fornitore con i dati della bolla")}
                      </p>
                      <div className="text-xs space-y-0.5 text-slate-700 mb-2.5">
                        <p><strong>{ragSoc}</strong></p>
                        {piva && <p>{t("P.IVA: {piva}", { piva: String(piva ?? "") })}</p>}
                        {indirizzo && <p>{indirizzo}</p>}
                        {(comune || provincia || paese) && (
                          <p className="text-slate-500">{[comune, provincia, paese].filter(Boolean).join(", ")}</p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() => void creaFornitoreAlVolo(ddt, { ragSoc, piva, indirizzo, comune, provincia, paese })}
                      >
                        {t("+ Crea fornitore al volo")}
                      </Button>
                    </div>
                  );
                })()}
                <Button
                  variant="outline"
                  size="sm"
                  // «/azienda/operativo/fornitori» non esiste: i fornitori stanno nelle impostazioni.
                  onClick={() => navigate(linkerResult.doc_type === "ddt" ? "/azienda/impostazioni/fornitori" : "/azienda")}
                >
                  {t("Apri sezione gestione →")}
                </Button>
              </div>
            )}

            {/* Auto-executed banner */}
            {linkerResult.suggestions[0] && lastAttachId && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm">
                <p className="text-xs font-semibold text-green-700 uppercase tracking-wide mb-1 flex items-center gap-1">
                  <Zap className="h-3.5 w-3.5" /> {t("Auto-collegato")}
                </p>
                <p className="text-slate-800">
                  {t("Allegato a {label} (confidence {valore}%).", { label: linkerResult.suggestions[0].label, valore: (linkerResult.suggestions[0].scores.combined * 100).toFixed(0) })}
                </p>
                <Button variant="link" size="sm" disabled={salvandoCollegamento} onClick={() => void undoAttach(lastAttachId)} className="text-red-600 px-0 h-auto">
                  {t("Annulla collegamento")}
                </Button>
              </div>
            )}

            {/* Lista candidati ranked */}
            {linkerResult.suggestions.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  {lastAttachId ? t("Alternative considerate") : t("Scegli a cosa allegare")}
                </p>
                {linkerResult.suggestions.map((s) => {
                  const isTop = s.rank === 1;
                  const isAlreadyAttached = isTop && !!lastAttachId;
                  const scorePercent = (s.scores.combined * 100).toFixed(0);
                  return (
                    <div
                      key={s.entity_id}
                      className={`border rounded-lg p-3 ${
                        isTop ? "border-orange-200 bg-orange-50/30" : "border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge
                              variant="outline"
                              className={
                                s.scores.combined >= 0.85
                                  ? "border-green-400 text-green-700 bg-white"
                                  : s.scores.combined >= 0.6
                                  ? "border-amber-400 text-amber-700 bg-white"
                                  : "border-red-400 text-red-700 bg-white"
                              }
                            >
                              #{s.rank} · {scorePercent}%
                            </Badge>
                            <span className="text-sm font-medium text-slate-800 truncate">{s.label}</span>
                          </div>
                          {s.summary?.order_description ? (
                            <p className="text-xs text-slate-600 mb-1">
                              {t("📁 Commessa:")} <em>{String(s.summary.order_description)}</em>
                            </p>
                          ) : null}
                          <p className="text-xs text-muted-foreground italic max-sm:hidden">{s.reasoning}</p>
                          <div className="flex gap-3 mt-1.5 text-[10px] text-slate-500 max-sm:hidden">
                            <span>{t("Fornitore: {valore}%", { valore: (s.scores.layer1_supplier * 100).toFixed(0) })}</span>
                            <span>{t("Heuristic: {valore}%", { valore: (s.scores.layer2_heuristic * 100).toFixed(0) })}</span>
                            <span>{t("AI: {valore}%", { valore: (s.scores.layer3_ai * 100).toFixed(0) })}</span>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant={isAlreadyAttached ? "outline" : isTop ? "default" : "outline"}
                          disabled={isAlreadyAttached || salvandoCollegamento}
                          onClick={() => handleConfirmManual(s)}
                        >
                          {isAlreadyAttached ? (
                            <><CheckCircle2 className="h-4 w-4 mr-1" /> {t("Allegato")}</>
                          ) : (
                            <>{t("Allega")}</>
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between border-t pt-3">
              <p className="text-[10px] text-muted-foreground max-sm:hidden">
                {t("Policy: soglia auto {valore}%", { valore: (linkerResult.policy.auto_execute_threshold * 100).toFixed(0) })}
                {linkerResult.policy.always_confirm && ` ${t("· sempre conferma")}`}
                {linkerResult.ai_meta && ` · ${linkerResult.ai_meta.model_used}`}
              </p>
              <div className="flex gap-2 max-sm:w-full">
                <Button variant="outline" onClick={() => setStep(4)}>
                  {t("← Dati")}
                </Button>
                <Button onClick={handleClose} className="max-sm:flex-1">
                  <CheckCircle2 className="h-4 w-4 mr-1" /> {t("Fatto")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
