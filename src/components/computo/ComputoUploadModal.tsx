/**
 * Modal a 4 step per upload computo metrico e generazione preventivo AI.
 * Step 1: Upload file (drag & drop)
 * Step 2: Configurazione (cliente, ricarico)
 * Step 3: Processing AI (progress bar)
 * Step 4: Preview & Review (ComputoPreviewEditor)
 */
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCatalogItems } from "@/hooks/useCatalogItems";
import { costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  FileUp,
  FileText,
  FileSpreadsheet,
  FileCode,
  Loader2,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Upload,
  Image as ImageIcon,
  AlertTriangle,
} from "lucide-react";
import { useComputoExtract } from "@/hooks/useComputoExtract";
import { ComputoPreviewEditor } from "./ComputoPreviewEditor";
import { AIProcessingStage } from "./AIProcessingStage";
import { ComputoDocumentChecks } from "./ComputoDocumentChecks";
import { getComputoDocumentReview, canConfirmComputoDocument } from "@/lib/computo/documentReview";
import { MatchProductPickerDialog } from "@/components/quotes/MatchProductPickerDialog";
import {
  MatchTariffaPickerDialog,
  type ComputoTariffaCatalogItem,
} from "@/components/quotes/MatchTariffaPickerDialog";
import { buildComputoReviewSummary, canGenerateComputoQuote } from "@/lib/computo/reviewQuality";
import {
  buildComputoQuoteItemPayload,
  costoEIvaDaListino,
  type CostoEIvaAbbinati,
} from "@/lib/computo/quoteItemMapping";
import type { ComputoVoceLocal } from "@/types/computo";
import type { CatalogItem } from "@/types/catalogItem";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete?: (quoteId: string) => void;
  /** ID già estratto da un flusso smart document: apre direttamente la review. */
  initialComputoId?: string | null;
  /**
   * Modalità del modale:
   * - "computo" (default): caricamento computi metrici (PDF/Excel/XPWE)
   * - "foto": scatto/foto di un preventivo scritto a mano o PDF informale,
   *   l'AI estrae righe e fa matching col listino prodotti.
   */
  intent?: "computo" | "foto";
  /**
   * Modalità "ritorna voci" (es. computo di Ristrutturazione/altri moduli): se
   * fornito, alla conferma in revisione NON genera un preventivo marketing ma
   * richiama onConfirmVoci con le voci INCLUSE riviste e chiude il modale.
   */
  onConfirmVoci?: (voci: ComputoVoceLocal[]) => void;
  /** Etichetta del bottone di conferma in revisione (default "Genera Preventivo"). */
  confirmLabel?: string;
}

const ACCEPTED_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/xml",
  "application/xml",
  "image/jpeg",
  "image/png",
];
const ACCEPTED_EXT = [".pdf", ".xlsx", ".xls", ".xpwe", ".dcf", ".jpg", ".jpeg", ".png"];
const MAX_SIZE = 50 * 1024 * 1024; // 50MB

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return <FileText className="h-8 w-8 text-red-500" />;
  if (ext === "xlsx" || ext === "xls") return <FileSpreadsheet className="h-8 w-8 text-green-600" />;
  if (ext === "xpwe" || ext === "dcf") return <FileCode className="h-8 w-8 text-blue-500" />;
  if (["jpg", "jpeg", "png"].includes(ext || "")) return <ImageIcon className="h-8 w-8 text-purple-500" />;
  return <FileUp className="h-8 w-8 text-slate-400" />;
}

export function ComputoUploadModal({ open, onOpenChange, onComplete, initialComputoId = null, intent = "computo", onConfirmVoci, confirmLabel }: Props) {
  const tr = useT();
  const isFotoMode = intent === "foto";
  const navigate = useNavigate();
  const {
    status,
    progress,
    error,
    voci,
    vociLoading,
    computoUpload,
    reviewError,
    upload,
    isUploading,
    generatePreventivo,
    isGenerating,
    loadExistingComputo,
    computoId,
    riprovaLettura,
    reset,
  } = useComputoExtract();

  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [ricarico, setRicarico] = useState(15);
  const [applyRicarico, setApplyRicarico] = useState(true);
  const [oggettoPreventivo, setOggettoPreventivo] = useState("");
  const [notePreventivo, setNotePreventivo] = useState("");
  const [margineTarget, setMargineTarget] = useState(22);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voci locali per il preview editor
  const [vociLocali, setVociLocali] = useState<ComputoVoceLocal[]>([]);
  const reviewSummary = useMemo(() => buildComputoReviewSummary(vociLocali), [vociLocali]);
  const canGenerateFromReview = useMemo(() => canGenerateComputoQuote(vociLocali), [vociLocali]);
  const documentReview = useMemo(() => getComputoDocumentReview(computoUpload?.raw_extracted_json), [computoUpload?.raw_extracted_json]);
  const [acknowledgedRevision, setAcknowledgedRevision] = useState<{ rows: ComputoVoceLocal[]; source: unknown } | null>(null);
  const documentAcknowledged = acknowledgedRevision?.rows === vociLocali && acknowledgedRevision?.source === computoUpload?.raw_extracted_json;
  const setDocumentAcknowledged = (accepted: boolean) => setAcknowledgedRevision(accepted ? { rows: vociLocali, source: computoUpload?.raw_extracted_json } : null);
  const canConfirmDocument = !!computoUpload && !reviewError && canConfirmComputoDocument(documentReview, documentAcknowledged);

  // Costo e IVA delle voci del listino abbinate, per id (05/10/2026): prodotti
  // e famiglie dal catalogo del preventivatore (lo stesso del selettore, già in
  // cache), tariffe con la regola unica del costo. Valgono anche per gli
  // abbinamenti fatti dal server, che arrivano col solo id.
  const companyId = useEffectiveCompanyId();
  const { items: catalogo } = useCatalogItems();
  const { data: costiTariffe = [] } = useQuery({
    queryKey: ["computo-costi-tariffe", companyId],
    enabled: open && !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .select("id, costo_interno, prezzo_costo, costo_default")
        .eq("company_id", companyId!);
      if (error) throw error;
      return data ?? [];
    },
  });
  const listinoPerId = useMemo(() => {
    const perId = new Map<string, CostoEIvaAbbinati>();
    for (const item of catalogo) perId.set(item.id, costoEIvaDaListino(item));
    for (const t of costiTariffe) perId.set(t.id, { costo: costoTariffa(t), vat_rate: null });
    return perId;
  }, [catalogo, costiTariffe]);

  // Stato del picker articoli del listino (per abbinamento manuale)
  const [pickerVoceId, setPickerVoceId] = useState<string | null>(null);
  const [pickerInitialQuery, setPickerInitialQuery] = useState("");
  const [tariffaPickerVoceId, setTariffaPickerVoceId] = useState<string | null>(null);
  const [tariffaPickerInitialQuery, setTariffaPickerInitialQuery] = useState("");
  const initialComputoLoadedRef = useRef<string | null>(null);

  const handleClose = () => {
    reset();
    setStep(1);
    setFile(null);
    setVociLocali([]);
    setPickerVoceId(null);
    setTariffaPickerVoceId(null);
    setOggettoPreventivo("");
    setNotePreventivo("");
    setMargineTarget(22);
    setAcknowledgedRevision(null);
    hasInitializedRef.current = false;
    initialComputoLoadedRef.current = null;
    onOpenChange(false);
  };

  // Apre il picker per la voce selezionata
  const handleMatchClick = useCallback((voceId: string, query: string) => {
    setPickerVoceId(voceId);
    setPickerInitialQuery(query);
  }, []);

  const handleTariffaMatchClick = useCallback((voceId: string, query: string) => {
    setTariffaPickerVoceId(voceId);
    setTariffaPickerInitialQuery(query);
  }, []);

  // Quando l'utente seleziona un articolo dal picker
  const handleManualMatch = useCallback(
    (item: CatalogItem) => {
      if (!pickerVoceId) return;
      const isFamily = item.source === "family";
      const ric = applyRicarico ? ricarico : 0;
      setVociLocali((prev) =>
        prev.map((v) => {
          if (v.id !== pickerVoceId) return v;
          // Applica il prezzo dal listino (con eventuale ricarico) se disponibile,
          // altrimenti mantieni il prezzo computo già calcolato.
          const newPrezzo =
            item.prezzo_base_vendita != null
              ? item.prezzo_base_vendita * (1 + ric / 100)
              : v._prezzoImpresa;
          return {
            ...v,
            _matched_template_id: isFamily ? undefined : item.id,
            _matched_family_id: isFamily ? item.id : undefined,
            _matched_tariffa_id: undefined,
            _matched_name: item.nome,
            _matched_tariffa_tipo: undefined,
            _matched_tariffa_cost: undefined,
            _matched_tariffa_unita: undefined,
            _match_type: "manual",
            _matched_unit_price: item.prezzo_base_vendita ?? undefined,
            // Fix: aggiorna anche prezzo/importo impresa con il valore dal listino
            _prezzoImpresa: newPrezzo,
            _importoImpresa: v.quantita * newPrezzo,
          };
        }),
      );
      toast.success(tr("Abbinato: {nome}", { nome: String(item.nome ?? "") }));
      setPickerVoceId(null);
    },
    [pickerVoceId, ricarico, applyRicarico],
  );

  const handleManualTariffaMatch = useCallback(
    (item: ComputoTariffaCatalogItem) => {
      if (!tariffaPickerVoceId) return;
      setVociLocali((prev) =>
        prev.map((v) => {
          if (v.id !== tariffaPickerVoceId) return v;
          const newPrezzo = item.prezzo_vendita ?? v._prezzoImpresa;
          // Regola unica del costo (costoTariffa): lo 0 di default di
          // costo_interno nascondeva il costo vero in prezzo_costo.
          const costo = costoTariffa(item) ?? undefined;
          const ricaricoDaCosto = costo && costo > 0 ? ((newPrezzo - costo) / costo) * 100 : v._ricarico;
          return {
            ...v,
            _matched_template_id: undefined,
            _matched_family_id: undefined,
            _matched_tariffa_id: item.id,
            _matched_name: item.nome,
            _matched_tariffa_tipo: item.tipo,
            _matched_tariffa_cost: costo,
            // Stessa regola dell'unità del listino (unitaTariffa): il «pz» di default non vince sulla legacy.
            _matched_tariffa_unita: unitaTariffa(item, "") || undefined,
            _match_type: "manual",
            _matched_unit_price: item.prezzo_vendita ?? undefined,
            _prezzoImpresa: newPrezzo,
            _ricarico: ricaricoDaCosto,
            _importoImpresa: v.quantita * newPrezzo,
          };
        }),
      );
      toast.success(tr("Tariffa abbinata: {nome}", { nome: String(item.nome ?? "") }));
      setTariffaPickerVoceId(null);
    },
    [tariffaPickerVoceId],
  );

  // ── Step 1: File selection ─────────────────────────────────────────────────
  const handleFileSelect = useCallback((f: File) => {
    const ext = "." + f.name.split(".").pop()?.toLowerCase();
    if (!ACCEPTED_EXT.includes(ext) && !ACCEPTED_TYPES.includes(f.type)) {
      toast.error(tr("Formato file non supportato. Usa PDF, Excel, XPWE o DCF."));
      return;
    }
    if (f.size > MAX_SIZE) {
      toast.error(tr("File troppo grande. Massimo 50MB."));
      return;
    }
    setFile(f);
    setOggettoPreventivo((current) => current.trim() ? current : f.name.replace(/\.[^.]+$/, ""));
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files[0];
      if (f) handleFileSelect(f);
    },
    [handleFileSelect]
  );

  // ── Step 2 → 3: Start processing ──────────────────────────────────────────
  const handleStartProcessing = () => {
    if (!file) return;
    setStep(3);
    upload(file);
  };

  // When extraction reaches "review", jump to step 4
  const hasInitializedRef = useRef(false);
  useEffect(() => {
    if (!open || !initialComputoId || initialComputoLoadedRef.current === initialComputoId) return;
    initialComputoLoadedRef.current = initialComputoId;
    hasInitializedRef.current = false;
    setStep(3);
    setFile(null);
    loadExistingComputo(initialComputoId);
  }, [initialComputoId, loadExistingComputo, open]);

  useEffect(() => {
    if (status === "review" && step === 3 && !hasInitializedRef.current) {
      if (vociLoading || reviewError) return;
      hasInitializedRef.current = true;
      if (voci.length === 0) {
        // Fix 12: 0 voci — mostra errore con 3 azioni chiare invece di toast generico
        toast.error(tr("Nessuna voce trovata nel documento"), {
          description: tr("L'AI non ha rilevato voci di lavorazione. Prova a usare 'Da Foto' se il file non è un computo strutturato."),
          action: {
            label: tr("Ricomincia"),
            onClick: () => { reset(); setStep(1); setFile(null); },
          },
          duration: 8000,
        });
        return;
      }
      const ric = applyRicarico ? ricarico : 0;
      setVociLocali(
        voci.map((v) => ({
          ...v,
          _prezzoImpresa: v.prezzo_unitario_computo * (1 + ric / 100),
          _ricarico: ric,
          _importoImpresa: v.quantita * v.prezzo_unitario_computo * (1 + ric / 100),
          _isIncluded: v.is_included,
          // Pre-popola da auto-match server-side (alias/vector)
          _matched_template_id: v.matched_template_id ?? undefined,
          _matched_family_id: v.matched_family_id ?? undefined,
          _matched_tariffa_id: v.matched_tariffa_id ?? undefined,
          _matched_name: v.matched_name ?? undefined,
          _match_type: (v.match_type as ComputoVoceLocal["_match_type"]) ?? undefined,
        }))
      );
      setOggettoPreventivo((current) =>
        current.trim()
          ? current
          : computoUpload?.oggetto_lavori || file?.name.replace(/\.[^.]+$/, "") || "",
      );
      setStep(4);
    }
  }, [status, step, voci, vociLoading, reviewError, applyRicarico, ricarico, reset, computoUpload?.oggetto_lavori, file?.name]);

  // ── Step 4 → Generate ──────────────────────────────────────────────────────
  const handleGenerate = () => {
    if (!canGenerateFromReview || !canConfirmDocument || isGenerating) {
      toast.error(tr("Verifica le voci e gli avvisi del documento prima di proseguire."));
      return;
    }
    // Modalità "ritorna voci" (es. Ristrutturazione): consegna al chiamante le voci
    // incluse riviste invece di generare un preventivo marketing, e chiude.
    if (onConfirmVoci) {
      onConfirmVoci(vociLocali.filter((v) => v._isIncluded));
      handleClose();
      return;
    }

    const incluse = vociLocali
      .filter((v) => v._isIncluded)
      .map((v, index) => buildComputoQuoteItemPayload(v, index, (id) => listinoPerId.get(id)));

    generatePreventivo(
      {
        vociIncluse: incluse,
        config: {
          oggetto: oggettoPreventivo.trim() || computoUpload?.oggetto_lavori || undefined,
          note: [
            notePreventivo.trim(),
            `Margine target commerciale: ${margineTarget}%`,
          ].filter(Boolean).join("\n\n"),
        },
      },
      {
        onSuccess: (quoteId: string) => {
          handleClose();
          if (onComplete) {
            onComplete(quoteId);
          } else {
            navigate(`/azienda/marketing/preventivi/${quoteId}`);
          }
        },
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        className={step === 4 ? "max-w-6xl max-h-[90vh] overflow-hidden flex flex-col" : "sm:max-w-lg"}
        onInteractOutside={(e) => {
          // Evita chiusura quando l'utente apre il Sheet del picker abbinamento
          if (pickerVoceId !== null || tariffaPickerVoceId !== null) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-500" />
            {step === 1 && (isFotoMode ? tr("Da Foto o PDF — estrai preventivo con AI") : tr("Importa Computo Metrico"))}
            {step === 2 && tr("Configurazione")}
            {step === 3 && tr("Estrazione AI in corso...")}
            {step === 4 && tr("Revisione Voci Estratte")}
          </DialogTitle>
          {/* Fix 6: Indicatore step */}
          <div className="flex items-center gap-1 pt-1">
            {(onConfirmVoci
              ? [
                  { n: 1, label: tr("File") },
                  { n: 3, label: "AI" },
                  { n: 4, label: tr("Revisione") },
                ]
              : [
                  { n: 1, label: tr("File") },
                  { n: 2, label: tr("Config") },
                  { n: 3, label: "AI" },
                  { n: 4, label: tr("Revisione") },
                ]
            ).map(({ n, label }, idx, arr) => (
              <div key={n} className="flex items-center gap-1">
                <div
                  className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors ${
                    step === n
                      ? "segno-marchio bg-orange-500 text-white"
                      : step > n
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  <span>{step > n ? "✓" : n}</span>
                  <span className="hidden sm:inline">{label}</span>
                </div>
                {idx < arr.length - 1 && (
                  <div className={`h-px w-4 ${step > n ? "bg-emerald-300" : "bg-border"}`} />
                )}
              </div>
            ))}
          </div>
          {step === 1 && isFotoMode && (
            <p className="text-sm text-muted-foreground">
              {tr("Scatta o carica la foto di un preventivo scritto a mano / stampato. L'AI leggerà prodotti, misure, quantità e prezzi, poi farà match col tuo listino. Potrai rivedere e modificare tutto prima di salvare.")}
            </p>
          )}
        </DialogHeader>
        {reviewError && <p role="alert" className="text-xs text-destructive">{tr("Impossibile caricare i dati di revisione. Chiudi e riapri il computo; le voci restano salvate.")}</p>}

        {/* ── Step 1: Upload ────────────────────────────────────────────── */}
        {step === 1 && (
          <div className="space-y-4">
            <div
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer ${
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
                    onClick={(e) => { e.stopPropagation(); setFile(null); }}
                  >
                    <XCircle className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <Upload className="h-10 w-10 mx-auto text-slate-300 mb-3" />
                  <p className="text-sm font-medium">{tr("Trascina qui il computo metrico")}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {tr("PDF, Excel (.xlsx), XPWE, DCF — Max 50MB")}
                  </p>
                </>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                onClick={() => { if (onConfirmVoci) handleStartProcessing(); else setStep(2); }}
                disabled={!file}
              >
                {onConfirmVoci ? (
                  <><Sparkles className="h-4 w-4 mr-1" /> {tr("Avvia estrazione AI")}</>
                ) : (
                  <>{tr("Avanti")} <ArrowRight className="h-4 w-4 ml-1" /></>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ── Step 2: Config ────────────────────────────────────────────── */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg">
              {file && getFileIcon(file.name)}
              <div>
                <p className="text-sm font-medium">{file?.name}</p>
                <p className="text-xs text-muted-foreground">{file && formatBytes(file.size)}</p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {tr("Dati preventivo")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="computo-oggetto" className="text-sm">
                    {tr("Oggetto offerta")}
                  </Label>
                  <Input
                    id="computo-oggetto"
                    value={oggettoPreventivo}
                    onChange={(e) => setOggettoPreventivo(e.target.value)}
                    placeholder={tr("Es. Ristrutturazione appartamento via Roma")}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                  <div className="space-y-1.5">
                    <Label htmlFor="computo-margine-target" className="text-sm">
                      {tr("Margine target %")}
                    </Label>
                    <CampoDecimale
                      id="computo-margine-target"
                      value={margineTarget}
                      onCommit={(n) => setMargineTarget(Math.max(0, Math.min(80, n ?? 0)))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="computo-note" className="text-sm">
                      {tr("Note interne")}
                    </Label>
                    <Textarea
                      id="computo-note"
                      value={notePreventivo}
                      onChange={(e) => setNotePreventivo(e.target.value)}
                      placeholder={tr("Vincoli, esclusioni, condizioni commerciali...")}
                      className="min-h-[72px]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="applyRicarico"
                  checked={applyRicarico}
                  onChange={(e) => setApplyRicarico(e.target.checked)}
                  className="rounded"
                />
                <Label htmlFor="applyRicarico" className="text-sm">
                  {tr("Applica ricarico automatico ai prezzi")}
                </Label>
              </div>
              {applyRicarico && (
                <div className="flex items-center gap-2">
                  <Label className="text-sm min-w-fit">{tr("Ricarico %")}</Label>
                  <span className="grid w-24 grid-cols-1">
                    <CampoDecimale
                      value={ricarico}
                      onCommit={(n) => setRicarico(Math.max(0, Math.min(100, n ?? 0)))}
                    />
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(1)}>
                <ArrowLeft className="h-4 w-4 mr-1" /> {tr("Indietro")}
              </Button>
              <Button
                disabled={isUploading}
                onClick={(e) => {
                  // Un margine o un ricarico che non si legge varrebbe 0: ci si ferma su quello.
                  const illeggibile = e.currentTarget.closest('[role="dialog"]')
                    ?.querySelector<HTMLElement>('[aria-invalid="true"]');
                  if (illeggibile) illeggibile.focus();
                  else handleStartProcessing();
                }}
              >
                {isUploading ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4 mr-1" />
                )}
                {tr("Avvia Estrazione AI")}
              </Button>
            </div>
          </div>
        )}

        {/* ── Step 3: Processing (AI animated stage) ───────────────────── */}
        {step === 3 && (
          <AIProcessingStage
            status={status}
            progress={progress}
            error={error}
            onRetry={() => { reset(); setStep(1); setFile(null); }}
            onRetryRead={computoId ? () => { void riprovaLettura(); } : undefined}
            /* Fix 8: wrap cancel in AlertDialog per evitare perdita accidentale */
            onCancel={undefined}
            cancelButton={
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-muted-foreground">
                    {tr("Annulla")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{tr("Chiudere l'estrazione?")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {tr("Chiudere questa schermata non interrompe l'analisi sul server. Il file e le voci già salvate non vengono eliminati.")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{tr("Continua l'estrazione")}</AlertDialogCancel>
                    <AlertDialogAction onClick={handleClose} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      {tr("Chiudi schermata")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            }
          />
        )}

        {/* ── Step 4: Preview Editor ────────────────────────────────────── */}
        {step === 4 && (
          <div className="flex-1 overflow-hidden flex flex-col">
            {/* Metadata header */}
            {computoUpload && (
              <div className="flex items-center gap-4 text-xs text-muted-foreground pb-3 border-b mb-3 flex-wrap">
                {computoUpload.oggetto_lavori && (
                  <span><strong>{tr("Oggetto:")}</strong> {computoUpload.oggetto_lavori}</span>
                )}
                {computoUpload.committente && (
                  <span><strong>{tr("Committente:")}</strong> {computoUpload.committente}</span>
                )}
                {computoUpload.extraction_method && (
                  <Badge variant="outline" className="text-[10px]">
                    {computoUpload.extraction_method.replace("_", " ")}
                  </Badge>
                )}
                {computoUpload.extraction_confidence != null && (
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      computoUpload.extraction_confidence > 0.85
                        ? "border-green-400 text-green-600"
                        : computoUpload.extraction_confidence > 0.7
                        ? "border-allerta-400 text-allerta-600"
                        : "border-red-400 text-red-600"
                    }`}
                  >{tr("Confidence: {valore}%", { valore: (computoUpload.extraction_confidence * 100).toFixed(0) })}</Badge>
                )}
              </div>
            )}

            {!computoUpload && <p role="status" className="text-xs mb-3">{tr("Caricamento dei controlli del documento…")}</p>}
            <ComputoDocumentChecks review={documentReview} acknowledged={documentAcknowledged} onAcknowledge={setDocumentAcknowledged} />

            {/* Stats */}
            <div className="flex gap-4 text-xs mb-3">
              <span>
                <strong>{vociLocali.filter((v) => v._isIncluded).length}</strong> /{" "}
                {vociLocali.length} {tr("voci incluse")}
              </span>
              <span>
                <strong>
                  {new Set(vociLocali.map((v) => v.capitolo_nome)).size}
                </strong>{" "}
                {tr("capitoli")}
              </span>
              <span>
                <strong>{reviewSummary.matchRatePct}%</strong> {tr("match listino")}
              </span>
              <span>
                <strong>{reviewSummary.blockingCount}</strong> {tr("blocchi ·")}{" "}
                <strong>{reviewSummary.warningCount}</strong> {tr("avvisi")}
              </span>
            </div>

            {/* Editor table */}
            <div className="flex-1 overflow-auto">
                <ComputoPreviewEditor
                  voci={vociLocali}
                  onChange={setVociLocali}
                  onMatchClick={handleMatchClick}
                  onTariffaMatchClick={handleTariffaMatchClick}
                />
            </div>

            {/* Footer */}
            <div className="space-y-2 pt-3 border-t mt-3">
              {!canGenerateFromReview && (
                <div className="border border-allerta-300 bg-allerta-50 dark:bg-allerta-950/20 rounded-md p-2 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-allerta-600 shrink-0 mt-0.5" />
                  <span className="text-allerta-800 dark:text-allerta-300">
                    {reviewSummary.includedRows === 0
                      ? tr("Seleziona almeno una voce prima di generare il preventivo.")
                      : tr("{blockingCount} problema bloccante: correggi o escludi le righe evidenziate prima di generare il preventivo.", { blockingCount: String(reviewSummary.blockingCount ?? "") })}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <div className="text-sm">
                  <span className="text-muted-foreground">{tr("Totale impresa:")} </span>
                  <strong className="text-orange-600">
                    {new Intl.NumberFormat(intlCampo(), {
                      style: "currency",
                      currency: "EUR", useGrouping: "always" }).format(
                      vociLocali
                        .filter((v) => v._isIncluded)
                        .reduce((s, v) => s + v._importoImpresa, 0)
                    )}
                  </strong>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={handleClose}>
                    {tr("Annulla")}
                  </Button>
                  <Button
                    onClick={handleGenerate}
                    disabled={
                      isGenerating ||
                      !canGenerateFromReview || !canConfirmDocument
                    }
                  >
                    {isGenerating ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 mr-1" />
                    )}
                    {confirmLabel ?? tr("Genera Preventivo")}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>

      {/* Sheet picker articoli del listino — apertura laterale, non chiude il
          dialog parent grazie a onInteractOutside={preventDefault} sul Sheet
          + onInteractOutside conditional sul Dialog parent */}
      <MatchProductPickerDialog
        open={pickerVoceId !== null}
        onOpenChange={(o) => {
          if (!o) setPickerVoceId(null);
        }}
        initialQuery={pickerInitialQuery}
        onSelect={handleManualMatch}
      />
      <MatchTariffaPickerDialog
        open={tariffaPickerVoceId !== null}
        onOpenChange={(o) => {
          if (!o) setTariffaPickerVoceId(null);
        }}
        initialQuery={tariffaPickerInitialQuery}
        onSelect={handleManualTariffaMatch}
      />
    </Dialog>
  );
}
