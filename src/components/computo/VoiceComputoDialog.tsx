/**
 * VoiceComputoDialog — "Descrivi i lavori" (voce o testo) → voci di computo.
 *
 * Colma il gap dei wizard moduli (Ristrutturazione, Bagni, Tetti, …): la tab
 * Voce esisteva solo nel QuoteBuilder marketing, qui invece l'unico ingresso
 * AI era l'import di un file. Pipeline riusata al 100%:
 *   mic (MediaRecorder) → trascrizione-audio (Whisper) → testo editabile
 *   → ai-genera-preventivo-v2 → mapping sezioni→ComputoVoceLocal → review
 *   → onConfirmVoci(voci incluse) — stesso contratto di ComputoUploadModal,
 * quindi i wizard lo consumano senza modifiche al loro handleImportVoci.
 *
 * NB: le voci senza prezzo dal listino escono a €0 (l'AI non inventa prezzi):
 * la review qui dentro permette di correggerle prima dell'import.
 */
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { Textarea } from "@/components/ui/textarea";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sparkles,
  Mic,
  Loader2,
  AlertTriangle,
  Info,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatCurrency } from "@/lib/formatters";
import type { ComputoVoceLocal } from "@/types/computo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";

interface RigaGenerata {
  item_category?: string;
  nome?: string;
  descrizione?: string;
  quantita?: number;
  unita_misura?: string;
  unit_price?: number | null;
  tariffa_id?: string | null;
  article_template_id?: string | null;
  family_id?: string | null;
}

interface SezioneGenerata {
  nome: string;
  righe: RigaGenerata[];
}

/** Riga in revisione: la voce mappata + i campi editabili dall'utente. */
interface VoceReview {
  voce: ComputoVoceLocal;
  include: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stesso contratto di ComputoUploadModal: riceve le voci INCLUSE riviste. */
  onConfirmVoci: (voci: ComputoVoceLocal[]) => void;
  /** Contesto lavoro del modulo (es. "ristrutturazione") passato all'AI. */
  tipoLavoro?: string;
  confirmLabel?: string;
}

const MAX_RECORDING_SECONDS = 90;

function mapSezioniToVoci(sezioni: SezioneGenerata[], companyId: string): VoceReview[] {
  const out: VoceReview[] = [];
  let ordine = 0;
  for (const sez of sezioni) {
    for (const r of sez.righe) {
      // Note e subtotali non sono voci di computo.
      if (["nota", "subtotale", "sconto"].includes(r.item_category ?? "")) continue;
      const quantita = Number(r.quantita) || 1;
      const prezzo = typeof r.unit_price === "number" ? r.unit_price : 0;
      const descrizione = (r.nome || r.descrizione || "").trim();
      if (!descrizione) continue;
      ordine += 1;
      out.push({
        include: true,
        voce: {
          // Identità sintetica: queste voci non passano da computo_uploads.
          id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `voice-${ordine}`,
          computo_upload_id: "",
          company_id: companyId,
          capitolo_numero: null,
          capitolo_nome: sez.nome || "Generale",
          codice_voce: null,
          codice_prezzario: null,
          descrizione_breve: descrizione.slice(0, 100),
          descrizione_estesa: r.descrizione || descrizione,
          unita_misura: r.unita_misura || "cad",
          quantita,
          prezzo_unitario_computo: prezzo,
          importo_computo: Math.round(quantita * prezzo * 100) / 100,
          prezzo_unitario_impresa: null,
          ricarico_percentuale: null,
          sconto_percentuale: 0,
          importo_impresa: null,
          confidence: 0.8,
          warnings: prezzo === 0 ? ["Prezzo non trovato nel listino"] : null,
          ai_notes: null,
          is_included: true,
          is_modified: false,
          ordine,
          created_at: new Date().toISOString(),
          matched_template_id: r.article_template_id ?? null,
          matched_family_id: r.family_id ?? null,
          matched_tariffa_id: r.tariffa_id ?? null,
          matched_name: null,
          match_type: r.article_template_id || r.family_id || r.tariffa_id ? "vector" : "none",
          match_confidence: null,
          _prezzoImpresa: prezzo,
          _ricarico: 0,
          _importoImpresa: Math.round(quantita * prezzo * 100) / 100,
          _isIncluded: true,
        },
      });
    }
  }
  return out;
}

export function VoiceComputoDialog({
  open,
  onOpenChange,
  onConfirmVoci,
  tipoLavoro,
  confirmLabel,
}: Props) {
  const tr = useT();
  const companyId = useEffectiveCompanyId();

  const [fase, setFase] = useState<"input" | "review">("input");
  const [descrizione, setDescrizione] = useState("");
  const [generating, setGenerating] = useState(false);
  const [voci, setVoci] = useState<VoceReview[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Stop pulito su unmount/chiusura durante una registrazione.
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== "inactive") {
        try {
          mr.stream.getTracks().forEach((t) => t.stop());
          mr.stop();
        } catch {
          /* già fermo */
        }
      }
    };
  }, []);

  const reset = () => {
    setFase("input");
    setDescrizione("");
    setVoci([]);
    setGenerating(false);
    setIsRecording(false);
    setIsTranscribing(false);
    setRecordingSeconds(0);
  };

  const stopRecording = () => {
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") mr.stop();
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    setIsRecording(false);
  };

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

  const startRecording = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error(tr("Microfono non disponibile su questo browser. Scrivi la descrizione."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      // Fallback codec Safari/iOS (stesso ordine di AIQuotePanel).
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
          if (MediaRecorder.isTypeSupported(c)) {
            mimeType = c;
            break;
          }
        } catch {
          /* prova il prossimo */
        }
      }
      let mr: MediaRecorder;
      try {
        mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      } catch {
        mr = new MediaRecorder(stream);
      }
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        toast.error(tr("Errore registrazione. Scrivi la descrizione."));
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const effectiveMime = mr.mimeType || mimeType || "audio/webm";
        const ext = effectiveMime.includes("mp4") || effectiveMime.includes("aac")
          ? "m4a"
          : effectiveMime.includes("ogg")
            ? "ogg"
            : "webm";
        const blob = new Blob(chunksRef.current, { type: effectiveMime });
        if (blob.size === 0) {
          toast.warning(tr("Nessun audio registrato — controlla il microfono."));
          return;
        }
        setIsTranscribing(true);
        try {
          const fd = new FormData();
          fd.append("audio", blob, `audio.${ext}`);
          fd.append("language", "it");
          const { data, error } = await supabase.functions.invoke("trascrizione-audio", { body: fd });
          if (error || !data?.testo) {
            toast.error(tr("Trascrizione fallita. Riprova o scrivi la descrizione."));
            return;
          }
          // Append (non replace): l'utente può dettare a più riprese.
          setDescrizione((prev) => (prev.trim() ? `${prev.trim()}\n${data.testo}` : data.testo));
          toast.success(tr("Audio trascritto"));
        } finally {
          setIsTranscribing(false);
        }
      };
      mr.start(100);
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= MAX_RECORDING_SECONDS) {
            stopRecording();
            return s;
          }
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      const msg = testoGrezzoErrore(err);
      if (msg.includes("NotAllowed") || msg.includes("Permission")) {
        toast.error(tr("Permesso microfono negato. Scrivi la descrizione."));
      } else {
        toast.error(tr("Microfono non disponibile. Scrivi la descrizione."));
      }
    }
  };

  const genera = async () => {
    if (!companyId) {
      toast.error(tr("Azienda non caricata, riprova"));
      return;
    }
    if (descrizione.trim().length < 10) {
      toast.error(tr("Descrivi i lavori con qualche dettaglio in più"));
      return;
    }
    setGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("ai-genera-preventivo-v2", {
        body: {
          company_id: companyId,
          descrizione: descrizione.trim(),
          tipo_lavoro: tipoLavoro,
          input_mode: "voce",
        },
      });
      if (error) throw new Error(error.message);
      const sezioni: SezioneGenerata[] = data?.sezioni ?? [];
      const mapped = mapSezioniToVoci(sezioni, companyId);
      if (mapped.length === 0) {
        toast.error(tr("Nessuna voce generata: prova ad aggiungere dettagli (lavorazioni, quantità, misure)."));
        return;
      }
      setVoci(mapped);
      setFase("review");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tr("Generazione non riuscita, riprova"));
    } finally {
      setGenerating(false);
    }
  };

  const updateVoce = (idx: number, patch: Partial<Pick<ComputoVoceLocal, "quantita" | "prezzo_unitario_computo">>) => {
    setVoci((prev) =>
      prev.map((v, i) => {
        if (i !== idx) return v;
        const voce = { ...v.voce, ...patch };
        voce.importo_computo = Math.round(voce.quantita * voce.prezzo_unitario_computo * 100) / 100;
        voce._importoImpresa = voce.importo_computo;
        voce._prezzoImpresa = voce.prezzo_unitario_computo;
        return { ...v, voce };
      })
    );
  };

  const incluse = voci.filter((v) => v.include);
  const senzaPrezzo = incluse.filter((v) => v.voce.prezzo_unitario_computo === 0).length;
  const totale = incluse.reduce((s, v) => s + v.voce.importo_computo, 0);

  const conferma = () => {
    if (incluse.length === 0) {
      toast.error(tr("Seleziona almeno una voce"));
      return;
    }
    onConfirmVoci(incluse.map((v) => ({ ...v.voce, _isIncluded: true })));
    onOpenChange(false);
    reset();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && isRecording) scartaRegistrazione();
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {/* Telefono: titolo su una riga, la spiegazione la dà l'esempio nel campo. */}
            <span className="max-sm:hidden">{tr("Descrivi i lavori — l'AI compone il computo")}</span>
            <span className="sm:hidden">{tr("Descrivi i lavori")}</span>
          </DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {tr("Detta a voce o scrivi cosa c'è da fare: l'AI propone le voci, tu le rivedi e le aggiungi al computo.")}
          </DialogDescription>
        </DialogHeader>

        {fase === "input" && (
          <div className="space-y-3">
            <Textarea
              value={descrizione}
              onChange={(e) => setDescrizione(e.target.value)}
              placeholder={
                tr("Es. \"Rifacimento bagno 6 mq: demolizione pavimento e rivestimenti, nuovo massetto, posa gres 60x60, sostituzione sanitari e rubinetteria, tinteggiatura.\"")
              }
              rows={6}
              disabled={isRecording || isTranscribing}
            />
            <div className="flex items-center gap-2 flex-wrap">
              {isRecording ? (
                <IsolaRegistrazione
                  secondi={recordingSeconds}
                  massimo={MAX_RECORDING_SECONDS}
                  flusso={() => mediaRecorderRef.current?.stream}
                  onFerma={stopRecording}
                  onScarta={scartaRegistrazione}
                />
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={startRecording} disabled={isTranscribing || generating}>
                  {isTranscribing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> {tr("Trascrizione…")}
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4 mr-1.5" /> {tr("Detta a voce")}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {fase === "review" && (
          <div className="space-y-3">
            {senzaPrezzo > 0 && (
              <div className="flex gap-2 p-2.5 bg-sky-50 border border-sky-200 rounded text-xs text-sky-900">
                <Info className="h-4 w-4 mt-0.5 shrink-0" />
                <p>
                  {senzaPrezzo === 1
                    ? tr("1 voce è a €0 perché il listino non ha una tariffa corrispondente: inserisci il prezzo qui sotto prima di importare.")
                    : tr("{n} voci sono a €0 perché il listino non ha una tariffa corrispondente: inserisci il prezzo qui sotto prima di importare.", { n: senzaPrezzo })}
                </p>
              </div>
            )}
            <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
              {voci.map((v, i) => (
                <div
                  key={v.voce.id}
                  data-inclusa={v.include}
                  className={`flex items-start gap-2.5 p-2.5 border rounded-lg text-sm ${
                    v.include ? "bg-background" : "bg-muted/40 opacity-60"
                  }`}
                >
                  <Checkbox
                    checked={v.include}
                    onCheckedChange={(c) =>
                      setVoci((prev) => prev.map((x, xi) => (xi === i ? { ...x, include: c === true } : x)))
                    }
                    className="mt-0.5"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="font-medium leading-snug">{v.voce.descrizione_breve}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {v.voce.capitolo_nome}
                      {v.voce.prezzo_unitario_computo === 0 && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 text-allerta-600">
                          <AlertTriangle className="h-3 w-3" /> {tr("prezzo mancante")}
                        </span>
                      )}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        {tr("Q.tà")}
                        <span className="grid w-20 grid-cols-1">
                          <CampoDecimale
                            value={v.voce.quantita}
                            onCommit={(n) => updateVoce(i, { quantita: Math.max(0, n ?? 0) })}
                            className="h-7 text-xs text-right"
                          />
                        </span>
                        {v.voce.unita_misura}
                      </label>
                      <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        {tr("Prezzo €")}
                        <span className="grid w-24 grid-cols-1">
                          <CampoDecimale
                            value={v.voce.prezzo_unitario_computo}
                            onCommit={(n) => updateVoce(i, { prezzo_unitario_computo: Math.max(0, n ?? 0) })}
                            className="h-7 text-xs text-right"
                          />
                        </span>
                      </label>
                      <span className="ml-auto text-xs font-medium tabular-nums">
                        {formatCurrency(v.voce.importo_computo)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between items-center text-sm border-t pt-2">
              <span className="text-muted-foreground">
                {incluse.length} {incluse.length === 1 ? tr("voce selezionata") : tr("voci selezionate")}
              </span>
              <span className="font-semibold tabular-nums">{formatCurrency(totale)}</span>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          {fase === "review" && (
            <Button type="button" variant="ghost" onClick={() => setFase("input")} disabled={generating}>
              <ArrowLeft className="h-4 w-4 mr-1" /> {tr("Modifica descrizione")}
            </Button>
          )}
          {fase === "input" ? (
            <Button type="button" onClick={genera} disabled={generating || isRecording || isTranscribing}>
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> {tr("Generazione…")}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-1.5" /> {tr("Genera voci")}
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={incluse.length === 0}
              onClick={(e) => {
                // Un numero che non si legge qui varrebbe 0: ci si ferma su quello.
                const illeggibile = e.currentTarget.closest('[role="dialog"]')
                  ?.querySelector<HTMLElement>('[data-inclusa="true"] [aria-invalid="true"]');
                if (illeggibile) illeggibile.focus();
                else conferma();
              }}
            >
              {confirmLabel ?? tr("Aggiungi al computo")} ({incluse.length})
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
