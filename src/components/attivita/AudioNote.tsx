import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { TaskTranscript } from "./TaskTranscript";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Mic, Square } from "lucide-react";

function Media({ blob }: { blob: Blob }) {
  const tr = useTaskLanguage();
  const image = useRef<HTMLImageElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = image.current ?? audio.current;
    if (!element) return;
    const url = URL.createObjectURL(blob);
    element.src = url;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [blob]);
  return blob.type.startsWith("image/") ? (
    <img
      ref={image}
      alt={tr("Anteprima allegato")}
      className="max-h-64 max-w-full object-contain"
    />
  ) : (
    <audio
      ref={audio}
      controls
      className="h-10 w-full max-w-full"
      onLoadedMetadata={(e) => {
        // Le registrazioni del browser non dichiarano la durata: saltando in fondo la calcola, poi si torna all'inizio.
        const a = e.currentTarget;
        if (Number.isFinite(a.duration)) return;
        a.addEventListener("durationchange", () => { a.currentTime = 0; }, { once: true });
        a.currentTime = 1e7;
      }}
    />
  );
}
export function FilePreview({
  path,
  mime,
  delegate,
  canTranscribe,
}: {
  path: string;
  mime: string;
  delegate?: (text: string) => void;
  canTranscribe?: boolean;
}) {
  const tr = useTaskLanguage();
  const [blob, set] = useState<Blob>();
  const [busy, wait] = useState(false);
  if (
    !/^(image\/(png|jpe?g|gif|webp)|audio\/(ogg|webm|mp4|mpeg|wav))$/i.test(
      mime,
    )
  )
    return null;
  async function show() {
    if (blob) {
      set(undefined);
      return;
    }
    wait(true);
    try {
      const { data, error } = await supabase.storage
        .from("task-attachments")
        .download(path);
      if (error || !data) throw Error();
      set(new Blob([data], { type: mime }));
    } catch {
      toast.error(tr("Anteprima non disponibile"));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="min-w-0 max-w-full flex-1">
      <button
        type="button"
        className="text-xs text-primary"
        disabled={busy}
        onClick={show}
      >
        {blob ? tr("Chiudi") : tr("Anteprima")}
      </button>
      {blob && <Media blob={blob} />}
      {blob && canTranscribe && mime.startsWith("audio/") && (
        <TaskTranscript clip={blob} delegate={delegate} />
      )}
    </div>
  );
}
export function AudioNote({
  delegate,
  upload,
  busy,
  visible = true,
}: {
  delegate?: (text: string) => void;
  upload?: (files: File[]) => Promise<boolean | undefined>;
  busy: boolean;
  /** Cambiando sezione la registrazione si ferma, ma la nota resta pronta da allegare. */
  visible?: boolean;
}) {
  const tr = useTaskLanguage();
  const { isImpersonating, profile, effectiveCompany } = useAuth();
  const [auto, setAuto] = useState(false);
  const recording = useRef<MediaRecorder | undefined>(undefined),
    alive = useRef(true);
  const [clip, set] = useState<File>(),
    [state, change] = useState("idle");
  const timeout = useRef<number | undefined>(undefined);
  const [seconds, setSeconds] = useState(0);
  function stop(discard: boolean) {
    window.clearTimeout(timeout.current);
    const r = recording.current;
    if (r) {
      if (discard) r.onstop = null;
      if (r.state !== "inactive") r.stop();
      r.stream.getTracks().forEach((t) => t.stop());
      recording.current = undefined;
    }
    if (alive.current) change("idle");
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop(true);
    };
  }, []);
  useEffect(() => {
    if (state !== "recording") return;
    const from = Date.now();
    const tick = window.setInterval(() => setSeconds(Math.min(120, Math.floor((Date.now() - from) / 1000))), 250);
    return () => window.clearInterval(tick);
  }, [state]);
  useEffect(() => {
    if (!visible && recording.current) stop(false);
  }, [visible]);
  async function start() {
    change("asking");
    setSeconds(0);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream);
      recording.current = r;
      const parts: Blob[] = [];
      r.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      r.onerror = () => {
        stop(true);
        toast.error(tr("Registrazione interrotta"));
      };
      r.onstop = () => {
        if (!alive.current) return;
        if (recording.current === r) stop(false);
        const type = r.mimeType.split(";")[0];
        if (
          !parts.length ||
          !["audio/webm", "audio/ogg", "audio/mp4"].includes(type)
        ) {
          toast.error(tr("Audio non disponibile"));
          return;
        }
        set(
          new File(parts, tr("Nota vocale") + " " + new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(", ", " ").replace(/\//g, "-").replace(":", ".") + "." + type.split("/")[1], {
            type,
          }),
        );
      };
      r.start();
      change("recording");
      timeout.current = window.setTimeout(() => stop(false), 120000);
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      stop(true);
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      if (alive.current) toast.error(tr(denied ? "Microfono bloccato: consentilo nelle impostazioni del browser e riprova." : "Microfono non disponibile"));
    }
  }
  if (
    typeof MediaRecorder === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  )
    return null;
  return (
    <fieldset
      disabled={busy || state === "asking"}
      data-nota-vocale={clip || state === "recording" ? "" : undefined}
      className="mb-2 flex min-w-0 flex-wrap items-center gap-2 text-xs [&_button]:inline-flex [&_button]:min-h-8 [&_button]:items-center [&_button]:gap-1.5 [&_button]:rounded-lg [&_button]:border [&_button]:px-3 [&_button]:font-medium [&_button:hover]:bg-muted [&_button:disabled]:opacity-50"
    >
      {clip ? (
        <>
          <Media blob={clip} />
          <TaskTranscript clip={clip} auto={auto} delegate={delegate} />
          {upload&&<button
            type="button"
            className="border-primary/40 text-primary"
            onClick={async () => {
              if (await upload([clip])) set(undefined);
            }}
          >
            {tr("Allega nota")}
          </button>}
          <button type="button" onClick={() => set(undefined)}>
            {tr("Scarta")}
          </button>
        </>
      ) : state === "recording" ? (
        <>
          <span className="flex items-center gap-2 font-medium tabular-nums" role="timer" aria-label={tr("Registrazione in corso")}>
            <span aria-hidden className="size-2.5 rounded-full bg-destructive motion-safe:animate-pulse" />
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            <span className="font-normal text-muted-foreground">/ 2:00</span>
          </span>
          <button
            type="button"
            className="border-destructive/40 text-destructive"
            onClick={() => stop(false)}
          >
            <Square aria-hidden size={12} fill="currentColor" />
            {tr("Ferma registrazione")}
          </button>
          <button type="button" onClick={() => stop(true)}>
            {tr("Scarta")}
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={start}>
            <Mic aria-hidden size={14} />
            {tr("Registra nota vocale · max 2 min")}
          </button>
          {!isImpersonating &&
            profile?.company_id &&
            profile.company_id === effectiveCompany?.id && (
              <label className="flex min-h-8 cursor-pointer items-center gap-2 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(e) => setAuto(e.target.checked)}
                />
                {tr("Trascrizione automatica · usa crediti")}
              </label>
            )}
        </>
      )}
    </fieldset>
  );
}
