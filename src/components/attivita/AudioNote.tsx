import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

function Media({ blob }: { blob: Blob }) {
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
      alt="Anteprima allegato"
      className="max-h-64 max-w-full object-contain"
    />
  ) : (
    <audio ref={audio} controls className="max-w-full" />
  );
}
export function FilePreview({ path, mime }: { path: string; mime: string }) {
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
      toast.error("Anteprima non disponibile");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="max-w-[50%]">
      <button
        type="button"
        className="text-xs text-blue-700"
        disabled={busy}
        onClick={show}
      >
        {blob ? "Chiudi" : "Anteprima"}
      </button>
      {blob && <Media blob={blob} />}
    </div>
  );
}
export function AudioNote({
  upload,
  busy,
}: {
  upload: (files: File[]) => Promise<boolean | undefined>;
  busy: boolean;
}) {
  const recording = useRef<MediaRecorder | undefined>(undefined),
    alive = useRef(true);
  const [clip, set] = useState<File>(),
    [state, change] = useState("idle");
  const timeout = useRef<number | undefined>(undefined);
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
  async function start() {
    change("asking");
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
        toast.error("Registrazione interrotta");
      };
      r.onstop = () => {
        if (!alive.current) return;
        if (recording.current === r) stop(false);
        const type = r.mimeType.split(";")[0];
        if (
          !parts.length ||
          !["audio/webm", "audio/ogg", "audio/mp4"].includes(type)
        ) {
          toast.error("Audio non disponibile");
          return;
        }
        set(
          new File(parts, "Nota-" + Date.now() + "." + type.split("/")[1], {
            type,
          }),
        );
      };
      r.start();
      change("recording");
      timeout.current = window.setTimeout(() => stop(false), 120000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      stop(true);
      if (alive.current) toast.error("Microfono non disponibile");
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
      className="mb-2 flex flex-wrap items-center gap-2 text-xs [&_button]:rounded-lg [&_button]:border [&_button]:px-3 [&_button]:py-2"
    >
      {clip ? (
        <>
          <Media blob={clip} />
          <button
            type="button"
            onClick={async () => {
              if (await upload([clip])) set(undefined);
            }}
          >
            Allega nota
          </button>
          <button type="button" onClick={() => set(undefined)}>
            Scarta
          </button>
        </>
      ) : state === "recording" ? (
        <>
          <button
            type="button"
            className="text-red-700"
            onClick={() => stop(false)}
          >
            Ferma registrazione
          </button>
          <button type="button" onClick={() => stop(true)}>
            Scarta
          </button>
        </>
      ) : (
        <button type="button" onClick={start}>
          Registra nota vocale · max 2 min
        </button>
      )}
    </fieldset>
  );
}
