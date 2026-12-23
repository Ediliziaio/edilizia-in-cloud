import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useAuth } from "@/contexts/AuthContext";

async function transcript(clip: Blob, signal: AbortSignal) {
  const body = new FormData();
  const ext = clip.type.includes("mp4")
    ? "m4a"
    : clip.type.split("/")[1]?.split(";")[0] || "webm";
  body.append("audio", clip, "nota." + ext);
  const { data, error } = await supabase.functions.invoke<{ text?: string }>(
    "silvio-transcribe-audio",
    { body, signal },
  );
  if (error || !data?.text?.trim()) throw Error();
  return data.text.trim();
}
export function TaskTranscript({
  clip,
  auto = false,
  delegate,
}: {
  clip: Blob;
  auto?: boolean;
  delegate?: (text: string) => void;
}) {
  const { isImpersonating, profile, effectiveCompany } = useAuth();
  const t = useT();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "pending" | "failed" | "ready">(
    "idle",
  );
  const ref = useRef<AbortController | null>(null);
  const allowed =
    !isImpersonating &&
    !!profile?.company_id &&
    profile.company_id === effectiveCompany?.id;
  async function start(blob: Blob) {
    if (ref.current) return;
    const ctrl = new AbortController();
    ref.current = ctrl;
    setStatus("pending");
    try {
      const result = await transcript(blob, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setText(result);
        setStatus("ready");
      }
    } catch {
      if (!ctrl.signal.aborted) setStatus("failed");
    } finally {
      if (ref.current === ctrl) ref.current = null;
    }
  }
  useEffect(() => {
    let active = true;
    if (auto && allowed)
      queueMicrotask(() => {
        if (active) void start(clip);
      });
    return () => {
      active = false;
      ref.current?.abort();
      ref.current = null;
    };
  }, [clip, auto, allowed]);
  if (!allowed) return null;
  return (
    <div className="w-full space-y-2">
      {status === "ready" ? (
        <>
          <textarea
            className="block w-full rounded-lg border bg-background p-2 text-sm"
            rows={3}
            aria-label={t("Trascrizione")}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(text).then(() => toast.success(t("Testo copiato")), () => toast.error(t("Copia non riuscita")))}
          >
            {t("Copia")}
          </button>
          {delegate && (
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => delegate(text)}
            >
              {t("Delega")}
            </button>
          )}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={status === "pending"}
            onClick={() => void start(clip)}
          >
            {t(
              status === "pending"
                ? "Trascrizione in corso…"
                : "Trascrivi con Silvio · usa crediti",
            )}
          </button>
          {status === "failed" && (
            <p role="alert" className="text-destructive">{t("Trascrizione non riuscita")}</p>
          )}
        </>
      )}
    </div>
  );
}
