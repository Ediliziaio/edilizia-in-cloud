import { useEffect, useRef, useState } from "react";
import { Download, Mic, Paperclip, Square } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

import { bucket, formats } from "./threadFiles";
export function ThreadFile({ path }: { path: string }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const { data, error } = await supabase.storage.from(bucket).download(path);
      if (error) throw error;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(data);
      const extension =
        ["jpg", "png", "webp", "pdf", "webm", "m4a", "ogg", "xlsx"][formats.indexOf(data.type.split(";")[0])] ??
        "bin";
      link.download =
        "allegato-" +
        (path
          .split("/")
          .at(-1)
          ?.slice(0, 8)
          .replace(/[^a-z0-9]/gi, "") ?? "file") +
        "." +
        extension;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      toast.error("Allegato non disponibile");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className="mt-2 flex items-center gap-1 text-xs font-medium underline"
      disabled={busy}
      onClick={download}
    >
      <Download size={15} /> Scarica allegato
    </button>
  );
}

export function ThreadUpload({
  onFile,
  onRecording,
}: {
  onFile: (file: File) => void;
  onRecording: (value: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(false);
  const [state, setState] = useState<"idle" | "starting" | "recording">("idle");
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  async function record() {
    if (recorder.current) {
      if (recorder.current.state === "recording") recorder.current.stop();
      return;
    }
    setState("starting");
    onRecording(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mic = new MediaRecorder(stream);
      recorder.current = mic;
      const chunks: Blob[] = [];
      mic.ondataavailable = (event) => chunks.push(event.data);
      mic.onstop = () => {
        clearTimeout(timer);
        mic.stream.getTracks().forEach((track) => track.stop());
        if (!active.current) return;
        recorder.current = null;
        const type = mic.mimeType.split(";")[0] || chunks[0]?.type.split(";")[0] || "audio/webm";
        onFile(new File(chunks, "Vocale." + (type === "audio/mp4" ? "m4a" : type.split("/")[1]), { type }));
        setState("idle");
        onRecording(false);
      };
      mic.start();
      const timer = setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 120000);
      setState("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      recorder.current = null;
      if (active.current) {
        setState("idle");
        onRecording(false);
        toast.error("Microfono non disponibile");
      }
    }
  }
  return (
    <>
      <input
        type="file"
        hidden
        ref={input}
        accept={formats.join(",")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
      <button
        className="p-2"
        type="button"
        aria-label="Allega file"
        disabled={state !== "idle"}
        onClick={() => input.current?.click()}
      >
        <Paperclip size={17} />
      </button>
      {typeof MediaRecorder !== "undefined" && (
        <button
          className="flex items-center gap-1 p-2"
          type="button"
          disabled={state === "starting"}
          aria-label={state === "recording" ? "Ferma registrazione" : "Registra vocale"}
          onClick={record}
        >
          {state === "recording" ? (
            <>
              <Square size={16} className="text-red-600" /> Ferma
            </>
          ) : (
            <Mic size={17} />
          )}
        </button>
      )}
    </>
  );
}
