import { useEffect, useState } from "react";
import type { DettaglioGuida } from "@/lib/guide/archivio";

const LARGHEZZA = 1600;

/**
 * Le schermate dei passi, prese dal video stesso: un fotogramma per passo, uno dopo l'altro.
 * Non sono file a parte, quindi non possono restare indietro rispetto al video.
 */
export function useSchermate(url: string | undefined, momenti: DettaglioGuida["schermate"]) {
  const [prese, segna] = useState<{ url: string; foto: Record<number, string> }>();
  useEffect(() => {
    if (!url || !momenti?.length) return;
    let vivo = true;
    const foto: Record<number, string> = {};
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const aspetta = (evento: string) => new Promise<void>((si, no) => {
      video.addEventListener(evento, () => si(), { once: true });
      video.addEventListener("error", () => no(new Error("video")), { once: true });
    });
    void (async () => {
      const pronto = aspetta("loadeddata");
      video.src = url;
      await pronto;
      const tela = document.createElement("canvas");
      tela.width = Math.min(LARGHEZZA, video.videoWidth);
      tela.height = Math.round(tela.width * video.videoHeight / video.videoWidth);
      for (let i = 0; i < momenti.length && vivo; i++) {
        const momento = momenti[i];
        if (!momento || momento[0] < 0 || momento[0] >= video.duration) continue;
        const arrivato = aspetta("seeked");
        video.currentTime = momento[0];
        await arrivato;
        tela.getContext("2d")?.drawImage(video, 0, 0, tela.width, tela.height);
        foto[i] = tela.toDataURL("image/jpeg", 0.86);
        if (vivo) segna({ url, foto: { ...foto } });
      }
    })().catch(() => { /* senza schermate restano i passi scritti e il video */ });
    return () => { vivo = false; video.removeAttribute("src"); video.load?.(); };
  }, [url, momenti]);
  return prese && prese.url === url ? prese.foto : {};
}
