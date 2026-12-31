import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Camera, CheckCircle2, ImagePlus, Loader2, Mic, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SrProgettoDetail } from "@/types/serramenti";
import {
  fileToDraftImage,
  generateSerramentiAiDraft,
  type SrAiDraftImageInput,
  type SrAiDraftItem,
  type SrAiDraftResult,
} from "@/lib/serramenti/aiDraft";
import { formatEuro } from "@/lib/serramenti/format";
import { serramentiAiIssues, verifiedSerramentiAiItem } from "@/lib/serramenti/aiDraftValidation";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  progettoId: string;
  detail: SrProgettoDetail;
  onApproveItem: (item: SrAiDraftItem) => Promise<void>;
  approving: boolean;
}

const MAX_IMAGES = 6;
const MAX_IMAGE_SIZE_BYTES = 8 * 1024 * 1024;

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const senzaAudio = (): null => null;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AiSerramentiDraftDialog({
  open,
  onOpenChange,
  progettoId,
  detail,
  onApproveItem,
  approving,
}: Props) {
  const t = useT();
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [secondi, setSecondi] = useState(0);
  useEffect(() => {
    if (!listening) return;
    const da = Date.now();
    const orologio = window.setInterval(() => setSecondi(Math.floor((Date.now() - da) / 1000)), 250);
    return () => window.clearInterval(orologio);
  }, [listening]);
  const [result, setResult] = useState<SrAiDraftResult | null>(null);
  const [approvedIds, setApprovedIds] = useState<Set<string>>(new Set());
  const [inserting, setInserting] = useState(false);
  const approvedRef = useRef(new Set<string>());
  const approvalRef = useRef(false);
  const loadingRef = useRef(false);
  const generation = useRef(0);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);

  const hasInput = prompt.trim().length >= 8 || files.length > 0;
  const validItems = useMemo(
    () => (result?.items ?? []).filter((item) => serramentiAiIssues(item).length === 0),
    [result],
  );

  const handleFiles = (selected: FileList | null) => {
    if (!selected) return;
    const imageFiles = Array.from(selected).filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length !== selected.length) {
      toast.warning(t("Ho ignorato i file non immagine"));
    }
    const accepted = imageFiles.filter((file) => file.size <= MAX_IMAGE_SIZE_BYTES);
    if (accepted.length !== imageFiles.length) {
      toast.warning(t("Ho ignorato le immagini sopra 8 MB"), {
        description: t("Comprimi la foto o carica uno screenshot piu' leggero."),
      });
    }
    setFiles((prev) => [...prev, ...accepted].slice(0, MAX_IMAGES));
  };

  const runDraft = async () => {
    if (loadingRef.current || approvalRef.current) return;
    if (!hasInput) {
      toast.warning(t("Inserisci una richiesta o almeno una foto del rilievo"));
      return;
    }
    if (listening) stopDictation();
    const run = ++generation.current;
    loadingRef.current = true;
    setLoading(true);
    setResult(null);
    setApprovedIds(new Set());
    approvedRef.current.clear();
    try {
      const images: SrAiDraftImageInput[] = await Promise.all(files.map(fileToDraftImage));
      if (run !== generation.current) return;
      const draft = await generateSerramentiAiDraft({
        progettoId,
        prompt,
        images,
        source: images.length > 0 && prompt.trim() ? "mixed" : images.length > 0 ? "foto" : "testo",
      });
      if (run !== generation.current) return;
      if (new Set(draft.items.map(item => item.id)).size !== draft.items.length) throw new Error(t("Identità duplicate nella risposta AI: riprova senza inserire righe."));
      setResult(draft);
      if (draft.items.length === 0) {
        toast.warning(t("L'AI non ha riconosciuto righe utilizzabili"), {
          description: t("Aggiungi dettagli o correggi manualmente."),
        });
      } else {
        toast.success(t(draft.items.length === 1 ? "Bozza pronta: {n} riga da verificare" : "Bozza pronta: {n} righe da verificare", { n: draft.items.length }));
      }
    } catch (error) {
      if (run !== generation.current) return;
      toast.error(t("Bozza AI non disponibile"), {
        description: messaggioErrore(error),
      });
    } finally {
      if (run === generation.current) { loadingRef.current = false; setLoading(false); }
    }
  };

  const startDictation = () => {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      toast.warning(t("Dettatura non supportata da questo browser"), {
        description: t("Puoi usare la dettatura del sistema operativo o scrivere nel campo testo."),
      });
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "it-IT";
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        const text = Array.from(event.results)
          .map((res) => res[0]?.transcript ?? "")
          .join(" ")
          .trim();
        if (text) {
          setPrompt((prev) => `${prev}${prev.trim() ? "\n" : ""}${text}`);
        }
      };
      recognition.onerror = () => {
        toast.error(t("Non riesco ad ascoltare l'audio"));
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      setSecondi(0);
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      toast.error(t("Dettatura non avviata"));
    }
  };

  const stopDictation = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  }, []);

  const insertItem = async (item: SrAiDraftItem) => {
    if (approvedRef.current.has(item.id)) return true;
    if (serramentiAiIssues(item).length > 0) {
      toast.warning(t("Completa i campi mancanti prima di approvare questa riga"));
      return false;
    }
    try {
      await onApproveItem(verifiedSerramentiAiItem(item));
      approvedRef.current.add(item.id);
      setApprovedIds((prev) => new Set(prev).add(item.id));
      toast.success(t("Riga inserita nel preventivo"));
      return true;
    } catch (error) {
      toast.error(t("Non sono riuscito a inserire la riga"), {
        description: error instanceof Error ? error.message : t("Riprova tra qualche secondo."),
      });
      return false;
    }
  };

  const approveItem = async (item: SrAiDraftItem) => {
    if (approvalRef.current || loadingRef.current || approving || !result?.items.includes(item)) return;
    approvalRef.current = true; setInserting(true);
    try { await insertItem(item); } finally { approvalRef.current = false; setInserting(false); }
  };

  const approveAll = async () => {
    if (approvalRef.current || loadingRef.current || approving) return;
    approvalRef.current = true; setInserting(true);
    try { for (const item of validItems) if (!await insertItem(item)) break; }
    finally { approvalRef.current = false; setInserting(false); }
  };

  useEffect(() => {
    if (!open && listening) stopDictation();
  }, [open, listening, stopDictation]);

  useEffect(() => () => {
    generation.current++;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && approvalRef.current) return;
    if (!nextOpen) { generation.current++; loadingRef.current = false; setLoading(false); }
    if (!nextOpen && listening) stopDictation();
    onOpenChange(nextOpen);
  };

  const cliente = [
    detail.progetto.cliente_nome,
    detail.progetto.cliente_cognome,
  ].filter(Boolean).join(" ");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-500" />
            {t("Crea bozza serramenti con AI")}
          </DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {t("L'AI prepara righe da controllare. Nulla viene salvato nel preventivo finché non approvi.")}
            {cliente ? ` ${t("Cliente: {cliente}.", { cliente: String(cliente) })}` : ""}
          </DialogDescription>
        </DialogHeader>

        {/* Telefono: prima le foto (un'area grande da toccare), poi testo e dettatura;
            via le regole e le spiegazioni, come nel foglio «Da foto, schizzi o audio». */}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-3 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:space-y-0">
            <div className="space-y-2">
              <Label className="max-sm:hidden">{t("Richiesta testo o audio")}</Label>
              <Textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={7}
                className="max-sm:h-28 max-sm:min-h-0 max-sm:placeholder:text-[13px]"
                placeholder={t("Esempio: prepara offerta per 3 finestre PVC bianco 1200x1400, 1 porta finestra 900x2200, doppio vetro, posa inclusa, zanzariere su tutte...")}
              />
              <div className="flex flex-wrap items-center gap-2">
                {listening ? (
                  // Qui ascolta il browser, senza darci l'audio: l'anello resta fermo.
                  <IsolaRegistrazione secondi={secondi} flusso={senzaAudio} onFerma={stopDictation} etichettaFerma={t("Ferma dettatura")} />
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={startDictation}>
                    <Mic className="mr-1.5 h-4 w-4" />
                    {t("Detta richiesta")}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (listening) stopDictation();
                    setPrompt("");
                    setFiles([]);
                    setResult(null);
                    setApprovedIds(new Set());
                    approvedRef.current.clear();
                  }}
                  disabled={loading || inserting || approving}
                >
                  {t("Pulisci")}
                </Button>
              </div>
            </div>

            <div className="rounded-md border-2 border-dashed border-primary/30 bg-primary/[0.04] p-3 max-sm:order-first max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
              <Label className="mb-2 flex items-center gap-2 max-sm:hidden">
                <ImagePlus className="h-4 w-4 text-primary" />
                {t("Foto rilievo, appunti o vecchi infissi")}
              </Label>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => handleFiles(event.target.files)}
                className="text-sm max-sm:hidden"
              />
              <label className={casellaCaricamento("flex h-24 flex-col items-center justify-center gap-1.5 sm:hidden")}>
                <Camera className="h-6 w-6" />
                <span className="text-[13px] font-medium">{t("Scatta o scegli le foto del rilievo")}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(event) => handleFiles(event.target.files)}
                  className="sr-only"
                />
              </label>
              {files.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {files.map((file, index) => (
                    <Badge key={`${file.name}-${index}`} variant="secondary" className="gap-1">
                      {file.name}
                      <button
                        type="button"
                        aria-label={t("Rimuovi {nome}", { nome: String(file.name ?? "") })}
                        onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                        className="ml-1 rounded-full hover:bg-slate-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs text-slate-500 max-sm:hidden">
                {t("Le foto aiutano a riconoscere tipologia e appunti. Le misure vengono usate solo se sono scritte o chiaramente leggibili.")}
              </p>
            </div>
          </div>

          <div className="rounded-md border bg-slate-50 p-3 text-sm max-sm:hidden">
            <p className="font-semibold text-slate-900">{t("Regole di sicurezza")}</p>
            <ul className="mt-2 space-y-2 text-xs text-slate-600">
              <li>{t("Non inventa misure: se mancano, le segnala.")}</li>
              <li>{t("Non salva righe senza approvazione.")}</li>
              <li>{t("Il prezzo viene proposto solo se trova un listino compatibile.")}</li>
              <li>{t("Le righe con campi mancanti restano bloccate finché non sono complete.")}</li>
            </ul>
            {result?.model_used && (
              <p className="mt-4 text-[11px] text-slate-500">{t("Modello usato: {model_used}", { model_used: String(result.model_used ?? "") })}</p>
            )}
          </div>
        </div>

        {result && (
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold">{t("Bozza da verificare")}</p>
                {result.summary && <p className="text-xs text-slate-500">{result.summary}</p>}
              </div>
              {validItems.length > 1 && (
                <Button size="sm" onClick={approveAll} disabled={loading || inserting || approving || validItems.every((i) => approvedIds.has(i.id))}>
                  {t("Approva tutte le righe complete")}
                </Button>
              )}
            </div>

            {(result.warnings.length > 0 || result.questions.length > 0) && (
              <div className="rounded-md border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">
                <p className="font-semibold">{t("Da verificare")}</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                  {[...result.warnings, ...result.questions].map((warning, index) => (
                    <li key={`${warning}-${index}`}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {result.items.map((item) => {
                const isApproved = approvedIds.has(item.id);
                const issues = serramentiAiIssues(item);
                const isComplete = issues.length === 0;
                const confidenceTone =
                  item.confidence >= 0.82 ? "text-emerald-700 bg-emerald-50 border-emerald-200" :
                  item.confidence >= 0.55 ? "text-orange-700 bg-orange-50 border-orange-200" :
                  "text-rose-700 bg-rose-50 border-rose-200";

                return (
                  <Card key={item.id} className={isComplete ? "border-emerald-100" : "border-orange-200"}>
                    <CardContent className="space-y-3 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-950">{item.tipologia_label}</p>
                          <p className="text-xs text-slate-500">
                            {[item.ambiente, item.materiale, item.serie].filter(Boolean).join(" · ") || t("Dettagli da confermare")}
                          </p>
                        </div>
                        <Badge variant="outline" className={confidenceTone}>
                          {Math.round(item.confidence * 100)}%
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <Info label={t("Quantità")} value={`x${item.quantita}`} />
                        <Info
                          label={t("Misure")}
                          value={item.larghezza_mm && item.altezza_mm ? `${item.larghezza_mm} x ${item.altezza_mm} mm` : t("mancanti")}
                        />
                        <Info label={t("Listino")} value={item.family_nome ?? t("da confermare")} />
                        <Info
                          label={t("Prezzo")}
                          value={isComplete ? formatEuro(verifiedSerramentiAiItem(item).prezzo_totale!) : t("da verificare")}
                        />
                      </div>

                      {(issues.length > 0 || item.warnings.length > 0) && (
                        <div className="rounded-md bg-orange-50 p-2 text-xs text-orange-900">
                          <p className="font-semibold">{t("Controllo richiesto")}</p>
                          <ul className="mt-1 list-disc pl-4">
                            {[...issues.map((f) => t("Da completare: {campo}", { campo: String(f) })), ...item.warnings].map((msg, index) => (
                              <li key={`${item.id}-${index}`}>{msg}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <Button
                        className="w-full"
                        variant={isApproved ? "outline" : "default"}
                        disabled={!isComplete || isApproved || approving || inserting || loading}
                        onClick={() => void approveItem(item)}
                      >
                        {approving ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : isApproved ? (
                          <CheckCircle2 className="mr-1.5 h-4 w-4" />
                        ) : !isComplete ? (
                          <AlertCircle className="mr-1.5 h-4 w-4" />
                        ) : null}
                        {isApproved ? t("Inserita nel preventivo") : isComplete ? t("Approva e inserisci") : t("Completa prima di inserire")}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} className="max-sm:hidden">
            {t("Chiudi")}
          </Button>
          <Button type="button" onClick={() => void runDraft()} disabled={!hasInput || loading || inserting || approving}>
            {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
            {t("Analizza e prepara bozza")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-50 px-2 py-1.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="truncate font-medium text-slate-900">{value}</p>
    </div>
  );
}
