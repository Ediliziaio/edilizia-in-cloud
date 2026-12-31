import "@/components/shared/caricamento/caricamento.css";
import { stageCommercialUpload } from "@/lib/commercial/storage";
/**
 * QuoteFromCaptureDialog — modale unificato 3 tab per generazione preventivo
 * da foto / audio / testo. Dopo l'estrazione AI mostra <CaptureReviewPanel>
 * per review e correzione utente, poi invoca apply_capture_review per persistere.
 *
 * Supporta:
 *  - Foto multiple (jpg/png/webp/heic) fino a 10 file × 10MB
 *  - PDF: ogni pagina viene renderizzata via pdfjs-dist a immagine JPEG e
 *    aggiunta come foto singola (rispetta MAX_IMAGES totali)
 *  - Audio fino a 3 min (transcript via silvio-transcribe-audio)
 *  - Testo libero
 *  - Vertical key auto-rilevato da company.vertical_key con override UI
 */
import { alleggerisciFoto } from "@/lib/commesse/riduciFoto";
import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { Camera, Mic, FileText, Loader2, X, Upload, Sparkles, RefreshCw, AlertTriangle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useBusinessVertical, useAllBusinessVerticals } from "@/hooks/useBusinessVertical";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CaptureReviewPanel } from "./CaptureReviewPanel";
import { AIExtractionProgress } from "./AIExtractionProgress";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

const MAX_AUDIO_SECONDS = 180; // 3 min
const MAX_IMAGES = 10;
const MAX_IMAGE_MB = 10;
const MAX_PDF_MB = 25;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i;
const PDF_EXT_REGEX = /\.pdf$/i;

/**
 * Renderizza un PDF (File) come array di File JPEG (uno per pagina).
 * Usa pdfjs-dist con worker bundled da Vite.
 */
async function pdfToImageFiles(
  pdfFile: File,
  maxPages: number,
  scale = 1.5,
  onProgress?: (current: number, total: number) => void,
): Promise<{ files: File[]; totalPages: number }> {
  const pdfjsLib = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

  const buf = await pdfFile.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const totalPages = pdf.numPages;
  const out: File[] = [];
  const pages = Math.min(totalPages, maxPages);
  for (let i = 1; i <= pages; i++) {
    onProgress?.(i, pages);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    if (blob) {
      const baseName = pdfFile.name.replace(PDF_EXT_REGEX, "");
      out.push(new File([blob], `${baseName}-p${i}.jpg`, { type: "image/jpeg" }));
    }
    canvas.width = 0;
    canvas.height = 0;
  }
  return { files: out, totalPages };
}

function safeStorageName(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "capture";
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Callback chiamato quando il preventivo è stato creato. Riceve quote_id. */
  onQuoteCreated?: (quoteId: string) => void;
}

export function QuoteFromCaptureDialog({ open, onOpenChange, onQuoteCreated }: Props) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [activeTab, setActiveTab] = useState<"foto" | "audio" | "testo">("foto");

  // Vertical: auto-detect dalla company, override possibile via picker
  const { data: companyVertical } = useBusinessVertical();
  const { data: allVerticals } = useAllBusinessVerticals();
  const verticalOptions = useMemo(
    () => (allVerticals ?? []).filter((v) => v.enabled),
    [allVerticals],
  );

  // Stato form
  const [images, setImages] = useState<File[]>([]);
  const [imagePreviewUrls, setImagePreviewUrls] = useState<string[]>([]);
  const [textInput, setTextInput] = useState("");
  const [verticalKey, setVerticalKey] = useState("");
  const [pdfProcessing, setPdfProcessing] = useState(false);
  // Mentre le foto si alleggeriscono non si invia: partirebbe la richiesta senza foto.
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  // Fix 3: progresso pagina corrente durante rendering PDF
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  // Fix 4: pagine scartate per limite superato — banner persistente
  const [pdfDroppedInfo, setPdfDroppedInfo] = useState<{ dropped: number; imported: number; total: number; fileName: string } | null>(null);

  // Auto-set verticalKey dal profilo company quando disponibile
  useEffect(() => {
    if (!verticalKey && companyVertical?.vertical_key) {
      setVerticalKey(companyVertical.vertical_key);
    }
  }, [companyVertical?.vertical_key, verticalKey]);

  // Audio recorder
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioMimeExt, setAudioMimeExt] = useState<string>("webm");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanupRecorder = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      const mr = mediaRecorderRef.current;
      // Chiusa la finestra l'audio non serve più: ricomparirebbe alla prossima apertura.
      mr.onstop = null;
      try {
        mr.stop();
      } catch { /* ignore */ }
      mr.stream.getTracks().forEach((traccia) => traccia.stop());
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  }, []);

  // Stato pipeline
  const [phase, setPhase] = useState<"input" | "processing" | "review">("input");
  const [runId, setRunId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState("");

  // Tracking file caricati su storage — per cleanup se l'utente cancella
  const uploadedPathsRef = useRef<string[]>([]);
  const runSuccessRef = useRef(false);

  const cleanupUploadedFiles = useCallback(() => {
    const paths = uploadedPathsRef.current;
    if (paths.length === 0) return;
    // Fire-and-forget: errori di cleanup non bloccano l'UI
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any).storage
      .from("documenti-smart")
      .remove(paths)
      .catch((e: Error) => console.warn("[capture-cleanup] storage remove failed:", e.message));
    uploadedPathsRef.current = [];
  }, []);

  // Reset al close (+ cleanup storage se non c'è stato un preventivo creato)
  useEffect(() => {
    if (!open) {
      cleanupRecorder();
      // Elimina file caricati su storage solo se il preventivo NON è stato creato
      if (!runSuccessRef.current) {
        cleanupUploadedFiles();
      }
      // Reset flags per prossima apertura
      runSuccessRef.current = false;
      uploadedPathsRef.current = [];
      setImages([]);
      setImagePreviewUrls((prev) => {
        prev.forEach((url) => URL.revokeObjectURL(url));
        return [];
      });
      setTextInput("");
      setAudioBlob(null);
      setAudioPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setRecordingSeconds(0);
      setPhase("input");
      setRunId(null);
      setProgressMsg("");
      setPdfProgress(null);
      setPdfDroppedInfo(null);
    }
  }, [open, cleanupRecorder, cleanupUploadedFiles]);

  useEffect(() => {
    const urls = images.map((img) => URL.createObjectURL(img));
    setImagePreviewUrls((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return urls;
    });
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [images]);

  useEffect(() => {
    if (!audioBlob) {
      setAudioPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    const url = URL.createObjectURL(audioBlob);
    setAudioPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    return () => URL.revokeObjectURL(url);
  }, [audioBlob]);

  const startRecording = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error(t("Registrazione audio non disponibile su questo browser. Usa la modalità testo."));
      setActiveTab("testo");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4;codecs=mp4a.40.2",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      let mimeType = "";
      for (const c of candidates) {
        if (MediaRecorder.isTypeSupported(c)) {
          mimeType = c;
          break;
        }
      }
      const mr = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      const ext = mimeType.includes("mp4")
        ? "m4a"
        : mimeType.includes("ogg")
          ? "ogg"
          : "webm";
      setAudioMimeExt(ext);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((traccia) => traccia.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        if (blob.size === 0) {
          toast.warning(t("Nessun audio registrato"));
          return;
        }
        setAudioBlob(blob);
      };
      mr.start(100);
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= MAX_AUDIO_SECONDS) {
            stopRecording();
            return s;
          }
          return s + 1;
        });
      }, 1000);
    } catch (e) {
      toast.error(t("Permesso microfono negato"), {
        description: messaggioErrore(e),
      });
    }
  };

  /** Butta via la registrazione: il microfono si spegne e non parte nessuna trascrizione. */
  const scartaRegistrazione = () => {
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") {
      mr.onstop = null;
      mr.stop();
      mr.stream.getTracks().forEach((t) => t.stop());
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecordingSeconds(0);
    setIsRecording(false);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  // Warning toast a 15 secondi dal limite registrazione audio
  useEffect(() => {
    if (isRecording && recordingSeconds === MAX_AUDIO_SECONDS - 15) {
      toast.warning(t("Registrazione quasi al limite"), {
        description: t("15 secondi rimanenti. La registrazione si fermerà automaticamente."),
      });
    }
  }, [recordingSeconds, isRecording, t]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const scelti = Array.from(e.target.files ?? []);
    e.target.value = "";

    if (scelti.length === 0) return;
    // Le foto del telefono si alleggeriscono prima di controllare il peso.
    setPreparandoFoto(true);
    const files = await alleggerisciFoto(scelti).finally(() => setPreparandoFoto(false));

    // Suddividi in immagini valide e PDF
    const isImage = (f: File) =>
      f.type.startsWith("image/") || ALLOWED_IMAGE_TYPES.has(f.type) || ALLOWED_IMAGE_EXTENSIONS.test(f.name);
    const isPdf = (f: File) => f.type === "application/pdf" || PDF_EXT_REGEX.test(f.name);

    const oversizedImages = files.filter((f) => isImage(f) && f.size > MAX_IMAGE_MB * 1024 * 1024);
    const oversizedPdfs = files.filter((f) => isPdf(f) && f.size > MAX_PDF_MB * 1024 * 1024);
    const invalidTypes = files.filter((f) => !isImage(f) && !isPdf(f));

    // Fix 9: batch tutti gli errori in un unico toast invece di 3 separati
    const warnings: string[] = [];
    if (oversizedImages.length > 0) warnings.push(t("{n} immagini troppo grandi (>{mb}MB)", { n: oversizedImages.length, mb: MAX_IMAGE_MB }));
    if (oversizedPdfs.length > 0) warnings.push(t("{n} PDF troppo grandi (>{mb}MB)", { n: oversizedPdfs.length, mb: MAX_PDF_MB }));
    if (invalidTypes.length > 0) warnings.push(t("{n} tipo/i non supportato/i", { n: invalidTypes.length }));
    if (warnings.length > 0) {
      toast.warning(t("Alcuni file non importati"), {
        description: warnings.join(" · ") + " — " + t("Accettati: JPG, PNG, WEBP, HEIC, PDF"),
      });
    }

    const validImages = files.filter((f) => isImage(f) && f.size <= MAX_IMAGE_MB * 1024 * 1024);
    const validPdfs = files.filter((f) => isPdf(f) && f.size <= MAX_PDF_MB * 1024 * 1024);

    // Renderizza i PDF (multi-pagina) come immagini JPEG, una per pagina
    let renderedFromPdf: File[] = [];
    if (validPdfs.length > 0) {
      setPdfProcessing(true);
      setPdfDroppedInfo(null);
      try {
        for (const pdf of validPdfs) {
          const remainingSlots = Math.max(0, MAX_IMAGES - images.length - validImages.length - renderedFromPdf.length);
          if (remainingSlots === 0) {
            toast.warning(t("Limite di {max} pagine raggiunto, {file} ignorato", { max: MAX_IMAGES, file: pdf.name }));
            break;
          }
          // Fix 3: progress callback aggiorna stato per skeleton
          const { files: pages, totalPages } = await pdfToImageFiles(pdf, remainingSlots, 1.5, (current, total) => {
            setPdfProgress({ current, total, fileName: pdf.name });
          });
          renderedFromPdf = [...renderedFromPdf, ...pages];

          // Fix 4: rileva pagine scartate (totalPages > remainingSlots)
          const dropped = Math.max(0, totalPages - pages.length);
          if (dropped > 0) {
            setPdfDroppedInfo({ dropped, imported: pages.length, total: totalPages, fileName: pdf.name });
          }
        }
      } catch (err) {
        toast.error(t("Errore lettura PDF"), {
          description: messaggioErrore(err),
        });
      } finally {
        setPdfProcessing(false);
        setPdfProgress(null);
      }
    }

    const availableSlots = Math.max(0, MAX_IMAGES - images.length);
    const allNew = [...validImages, ...renderedFromPdf].slice(0, availableSlots);
    if (allNew.length < validImages.length + renderedFromPdf.length) {
      toast.warning(t("Alcune pagine scartate (max {max} totali)", { max: MAX_IMAGES }));
    }
    if (allNew.length === 0 && validPdfs.length === 0 && validImages.length === 0) {
      toast.error(t("Nessun file valido trovato"));
      return;
    }
    if (allNew.length > 0) {
      setImages((prev) => [...prev, ...allNew]);
    }
  };

  const submitCapture = async () => {
    if (!companyId) {
      toast.error(t("Company non risolta"));
      return;
    }

    const hasInput = images.length > 0 || !!audioBlob || textInput.trim().length > 10;

    if (!hasInput) {
      toast.error(t("Aggiungi almeno una foto, un audio o una descrizione di almeno 10 caratteri"));
      return;
    }

    setPhase("processing");
    setProgressMsg(t("Caricamento file…"));

    try {
      const imagePaths: string[] = [];
      let audioPath: string | undefined;
      // Reset tracking per questa sessione di upload
      uploadedPathsRef.current = [];
      runSuccessRef.current = false;

      // Upload foto
      if (images.length > 0) {
        for (const [idx, img] of images.entries()) {
          setProgressMsg(t("Caricamento foto {n}/{totale}…", { n: idx + 1, totale: images.length }));
          const path = `captures/${companyId}/${Date.now()}-${idx}-${safeStorageName(img.name)}`;
          await stageCommercialUpload({companyId,bucket:"documenti-smart",path,sourceType:"personal_upload"});
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase as any).storage
            .from("documenti-smart")
            .upload(path, img, { upsert: false, contentType: img.type });
          if (error) {
            toast.error(t("Upload foto fallito: {errore}", { errore: error.message }));
            setPhase("input");
            return;
          }
          imagePaths.push(path);
          uploadedPathsRef.current.push(path);  // tracking per cleanup
        }
      }

      // Upload audio
      if (audioBlob) {
        setProgressMsg(t("Caricamento audio…"));
        const path = `captures/${companyId}/${Date.now()}-audio.${audioMimeExt}`;
        await stageCommercialUpload({companyId,bucket:"documenti-smart",path,sourceType:"personal_upload"});
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any).storage
          .from("documenti-smart")
          .upload(path, audioBlob, { upsert: false, contentType: audioBlob.type });
        if (error) {
          toast.error(t("Upload audio fallito: {errore}", { errore: error.message }));
          setPhase("input");
          return;
        }
        audioPath = path;
        uploadedPathsRef.current.push(path);  // tracking per cleanup
      }

      // Determina capture_mode
      const captureMode: "foto" | "audio" | "testo" | "mixed" =
        imagePaths.length > 0 && audioPath
          ? "mixed"
          : audioPath
            ? "audio"
            : imagePaths.length > 0
              ? "foto"
              : "testo";

      setProgressMsg(t("AI sta estraendo i dati…"));

      // Invoke edge ai-quote-from-capture
      const { data, error } = await supabase.functions.invoke("ai-quote-from-capture", {
        body: {
          capture_mode: captureMode,
          image_paths: imagePaths.length > 0 ? imagePaths : undefined,
          audio_path: audioPath,
          description: textInput.trim() || undefined,
          vertical_key: verticalKey || undefined,
          company_id: companyId,
        },
      });

      if (error || !data?.run_id) {
        toast.error(t("Estrazione AI fallita"), {
          description: error?.message ?? data?.error ?? t("Risposta non valida"),
        });
        setPhase("input");
        return;
      }

      setRunId(data.run_id);
      setPhase("review");
    } catch (e) {
      toast.error(t("Errore"), {
        description: messaggioErrore(e),
      });
      setPhase("input");
    }
  };

  // Riprova l'estrazione AI senza re-uploadare i file — usa i path già caricati
  const retryExtraction = async () => {
    if (!companyId) return;
    setPhase("processing");
    setProgressMsg(t("Nuova estrazione AI in corso…"));
    try {
      const storedPaths = uploadedPathsRef.current;
      const imagePaths = storedPaths.filter((p) => !p.includes("-audio."));
      const audioPath = storedPaths.find((p) => p.includes("-audio."));

      const captureMode: "foto" | "audio" | "testo" | "mixed" =
        imagePaths.length > 0 && audioPath
          ? "mixed"
          : audioPath
            ? "audio"
            : imagePaths.length > 0
              ? "foto"
              : "testo";

      const { data, error } = await supabase.functions.invoke("ai-quote-from-capture", {
        body: {
          capture_mode: captureMode,
          image_paths: imagePaths.length > 0 ? imagePaths : undefined,
          audio_path: audioPath,
          description: textInput.trim() || undefined,
          vertical_key: verticalKey || undefined,
          company_id: companyId,
        },
      });

      if (error || !data?.run_id) {
        toast.error(t("Riprova fallita"), {
          description: error?.message ?? data?.error ?? t("Risposta non valida"),
        });
        // Mostra di nuovo la review con il run precedente (runId invariato)
        setPhase("review");
        return;
      }

      setRunId(data.run_id);
      setPhase("review");
    } catch (e) {
      toast.error(t("Errore nella ripetizione"), {
        description: messaggioErrore(e),
      });
      setPhase("review");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-3xl w-[96vw] max-h-[94vh] overflow-y-auto max-sm:w-full"
        onInteractOutside={(e) => {
          // Evita che il dialog si chiuda quando l'utente clicca su un Sheet
          // figlio (es. picker abbina al listino).
          e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {t("Genera preventivo con AI")}
          </DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {t("Carica una foto del foglio, registra un audio o digita il testo. L'AI estrae cliente e prodotti, tu confermi e crei il preventivo.")}
          </DialogDescription>
        </DialogHeader>

        {phase === "input" ? (
          <Tabs value={activeTab} onValueChange={(v) => {
            // Cambiando scheda il registratore non si vede più: il microfono non resta acceso di nascosto.
            if (isRecording && v !== "audio") stopRecording();
            setActiveTab(v as "foto" | "audio" | "testo");
          }}>
            <TabsList className="grid grid-cols-3">
              <TabsTrigger value="foto" className="tap-compact gap-2">
                <Camera className="h-4 w-4" /> {t("Foto")}
              </TabsTrigger>
              <TabsTrigger value="audio" className="tap-compact gap-2">
                <Mic className="h-4 w-4" /> {t("Audio")}
              </TabsTrigger>
              <TabsTrigger value="testo" className="tap-compact gap-2">
                <FileText className="h-4 w-4" /> {t("Testo")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="foto" className="space-y-3 pt-3">
              {/* Telefono: la spiegazione diventa l'area grande da toccare qui sotto. */}
              <p className="text-sm text-muted-foreground max-sm:hidden">
                {t("Foto di un foglio scritto a mano, scontrino, schizzo, oppure PDF (multi-pagina). Massimo {max} pagine totali.", { max: MAX_IMAGES })}
              </p>
              <label className="block">
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  multiple
                  onChange={handleImageUpload}
                  className="hidden"
                  disabled={pdfProcessing || preparandoFoto}
                />
                {/* Telefono: un'area grande «Scatta o scegli una foto» (il telefono
                    offre fotocamera, galleria o file); dopo la prima foto torna
                    un bottone basso per aggiungerne altre. */}
                <Button variant="outline" size="lg" className={cn("w-full", images.length === 0 && !pdfProcessing && "casella-caricamento border-2 border-dashed border-primary/30 bg-primary/[0.04] hover:border-primary/70 hover:bg-primary/[0.08] max-sm:h-28 max-sm:flex-col max-sm:gap-1.5")} asChild disabled={pdfProcessing}>
                  <span>
                    {pdfProcessing ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> {t("Elaborazione PDF…")}
                      </>
                    ) : (
                      <>
                        <Upload className={cn("h-4 w-4 mr-2", images.length === 0 && "max-sm:hidden")} />
                        {images.length === 0 && <Camera className="!h-7 !w-7 text-primary sm:hidden" />}
                        <span className={images.length === 0 ? "max-sm:hidden" : undefined}>{t("Aggiungi foto o PDF ({n}/{max})", { n: images.length, max: MAX_IMAGES })}</span>
                        {images.length === 0 && (
                          <span className="flex flex-col items-center sm:hidden">
                            <span className="text-sm font-semibold">{t("Scatta o scegli una foto")}</span>
                            <span className="text-[11px] font-normal text-muted-foreground">{t("Foglio, schizzo o PDF · fino a {max} pagine", { max: MAX_IMAGES })}</span>
                          </span>
                        )}
                      </>
                    )}
                  </span>
                </Button>
              </label>
              {/* Fix 3: progress PDF + skeleton cards */}
              {pdfProcessing && pdfProgress && (
                <p className="text-xs text-muted-foreground animate-pulse">
                  {t("Elaborazione pagina {n}/{totale} di {file}…", { n: pdfProgress.current, totale: pdfProgress.total, file: pdfProgress.fileName })}
                </p>
              )}
              {(images.length > 0 || pdfProcessing) ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {images.map((img, i) => (
                    <div key={i} className="relative border rounded-md overflow-hidden">
                      <img loading="lazy"
                        src={imagePreviewUrls[i]}
                        alt={t("Foto {n} di {totale}", { n: i + 1, totale: images.length })}
                        className="w-full h-24 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute top-1 right-1 bg-background/80 rounded-full p-0.5 hover:bg-destructive hover:text-destructive-foreground"
                        aria-label={t("Rimuovi foto {n}", { n: i + 1 })}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {/* Fix 3: skeleton per pagine in elaborazione */}
                  {pdfProcessing && pdfProgress &&
                    Array.from({ length: Math.min(pdfProgress.total - (pdfProgress.current - 1), MAX_IMAGES - images.length) }).map((_, i) => (
                      <Skeleton key={`skel-${i}`} className="h-24 w-full rounded-md" />
                    ))
                  }
                </div>
              ) : null}
              {/* Fix 4: banner persistente pagine scartate */}
              {pdfDroppedInfo && (
                <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/20 p-2 text-xs flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span className="flex-1 text-amber-800 dark:text-amber-300">
                    <strong>{pdfDroppedInfo.fileName}</strong>: {t("importate {n}/{totale} pagine.", { n: pdfDroppedInfo.imported, totale: pdfDroppedInfo.total })}{" "}
                    {t("{n} pagina/e non importata/e (limite {max} totali).", { n: pdfDroppedInfo.dropped, max: MAX_IMAGES })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPdfDroppedInfo(null)}
                    className="text-amber-600 hover:text-amber-900"
                    aria-label={t("Chiudi avviso")}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              <div>
                <label className="text-xs text-muted-foreground">
                  {t("Note aggiuntive (opzionali)")}
                </label>
                <Textarea
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={t("Es. Cliente urgente, posa entro fine mese...")}
                  rows={2}
                />
              </div>
            </TabsContent>

            <TabsContent value="audio" className="space-y-3 pt-3">
              <p className="text-sm text-muted-foreground max-sm:hidden">
                {t("Registra fino a {minuti} minuti. Esempio: \"Cliente Mario Rossi al 339... vuole 2 finestre PVC bianche 1200×1400 e una portafinestra...\"", { minuti: MAX_AUDIO_SECONDS / 60 })}
              </p>
              <div className="border rounded-md p-6 text-center space-y-3 max-sm:p-4">
                {audioBlob && !isRecording ? (
                  <>
                    <Badge variant="outline" className="gap-1">
                      <Mic className="h-3 w-3" /> {(audioBlob.size / 1024).toFixed(1)} KB
                    </Badge>
                    {audioPreviewUrl && <audio controls src={audioPreviewUrl} className="w-full" />}
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setAudioBlob(null);
                        setRecordingSeconds(0);
                      }}
                    >
                      {t("Riregistra")}
                    </Button>
                  </>
                ) : isRecording ? (
                  <>
                    <div className="flex justify-center">
                      <IsolaRegistrazione
                        secondi={recordingSeconds}
                        massimo={MAX_AUDIO_SECONDS}
                        flusso={() => mediaRecorderRef.current?.stream}
                        onFerma={stopRecording}
                        onScarta={scartaRegistrazione}
                      />
                    </div>
                    {recordingSeconds >= MAX_AUDIO_SECONDS - 15 && (
                      <p className="text-xs font-medium text-amber-700">
                        {t("{n}s rimanenti", { n: MAX_AUDIO_SECONDS - recordingSeconds })}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    {/* Telefono: un microfono rotondo grande come nei vocali, con sotto
                        cosa dire (cliente, lavori, misure). */}
                    <Button size="lg" onClick={startRecording} className="max-sm:h-16 max-sm:w-16 max-sm:rounded-full max-sm:p-0" aria-label={t("Inizia registrazione")}>
                      <Mic className="h-5 w-5 mr-2 max-sm:mr-0 max-sm:!h-7 max-sm:!w-7" /> <span className="max-sm:hidden">{t("Inizia registrazione")}</span>
                    </Button>
                    <p className="text-xs text-muted-foreground sm:hidden">
                      {t("Tocca e di' cliente, lavori e misure · fino a {minuti} minuti", { minuti: MAX_AUDIO_SECONDS / 60 })}
                    </p>
                  </>
	                )}
	              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  {t("Note aggiuntive o contesto visita (opzionale)")}
                </label>
                <Textarea
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={t("Es. Cliente vuole consegna rapida, colore bianco opaco, posa al secondo piano...")}
                  rows={2}
                />
              </div>
	            </TabsContent>

            <TabsContent value="testo" className="space-y-3 pt-3">
              <p className="text-sm text-muted-foreground max-sm:hidden">
                {t("Scrivi tutto: dati cliente, prodotti, misure. L'AI estrae tutto in automatico.")}
              </p>
              <Textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={t("Esempio:\nCliente: Mario Rossi\nTelefono: 339 1234567\nIndirizzo: Via Roma 12, Milano\nP.IVA: 12345678901\n\nOrdine:\n- 2 finestre PVC bianche 1200x1400 a battente\n- 1 portafinestra 1500x2200 con maniglia oro\n- Posa inclusa\n")}
                rows={12}
                className="text-sm max-sm:h-52"
              />
            </TabsContent>

            {/* Telefono no: il settore lo rileva l'AI (resta «Auto»), si cambia dal computer. */}
            <div className="max-sm:hidden">
              <label className="text-xs text-muted-foreground">
                {t("Settore di lavoro (migliora il matching prodotti dal listino)")}
                {companyVertical?.vertical?.short_label && verticalKey === companyVertical.vertical_key ? (
                  <Badge variant="outline" className="ml-2 text-[10px] py-0">
                    {t("Auto: {settore}", { settore: companyVertical.vertical.short_label })}
                  </Badge>
                ) : null}
              </label>
              <Select value={verticalKey || "__auto__"} onValueChange={(v) => setVerticalKey(v === "__auto__" ? "" : v)}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder={t("Auto-rileva")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__auto__">{t("Auto-rileva")}</SelectItem>
                  {verticalOptions.map((v) => (
                    <SelectItem key={v.vertical_key} value={v.vertical_key}>
                      {v.display_name ?? v.short_label ?? v.vertical_key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t max-sm:pt-3">
              {/* Telefono no: c'è la X. */}
              <Button variant="ghost" onClick={() => onOpenChange(false)} className="max-sm:hidden">
                {t("Annulla")}
              </Button>
              <Button
                onClick={submitCapture}
                disabled={!companyId || phase !== "input" || pdfProcessing || preparandoFoto}
                className="max-sm:w-full"
              >
                <Sparkles className="h-4 w-4 mr-2" />
                {t("Estrai con AI")}
              </Button>
            </div>
          </Tabs>
        ) : phase === "processing" ? (
          <div className="py-8 space-y-4">
            <AIExtractionProgress mode={activeTab} />
            <p className="text-xs text-center text-muted-foreground">
              {progressMsg} · {t("Può richiedere 5-20 secondi a seconda della complessità.")}
            </p>
          </div>
        ) : phase === "review" && runId ? (
          <>
            {/* Barra azioni review: info + pulsante riprova estrazione */}
            <div className="flex items-center justify-between pb-2 mb-1 border-b">
              <span className="text-xs text-muted-foreground">
                {t("Verifica i dati estratti e correggi se necessario")}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-[11px] gap-1.5 text-muted-foreground hover:text-foreground"
                onClick={retryExtraction}
                title={t("Rielabora le stesse foto/audio con una nuova analisi AI")}
              >
                <RefreshCw className="h-3 w-3" />
                {t("Riprova estrazione")}
              </Button>
            </div>
            <CaptureReviewPanel
              runId={runId}
              onCancel={() => {
                // Torna a input ma NON cancella i file già caricati
                // (l'utente potrebbe voler ri-elaborare con gli stessi file)
                setPhase("input");
              }}
              onApplied={(quoteId) => {
                runSuccessRef.current = true;  // segna successo → no cleanup su close
                onQuoteCreated?.(quoteId);
                onOpenChange(false);
              }}
            />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
