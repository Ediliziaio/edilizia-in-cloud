import { creaWebm, estraiVp8 } from "@/lib/planimetrie/webmCasa";

/** I timestamp dipendono dalla regia, anche se la GPU impiega più di un secondo per fotogramma. */
export async function codificaCinema(
  width: number,
  height: number,
  fps: number,
  avanzata: boolean,
  durata: number,
) {
  const frame: ArrayBuffer[] = [];
  const chiavi = new Set<number>();
  let encoder: VideoEncoder | undefined, errore: Error | undefined;
  let numero = 0,
    peso = 0;
  const config: VideoEncoderConfig = {
    codec: "vp8",
    width,
    height,
    framerate: fps,
    latencyMode: "quality",
    bitrate: Math.round(Math.min(width * height * fps * 0.24, 1_600_000_000 / durata)),
  };
  if (
    avanzata &&
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    (await VideoEncoder.isConfigSupported(config).catch((): undefined => undefined))?.supported
  ) {
    encoder = new VideoEncoder({
      error: (e) => {
        errore = e;
      },
      output: (chunk) => {
        const dati = new ArrayBuffer(chunk.byteLength);
        chunk.copyTo(dati);
        if (chunk.type === "key") chiavi.add(frame.length);
        frame.push(dati);
        peso += dati.byteLength;
      },
    });
    encoder.configure(config);
  }
  if (!encoder && fps > 24)
    throw Error("Questo dispositivo non offre la codifica richiesta. Seleziona HD o Rapida.");
  return {
    async aggiungi(tela: HTMLCanvasElement, stacco: boolean) {
      if (errore) throw errore;
      if (peso > 240 * 1024 ** 2)
        throw Error("Limite di memoria raggiunto. Riduci la qualità o la durata.");
      if (encoder) {
        const f = new VideoFrame(tela, { timestamp: Math.round((numero * 1e6) / fps) });
        try {
          encoder.encode(f, { keyFrame: stacco || numero % fps === 0 });
        } finally {
          f.close();
        }
        if (encoder.encodeQueueSize >= 5) await encoder.flush();
        if (numero % 6 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      } else {
        const blob = await new Promise<Blob>((ok, ko) =>
          tela.toBlob((b) => (b ? ok(b) : ko(Error("Fotogramma non disponibile."))), "image/webp", 0.87),
        );
        const dati = estraiVp8(await blob.arrayBuffer());
        frame.push(dati);
        peso += dati.byteLength;
      }
      numero++;
    },
    async completa() {
      if (errore) throw errore;
      await encoder?.flush();
      if (errore) throw errore;
      if (frame.length !== numero) throw Error("Video incompleto. Prova con la qualità Rapida.");
      return creaWebm(frame, width, height, fps, encoder ? chiavi : undefined);
    },
    libera() {
      if (encoder && encoder.state !== "closed") encoder.close();
    },
  };
}
