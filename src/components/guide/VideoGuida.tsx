import { useCallback, useEffect, useState, type Ref } from "react";
import { supabase } from "@/integrations/supabase/client";

/** L'indirizzo a tempo del video: uno solo per il lettore e per le schermate. */
export function useIndirizzoVideo(file?: string) {
  const [esito, segna] = useState<{ file: string; url?: string }>();
  const [tentativo, ritenta] = useState(0);
  useEffect(() => {
    if (!file) return;
    let vivo = true;
    supabase.functions.invoke<{ url?: string }>("video-guida", { body: { file } }).then(
      ({ data, error }) => vivo && segna({ file, url: error ? undefined : data?.url }),
      () => vivo && segna({ file }),
    );
    return () => { vivo = false; };
  }, [file, tentativo]);
  const riprova = useCallback(() => { segna(undefined); ritenta(n => n + 1); }, []);
  const suo = esito?.file === file ? esito : undefined;
  const erroreLettore = useCallback(() => {
    segna(attuale => attuale?.url && attuale === suo ? { file: attuale.file } : attuale);
  }, [suo]);
  return { url: suo?.url, errore: !!suo && !suo.url, riprova, erroreLettore };
}

/** Il video si vede subito, fermo: parte solo se si preme, e prima di allora scarica solo l'inizio. */
export function VideoGuida({ url, errore, riprova, erroreLettore, titolo, lettore }: { url?: string; errore: boolean; riprova: () => void; erroreLettore: () => void; titolo: string; lettore?: Ref<HTMLVideoElement> }) {
  if (url) {
    return <video ref={lettore} onError={erroreLettore} className="aspect-[16/10] max-h-[68dvh] w-full rounded-xl border object-contain shadow-sm bg-neutral-900" controls playsInline preload="metadata" crossOrigin="anonymous"
      src={url + "#t=0.1"} aria-label={`Video: ${titolo}`} />;
  }
  return (
    <div className="flex aspect-[16/10] w-full items-center justify-center rounded-lg border bg-muted text-sm">
      {errore ? <p role="alert">Il video non si è aperto. <button type="button" className="underline" onClick={riprova}>Riprova</button></p>
        : <p role="status">Apro il video…</p>}
    </div>
  );
}
