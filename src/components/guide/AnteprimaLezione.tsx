import { useEffect, useState } from "react";
import type { Archivio, VoceArchivio } from "@/lib/guide/archivio";
import { useIndirizzoVideo } from "./VideoGuida";

export function AnteprimaLezione({ archivio, voce }: { archivio: Archivio; voce: VoceArchivio }) {
  const [file, cambia] = useState<string>();
  const [errore, nascondi] = useState(false);
  useEffect(() => {
    let attivo = true;
    archivio.dettaglio(voce).then(d => { if (attivo) cambia(d.video); }).catch(() => {});
    return () => { attivo = false; };
  }, [archivio, voce]);
  const { url } = useIndirizzoVideo(file);
  if (!url || errore) return null;
  return <video aria-hidden muted playsInline preload="metadata" onError={() => nascondi(true)}
    className="aspect-video w-full rounded-lg bg-muted object-contain" src={url + "#t=0.5"} />;
}
