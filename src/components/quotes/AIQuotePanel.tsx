import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { areaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { FogliCaricamento } from "@/components/shared/caricamento/FogliCaricamento";
import { useState, useRef, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { alleggerisciFoto } from "@/lib/commesse/riduciFoto";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Sparkles,
  Mic,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Plus,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Info,
  Package,
  Wrench,
  Truck,
  Trash2,
  Camera,
} from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { importoRiga } from "@/hooks/usePreventivoCosti";
import { captureVelocityEvent, captureVelocityError } from "@/lib/velocity/sentry";
import { leggiPreventivoAi, confermaPreventivoAi, riepilogoPreventivoAi, type SezionePreventivoAi, type SezionePreventivoAiConfermata } from "@/lib/preventivi/aiQuoteReview";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

interface Misura {
  label: string;
  valore: string;
  unita: "m" | "cm" | "mm";
}

interface AIQuotePanelProps {
  onRigheGenerate: (sezioni: SezionePreventivoAiConfermata[], richiestaId?: string) => void | Promise<void>;
  companyId: string;
  tipoLavoro?: string;
  pianoInstallazione?: number;
  /** Only honored in development; never redirects production API calls. */
  generazioneSimulata?: (body: Record<string, unknown>, signal: AbortSignal) => Promise<{ data: unknown; error: { message: string } | null }>;
}

const MAX_FOTO_COUNT = 5;
const MAX_FOTO_MB = 8;
const FOTO_MIME_PREFIX = "image/";

function categoryIcon(cat: string) {
  const map: Record<string, ReactNode> = {
    prodotto: <Package className="h-3 w-3" />,
    posa: <Wrench className="h-3 w-3" />,
    trasporto: <Truck className="h-3 w-3" />,
    smaltimento: <Trash2 className="h-3 w-3" />,
  };
  return map[cat] ?? <Package className="h-3 w-3" />;
}

function categoryColor(cat: string): string {
  const map: Record<string, string> = {
    prodotto: "bg-blue-100 text-blue-700",
    posa: "bg-green-100 text-green-700",
    trasporto: "bg-amber-100 text-amber-700",
    smaltimento: "bg-orange-100 text-orange-700",
    nolo: "bg-purple-100 text-purple-700",
    nota: "bg-gray-100 text-gray-600",
  };
  return map[cat] ?? "bg-gray-100 text-gray-700";
}

export default function AIQuotePanel(props: AIQuotePanelProps) {
  // Identity changes reset the whole session, with no effect-triggered state
  // cascade or chance to insert the previous company's pending proposal.
  return <AIQuotePanelSession key={props.companyId} {...props} />;
}

function AIQuotePanelSession({
  onRigheGenerate,
  companyId,
  tipoLavoro,
  pianoInstallazione,
  generazioneSimulata,
}: AIQuotePanelProps) {
  const tr = useT();
  const simulazione = import.meta.env.DEV && !!generazioneSimulata;
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"testo" | "voce" | "foto">("testo");
  const [descrizione, setDescrizione] = useState("");
  const [misure, setMisure] = useState<Misura[]>([]);
  const [stato, setStato] = useState<"idle" | "generando" | "risultato" | "errore">("idle");
  const isGenerating = stato === "generando";
  const [risultato, setRisultato] = useState<SezionePreventivoAi[] | null>(null);
  const [richiestaAi, setRichiestaAi] = useState<string>();
  const riepilogo = useMemo(() => riepilogoPreventivoAi(risultato ?? []), [risultato]);
  const [isInserting, setIsInserting] = useState(false);
  const insertingRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const [avvertenze, setAvvertenze] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [trascrizione, setTrascrizione] = useState("");
  // Foto input (upload foto schizzo/preventivo cartaceo)
  const [fotoFiles, setFotoFiles] = useState<File[]>([]);
  // Mentre le nuove foto si alleggeriscono non si genera: partirebbero quelle di prima.
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  const [fotoPreviewUrls, setFotoPreviewUrls] = useState<string[]>([]);
  const fotoPreviewRef = useRef<string[]>([]);
  useEffect(() => { fotoPreviewRef.current = fotoPreviewUrls; }, [fotoPreviewUrls]);
  const fotoInputRef = useRef<HTMLInputElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; requestRef.current?.abort(); requestRef.current = null; };
  }, []);

  const annullaGenerazione = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setStato("idle");
    toast.info(simulazione ? tr("Simulazione interrotta. Nessun costo e nessuna riga inserita.") : tr("Analisi interrotta. Nessuna riga inserita; un’elaborazione già avviata può avere un costo."));
  };

  const stopRecording = useCallback(() => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    if (mediaRecorderRef.current?.state !== "inactive") {
      mediaRecorderRef.current?.stop();
    }
    setIsRecording(false);
  }, []);

  /** Butta via la registrazione: il microfono si spegne e non parte nessuna trascrizione. */
  const scartaRegistrazione = () => {
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") {
      mr.onstop = null;
      mr.stop();
      mr.stream.getTracks().forEach((t) => t.stop());
    }
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    setIsRecording(false);
  };

  // Cleanup su unmount: evita che timer + MediaRecorder + microfono rimangano
  // attivi se il componente viene smontato durante una registrazione (es. utente
  // naviga via durante i 90s). Senza questo, si ha memory leak + indicatore
  // microfono browser che rimane acceso anche a preventivo chiuso.
  //
  // Emette anche un evento `preventivatore.ai.abandon` se lo stato NON è "idle"
  // al momento dello smontaggio: significa che l'utente ha avviato il wizard
  // e lo ha chiuso senza inserire le righe (proxy per churn rate UX).
  //
  // `statoRef` è usato per leggere lo stato corrente dentro il cleanup senza
  // avere `stato` nel dependency array (altrimenti il cleanup girerebbe ad
  // ogni cambio di stato, non solo su unmount).
  const statoRef = useRef(stato);
  useEffect(() => {
    statoRef.current = stato;
  }, [stato]);
  useEffect(() => {
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== "inactive") {
        try {
          mr.stream.getTracks().forEach((t) => t.stop());
          mr.stop();
        } catch {
          // no-op: defensive — se stop() fallisce è perché già fermato
        }
      }
      // P4 FIX: nullifica il ref per evitare memory leak se l'utente
      // riapre il panel subito dopo il cleanup (nuovo MediaRecorder
      // allocato senza ripulire il riferimento morto).
      mediaRecorderRef.current = null;
      if (statoRef.current !== "idle") {
        captureVelocityEvent("preventivatore.ai.abandon", {
          last_stato: statoRef.current,
        });
      }
    };
  }, []);

  const startRecording = async () => {
    if (simulazione) return; // Never call the paid transcription service in the lab.
    // FIX 16 (A7): MediaRecorder fallback robusto Safari/iOS — mp4/aac quando webm KO
    if (typeof MediaRecorder === "undefined") {
      toast.error(tr("Browser non supporta registrazione audio. Usa la modalità testo."));
      setActiveTab("testo");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error(tr("Microfono non disponibile (richiede HTTPS). Usa la modalità testo."));
      setActiveTab("testo");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!mountedRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4;codecs=mp4a.40.2",
        "audio/mp4",
        "audio/aac",
        "audio/ogg;codecs=opus",
        "audio/ogg",
      ];
      let mimeType = "";
      for (const c of candidates) {
        try {
          if (MediaRecorder.isTypeSupported(c)) { mimeType = c; break; }
        } catch { /* continue */ }
      }
      let mr: MediaRecorder;
      try {
        mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      } catch (constructErr) {
        captureVelocityError("preventivatore.ai.recorder_fallback", constructErr);
        mr = new MediaRecorder(stream);
      }
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onerror = (ev) => {
        captureVelocityError("preventivatore.ai.recorder_error", ev);
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        toast.error(tr("Errore registrazione. Usa la modalità testo."));
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!mountedRef.current) return;
        const effectiveMimeType = mr.mimeType || mimeType || "audio/webm";
        const ext = effectiveMimeType.includes("mp4") || effectiveMimeType.includes("aac")
          ? "m4a"
          : effectiveMimeType.includes("ogg")
            ? "ogg"
            : "webm";
        const blob = new Blob(chunksRef.current, { type: effectiveMimeType });
        if (blob.size === 0) {
          toast.warning(tr("Nessun audio registrato — controlla il microfono."));
          return;
        }
        const fd = new FormData();
        fd.append("audio", blob, `audio.${ext}`);
        fd.append("language", "it");
        const { data, error } = await supabase.functions.invoke("trascrizione-audio", { body: fd });
        if (error || !data?.testo) {
          toast.error(tr("Trascrizione fallita"));
          return;
        }
        setTrascrizione(data.testo);
        setDescrizione(data.testo);
        setActiveTab("testo");
        toast.success(tr("Audio trascritto!"));
      };
      mr.start(100);
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= 90) {
            stopRecording();
            return s;
          }
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      const msg = testoGrezzoErrore(err);
      if (msg.includes("NotAllowedError") || msg.includes("Permission")) {
        toast.error(tr("Permesso microfono negato. Usa la modalità testo."));
      } else if (msg.includes("NotFoundError")) {
        toast.error(tr("Nessun microfono rilevato. Usa la modalità testo."));
      } else {
        toast.error(tr("Microfono non disponibile: {errore}", { errore: msg.slice(0, 80) }));
      }
      setActiveTab("testo");
    }
  };

  const avviaGenerazione = async (prepara: () => Promise<Record<string, unknown>>, modo: "testo" | "voce" | "foto") => {
    // Ref, not just disabled state: two clicks in the same render make one call.
    if (requestRef.current || insertingRef.current) return;
    if (!companyId) {
      toast.error(tr("Azienda non caricata, riprova"));
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    const azienda = companyId;
    const attuale = () => requestRef.current === controller && !controller.signal.aborted && mountedRef.current;
    setStato("generando");
    const t0 = performance.now();
    captureVelocityEvent("preventivatore.ai.generate.start", {
      descrizione_len: descrizione.length,
      misure_count: misure.length,
      input_mode: modo,
      tipo_lavoro: tipoLavoro ?? null,
      piano_installazione: pianoInstallazione ?? null,
    });
    try {
      const body = await prepara();
      if (!attuale()) return;
      const requestBody = { ...body, company_id: azienda, input_mode: modo, tipo_lavoro: tipoLavoro, piano_installazione: pianoInstallazione };
      const { data, error } = import.meta.env.DEV && generazioneSimulata
        ? await generazioneSimulata(requestBody, controller.signal)
        : await supabase.functions.invoke("ai-genera-preventivo-v2", {
        body: requestBody,
        signal: controller.signal,
      });
      if (!attuale()) return;
      if (error) throw new Error(error.message);
      const { sezioni, avvertenze, note } = leggiPreventivoAi(data);
      setRisultato(sezioni);
      setRichiestaAi(typeof data === "object" && data && "ai_richiesta_id" in data
        && typeof data.ai_richiesta_id === "string" ? data.ai_richiesta_id : undefined);
      setAvvertenze(avvertenze);
      setNote(note);
      setStato("risultato");
      const righeCount = sezioni.reduce((s, sez) => s + sez.righe.length, 0);
      captureVelocityEvent("preventivatore.ai.generate.success", {
        latency_ms: Math.round(performance.now() - t0),
        sezioni_count: sezioni.length,
        righe_count: righeCount,
        avvertenze_count: avvertenze.length,
      });
    } catch (err: unknown) {
      if (!attuale()) return;
      const msg = err instanceof Error ? err.message : tr("Errore generazione");
      toast.error(msg);
      setStato("errore");
      captureVelocityEvent("preventivatore.ai.generate.error", {
        latency_ms: Math.round(performance.now() - t0),
        message: msg,
      });
      // Log anche come error per tracciamento in Sentry (se configurato)
      captureVelocityError("preventivatore.ai.generate", err, {
        company_id: companyId,
        descrizione_len: descrizione.length,
      });
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  };

  const genera = async () => {
    if (!descrizione.trim()) { toast.error(tr("Inserisci una descrizione")); return; }
    await avviaGenerazione(async () => ({
      descrizione,
      misure: misure.filter(m => m.valore.trim() !== "").map(m => {
        const valore = Number(m.valore.trim().replace(",", "."));
        if (!Number.isFinite(valore) || valore <= 0) throw new Error(tr("Valore misura non valido: \"{misura}\"", { misura: m.label || tr("senza etichetta") }));
        return { label: m.label, valore, unita: m.unita };
      }),
    }), activeTab === "voce" ? "voce" : "testo");
  };

  // MP-preventivi-v2: generazione da foto via AI vision.
  // Converte file in base64 e invoca ai-genera-preventivo-v2 con input_mode="foto".
  const generaDaFoto = async () => {
    if (fotoFiles.length === 0) {
      toast.error(tr("Carica almeno una foto"));
      return;
    }
    await avviaGenerazione(async () => {
      const fotoB64 = await Promise.all(
        fotoFiles.map(async (f) => {
          const buf = await f.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = "";
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          return {
            name: f.name,
            mime: f.type || "image/jpeg",
            data_base64: btoa(binary),
          };
        })
      );
      return { descrizione: descrizione || "", foto: fotoB64 };
    }, "foto");
  };

  const clearFotoPreviews = useCallback(() => {
    setFotoPreviewUrls((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return [];
    });
  }, []);

  useEffect(() => {
    return () => {
      fotoPreviewRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger asChild>
        <button className="w-full flex items-center justify-between p-4 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors tap-compact max-sm:px-3 max-sm:py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-600" />
            {/* Telefono: dice cosa fa (scrivi, detta o fotografa i lavori), senza «BETA». */}
            <span className="font-medium text-sm"><span className="max-sm:hidden">{tr("Genera con AI")}</span><span className="sm:hidden">{tr("Genera le righe con l'AI")}</span></span>
            <Badge variant="secondary" className="text-xs max-sm:hidden">BETA</Badge>
          </div>
          {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="border border-violet-200 border-t-0 rounded-b-lg p-4 space-y-4 max-sm:p-3 max-sm:space-y-3">

          {(stato === "idle" || stato === "errore") && (
            <Tabs value={activeTab} onValueChange={(v) => {
              // Cambiando scheda il registratore non si vede più: il microfono non resta acceso di nascosto.
              if (isRecording && v !== "voce") stopRecording();
              setActiveTab(v as "testo" | "voce" | "foto");
            }}>
              <TabsList className="w-full">
                <TabsTrigger value="testo" className="flex-1 tap-compact"><ChevronRight className="h-3.5 w-3.5 mr-1.5" />{tr("Testo")}</TabsTrigger>
                {!simulazione && <TabsTrigger value="voce" className="flex-1 tap-compact"><Mic className="h-3.5 w-3.5 mr-1.5" />{tr("Voce")}</TabsTrigger>}
                {!simulazione && <TabsTrigger value="foto" className="flex-1 tap-compact"><Camera className="h-3.5 w-3.5 mr-1.5" />{tr("Foto")}</TabsTrigger>}
              </TabsList>

              <TabsContent value="testo" className="space-y-3 mt-3">
                {simulazione && <p className="text-xs text-muted-foreground">{tr("Prova testuale con dati sintetici. Voce e foto non sono attive in questa simulazione.")}</p>}
                <Textarea
                  placeholder={tr("Es: Sostituzione 2 finestre PVC a 2 ante, circa 100×140cm, soggiorno piano terra...")}
                  value={descrizione}
                  onChange={(e) => setDescrizione(e.target.value)}
                  rows={4}
                />

                {/* Telefono no: le misure si scrivono nel testo («100×140cm»). */}
                <details className="max-sm:hidden">
                  <summary className="cursor-pointer text-sm text-muted-foreground">
                    + {tr("Aggiungi misure (opzionale)")}
                  </summary>
                  <div className="mt-2 space-y-2">
                    {misure.map((m, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <Input
                          placeholder={tr("Etichetta (es: larghezza finestra)")}
                          value={m.label}
                          onChange={(e) => {
                            const updated = [...misure];
                            updated[i] = { ...updated[i], label: e.target.value };
                            setMisure(updated);
                          }}
                          className="flex-1"
                        />
                        <Input
                          type="number"
                          placeholder={tr("Valore")}
                          value={m.valore}
                          onChange={(e) => {
                            const updated = [...misure];
                            updated[i] = { ...updated[i], valore: e.target.value };
                            setMisure(updated);
                          }}
                          className="w-24"
                        />
                        <Select
                          value={m.unita}
                          onValueChange={(v) => {
                            const updated = [...misure];
                            updated[i] = { ...updated[i], unita: v as "m" | "cm" | "mm" };
                            setMisure(updated);
                          }}
                        >
                          <SelectTrigger className="w-20">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="m">m</SelectItem>
                            <SelectItem value="cm">cm</SelectItem>
                            <SelectItem value="mm">mm</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button aria-label={tr("Rimuovi")}
                          variant="ghost"
                          size="icon"
                          onClick={() => setMisure(misure.filter((_, j) => j !== i))}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMisure([...misure, { label: "", valore: "", unita: "m" }])}
                    >
                      <Plus className="h-4 w-4 mr-1" /> {tr("Misura")}
                    </Button>
                  </div>
                </details>

                <Button
                  onClick={genera}
                  disabled={isGenerating || !descrizione.trim()}
                  className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                >
                  <Sparkles className="h-4 w-4 mr-2" /> {tr("Genera preventivo")} →
                </Button>
              </TabsContent>

              <TabsContent value="voce" className="mt-3">
                <div className="flex flex-col items-center gap-4 py-6 max-sm:py-3">
                  {isRecording ? (
                    <IsolaRegistrazione
                      secondi={recordingSeconds}
                      massimo={90}
                      flusso={() => mediaRecorderRef.current?.stream}
                      onFerma={stopRecording}
                      onScarta={scartaRegistrazione}
                    />
                  ) : (
                    <div className="text-center">
                      <button
                        type="button"
                        aria-label={tr("Inizia registrazione")}
                        onClick={startRecording}
                        className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-primary transition-colors hover:bg-primary/90"
                      >
                        <Mic className="h-8 w-8 text-white" />
                      </button>
                      <p className="mt-3 text-sm text-muted-foreground">
                        {tr("Inizia registrazione")}
                      </p>
                      <p className="text-xs text-muted-foreground">{tr("Max 90 secondi")}</p>
                    </div>
                  )}
                  {trascrizione && (
                    <div className="w-full bg-muted/50 rounded p-3 text-sm text-muted-foreground">
                      <p className="font-medium text-xs mb-1 text-foreground">{tr("Trascrizione:")}</p>
                      {trascrizione}
                    </div>
                  )}
                  {trascrizione && (
                    <Button
                      onClick={genera}
                      disabled={isGenerating}
                      className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                    >
                      <Sparkles className="h-4 w-4 mr-2" /> {tr("Genera preventivo")} →
                    </Button>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="foto" className="space-y-3 mt-3">
                {/* Telefono no: la spiegazione, l'area della foto dice già cosa fare. */}
                <div className="rounded-md bg-violet-50 border border-violet-200 p-3 text-xs text-violet-900 max-sm:hidden">
                  <p className="font-medium mb-1">{tr("Come funziona")}</p>
                  <p>
                    {tr("Scatta o carica fino a 5 foto: schizzo, preventivo cartaceo, foto del luogo, scheda tecnica prodotto. L'AI estrae prodotti/misure/quantità, le fa matchare col tuo listino e genera le righe del preventivo.")}
                  </p>
                </div>

                <input
                  ref={fotoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  disabled={preparandoFoto}
                  onChange={async (e) => {
                    const scelti = Array.from(e.target.files ?? []).slice(0, MAX_FOTO_COUNT);
                    e.target.value = "";
                    // Finestra chiusa senza scegliere: le foto già caricate restano.
                    if (scelti.length === 0) return;
                    // Le foto del telefono si alleggeriscono prima di controllare il peso.
                    setPreparandoFoto(true);
                    const files = await alleggerisciFoto(scelti).finally(() => setPreparandoFoto(false));
                    const valid = files.filter((f) => f.type.startsWith(FOTO_MIME_PREFIX) && f.size <= MAX_FOTO_MB * 1024 * 1024);
                    if (valid.length < files.length) {
                      toast.error(tr("Alcune foto sono state escluse (solo immagini, max {n}MB)", { n: MAX_FOTO_MB }));
                    }
                    clearFotoPreviews();
                    setFotoFiles(valid);
                    setFotoPreviewUrls(valid.map((f) => URL.createObjectURL(f)));
                  }}
                />

                {fotoFiles.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fotoInputRef.current?.click()}
                    className={areaCaricamento(false, "w-full p-6")}
                  >
                    <FogliCaricamento className="mx-auto mb-2" />
                    <p className="text-sm font-medium">{tr("Scatta o carica foto")}</p>
                    <p className="text-xs text-muted-foreground mt-1">{tr("Max {n} foto · max {mb}MB ciascuna", { n: MAX_FOTO_COUNT, mb: MAX_FOTO_MB })}</p>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                      {fotoPreviewUrls.map((url, i) => (
                        <div key={i} className="relative group rounded-md overflow-hidden border bg-muted">
                          <img loading="lazy" src={url} alt={tr("Foto {n}", { n: i + 1 })} className="w-full aspect-square object-cover" />
                          <button aria-label={tr("Rimuovi")}
                            type="button"
                            onClick={() => {
                              URL.revokeObjectURL(fotoPreviewUrls[i]);
                              setFotoFiles((prev) => prev.filter((_, idx) => idx !== i));
                              setFotoPreviewUrls((prev) => prev.filter((_, idx) => idx !== i));
                            }}
                            className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                      {fotoFiles.length < MAX_FOTO_COUNT && (
                        <button aria-label={tr("Aggiungi")}
                          type="button"
                          onClick={() => fotoInputRef.current?.click()}
                          className={casellaCaricamento("flex aspect-square items-center justify-center")}
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      )}
                    </div>
                    <Textarea
                      placeholder={tr("Nota aggiuntiva (opzionale): contesto, cliente, urgenze...")}
                      value={descrizione}
                      onChange={(e) => setDescrizione(e.target.value)}
                      rows={2}
                    />
                  </div>
                )}

                <Button
                  onClick={generaDaFoto}
                  disabled={fotoFiles.length === 0 || isGenerating || preparandoFoto}
                  className="w-full bg-violet-600 hover:bg-violet-700 text-white"
                >
                  <Sparkles className="h-4 w-4 mr-2" /> {tr("Estrai e genera preventivo")} →
                </Button>
              </TabsContent>
            </Tabs>
          )}

          {stato === "generando" && (
            <div className="space-y-3 py-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
                {simulazione ? tr("Preparazione delle lavorazioni simulate, senza consultare listini reali...") : tr("L’AI sta consultando il tuo listino e le tariffe...")}
              </div>
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-muted animate-pulse rounded" />
              ))}
              <Button type="button" variant="outline" onClick={annullaGenerazione}>{tr("Interrompi analisi")}</Button>
            </div>
          )}

          {stato === "risultato" && risultato && (
            <div className="space-y-4">
              {!riepilogo.completo && (
                <div role="status" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-medium">{tr("Completa i dati prima di inserire le righe")}</p>
                  <ul className="mt-1 list-disc pl-4">{riepilogo.mancanti.map((m, i) => <li key={i}>{m}</li>)}</ul>
                  <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { setStato("idle"); setRisultato(null); }}>{tr("Aggiungi dettagli alla richiesta")}</Button>
                </div>
              )}
              {avvertenze.length > 0 && (
                <div className="flex gap-2 p-3 bg-amber-50 border border-amber-200 rounded text-sm text-amber-800">
                  <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <ul className="list-disc pl-2 space-y-1">
                    {avvertenze.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Missing price is unknown, never a free item. */}
              {(() => {
                const senzaMatch = risultato
                  .flatMap((s) => s.righe)
                  .filter(
                    (r) =>
                      !r.article_template_id &&
                      !r.family_id &&
                      !r.tariffa_id &&
                      r.item_category !== "nota" && r.unit_price == null
                  ).length;
                if (senzaMatch === 0) return null;
                return (
                  <div className="flex gap-2 p-3 bg-sky-50 border border-sky-200 rounded text-sm text-sky-900">
                    <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                    <div className="space-y-1">
                      <p>
                        <span className="font-medium">
                          {senzaMatch === 1
                            ? tr("1 voce non ha un prezzo")
                            : tr("{n} voci non hanno un prezzo", { n: senzaMatch })}
                        </span>{" "}
                        {tr("perché nel tuo listino non c'è una tariffa o un prodotto corrispondente. Puoi scrivere il prezzo concordato qui sotto oppure completare il listino e rigenerare. Nessun prezzo è inventato.")}
                      </p>
                      <a
                        href="/azienda/impostazioni/listino"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sky-700 font-medium underline underline-offset-2"
                      >
                        {tr("Apri il listino")}
                      </a>
                    </div>
                  </div>
                );
              })()}

              {risultato.map((sez, si) => (
                <div key={si} className="space-y-2">
                  {risultato.length > 1 && (
                    <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      {sez.nome}
                    </h4>
                  )}
                  {sez.righe.map((r, ri) => (
                    <div
                      key={ri}
                      className={`flex flex-wrap items-start gap-3 p-2.5 border rounded text-sm ${
                        r.is_posa_di ? "ml-6 bg-muted/30" : "bg-white"
                      }`}
                    >
                      {r.is_posa_di && (
                        <span className="text-muted-foreground">└</span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium flex-shrink-0 ${categoryColor(r.item_category)}`}
                      >
                        {categoryIcon(r.item_category)}
                        {tr(r.item_category)}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{r.nome}</p>
                        {r.descrizione && (
                          <p className="text-xs text-muted-foreground truncate">{r.descrizione}</p>
                        )}
                      </div>
                      {r.item_category !== "nota" && <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="number" min="0.01" step="0.01"
                          aria-label={tr("Quantità di {voce}", { voce: r.nome })}
                          placeholder={tr("Quantità")} value={r.quantita ?? ""} disabled={isInserting}
                          className="w-24"
                          onChange={e => {
                            const value = e.target.value === "" ? null : Number(e.target.value);
                            setRisultato(prev => prev?.map((s, sectionIndex) => sectionIndex !== si ? s : { ...s, righe: s.righe.map((row, index) => index !== ri ? row : { ...row, quantita: value != null && Number.isFinite(value) && value > 0 ? value : null }) }) ?? null);
                          }}
                        />
                        <Input
                          aria-label={tr("Unità di {voce}", { voce: r.nome })} placeholder={tr("Unità")} className="w-20" disabled={isInserting} value={r.unita_misura}
                          onChange={e => {
                            const value = e.target.value;
                            setRisultato(prev => prev?.map((s, index) => index !== si ? s : { ...s, righe: s.righe.map((row, index) => index !== ri ? row : { ...row, unita_misura: value }) }) ?? null);
                          }}
                        />
                        {!r.article_template_id && !r.family_id && !r.tariffa_id && <label className="text-xs text-muted-foreground">
                          {tr("Prezzo unitario netto")}
                          <Input type="number" min="0" step="0.01" aria-label={tr("Prezzo netto di {voce}", { voce: r.nome })} placeholder={tr("Da definire")} value={r.unit_price ?? ""} className="w-28" disabled={isInserting}
                            onChange={e => {
                              const value = e.target.value === "" ? null : Number(e.target.value);
                              setRisultato(prev => prev?.map((s, index) => index !== si ? s : { ...s, righe: s.righe.map((row, index) => index !== ri ? row : { ...row, unit_price: value != null && Number.isFinite(value) && value >= 0 ? value : null }) }) ?? null);
                            }} />
                        </label>}
                        {r.unit_price != null && r.quantita != null ? (
                          <span className="text-sm font-medium">
                            {formatCurrency(importoRiga({ quantity: r.quantita, unit_price: r.unit_price }))}
                          </span>
                        ) : <span className="text-xs text-amber-700">{tr("Importo da completare")}</span>}
                        {(r.article_template_id || r.family_id) && (
                          <span className="text-xs px-1 py-0.5 bg-green-100 text-green-700 rounded flex items-center gap-0.5">
                            <CheckCircle2 className="h-3 w-3" /> {tr("Listino")}
                          </span>
                        )}
                        {r.tariffa_id && (
                          <span className="text-xs px-1 py-0.5 bg-blue-100 text-blue-700 rounded">
                            {tr("Tariffa")}
                          </span>
                        )}
                      </div>}
                    </div>
                  ))}
                </div>
              ))}

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t" aria-live="polite">
                <span className="text-sm text-muted-foreground">{riepilogo.completo ? tr("Stima netta, IVA esclusa:") : tr("Parziale valorizzato, IVA esclusa:")}</span>
                <span className="font-bold">{formatCurrency(riepilogo.totale)}</span>
              </div>
              <p className="text-xs text-muted-foreground">{simulazione ? tr("La conferma aggiorna solo questa prova locale. Prezzi, costi e IVA restano fittizi; nessun documento viene salvato o inviato.") : tr("All’inserimento, il preventivo verifica listino, costi e IVA. Nessun documento viene inviato.")}</p>

              {note && <p className="text-xs text-muted-foreground italic">{note}</p>}

              <div className="flex gap-2 pt-2">
                <Button
                  disabled={!riepilogo.completo || isInserting}
                  onClick={async () => {
                    if (insertingRef.current) return;
                    insertingRef.current = true;
                    setIsInserting(true);
                    try {
                    const confermate = confermaPreventivoAi(risultato);
                    const righeTot = risultato.flatMap((s) => s.righe);
                    if (richiestaAi) await onRigheGenerate(confermate, richiestaAi);
                    else await onRigheGenerate(confermate);
                    if (!mountedRef.current) return;
                    captureVelocityEvent("preventivatore.ai.insert", {
                      righe_count: righeTot.length,
                      sezioni_count: risultato.length,
                      totale_stimato: riepilogo.totale,
                    });
                    setStato("idle");
                    setRisultato(null);
                    setDescrizione("");
                    setIsOpen(false);
                    toast.success(
                      tr("{n} righe aggiunte al preventivo", { n: righeTot.length })
                    );
                    } catch {
                      if (mountedRef.current) toast.error(tr("Inserimento non completato. L’anteprima è conservata: verifica il listino e riprova."));
                    } finally {
                      insertingRef.current = false;
                      if (mountedRef.current) setIsInserting(false);
                    }
                  }}
                  className="flex-1 bg-violet-600 hover:bg-violet-700 text-white"
                >
                  {isInserting ? tr("Inserimento in corso…") : tr("Inserisci nel preventivo")}
                </Button>
                <Button
                  variant="outline"
                  disabled={isInserting}
                  onClick={() => {
                    captureVelocityEvent("preventivatore.ai.regenerate", {
                      descrizione_len: descrizione.length,
                    });
	                    setRisultato(null);
	                    if (activeTab === "foto" && fotoFiles.length > 0) {
	                      generaDaFoto();
	                    } else {
	                      genera();
	                    }
	                  }}
                  title={tr("Rigenera con la stessa descrizione")}
                >
                  <Sparkles className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  disabled={isInserting}
                  onClick={() => {
                    captureVelocityEvent("preventivatore.ai.discard", {
                      righe_count: risultato.flatMap((s) => s.righe).length,
                    });
                    setStato("idle");
                    setRisultato(null);
                  }}
                >
                  {tr("Scarta")}
                </Button>
              </div>
            </div>
          )}

        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
