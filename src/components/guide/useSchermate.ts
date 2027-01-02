import { useEffect, useState } from "react";
import type { DettaglioGuida } from "@/lib/guide/archivio";

type Momenti = DettaglioGuida["schermate"];
type Foto = Record<number, string>;

function attendi(video: HTMLVideoElement, evento: string, segnale: AbortSignal) {
  return new Promise<void>((ok, no) => {
    const scadenza = setTimeout(errore, 15000);
    function pulisci() {
      clearTimeout(scadenza);
      video.removeEventListener(evento, pronto);
      video.removeEventListener("error", errore);
      segnale.removeEventListener("abort", errore);
    }
    function pronto() { pulisci(); ok(); }
    function errore() { pulisci(); no(new Error("Fotogramma non disponibile")); }
    video.addEventListener(evento, pronto);
    video.addEventListener("error", errore);
    segnale.addEventListener("abort", errore);
  });
}

// Un lettore separato per non interrompere il video durante l'estrazione.
export function useSchermate(url: string | undefined, momenti: Momenti, file?: string) {
  const [prese, segna] = useState<{ url: string; momenti: Momenti; foto: Foto; errore: boolean }>();
  const [tentativo, ripeti] = useState(0);
  useEffect(() => {
    if (!url || !momenti?.some(Boolean)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const foto: Foto = {};
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    async function estrai(indirizzo: string, tempi: NonNullable<Momenti>) {
      const pronto = attendi(video, "loadeddata", signal);
      video.src = indirizzo;
      await pronto;
      const tela = document.createElement("canvas");
      // In questa registrazione il gestionale occupa solo il riquadro in alto
      // a sinistra. Il resto è la cornice nera con i sottotitoli del video.
      const quota = file === "guide/1408-gara-dati-procedura-nitido.mp4" ? 0.625 : 1;
      const larghezza = video.videoWidth * quota;
      const altezza = video.videoHeight * quota;
      tela.width = Math.min(1600, larghezza);
      tela.height = Math.round(tela.width * video.videoHeight / video.videoWidth);
      const contesto = tela.getContext("2d");
      if (!contesto || !tela.width || !tela.height) throw new Error("Immagine non disponibile");
      let errore = false;
      for (const [i, momento] of tempi.entries()) {
        if (signal.aborted || !momento) continue;
        const secondo = momento[0];
        if (!Number.isFinite(secondo) || secondo < 0 || secondo >= video.duration) { errore = true; continue; }
        if (video.currentTime !== secondo) {
          const arrivato = attendi(video, "seeked", signal);
          video.currentTime = secondo;
          await arrivato;
        }
        if (signal.aborted) return;
        contesto.drawImage(video, 0, 0, larghezza, altezza, 0, 0, tela.width, tela.height);
        foto[i] = tela.toDataURL("image/jpeg", 0.86);
        segna({ url: indirizzo, momenti: tempi, foto: { ...foto }, errore: false });
      }
      if (errore) segna({ url: indirizzo, momenti: tempi, foto, errore });
    }
    void estrai(url, momenti).catch(() => {
      if (!signal.aborted) segna({ url, momenti, foto, errore: true });
    }).finally(() => { video.removeAttribute("src"); video.load?.(); });
    return () => controller.abort();
  }, [url, momenti, tentativo, file]);
  const stato = prese && prese.url === url && prese.momenti === momenti ? prese : undefined;
  return { foto: stato?.foto ?? {}, errore: stato?.errore, riprova: () => { segna(undefined); ripeti(n => n+1); } };
}
