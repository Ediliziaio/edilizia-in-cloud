import { BlobSource, Input, MP4, CanvasSink } from "mediabunny";
import { dimensioniCinema, type Taglio } from "@/lib/planimetrie/cinemaCasa";
import { mp4Casa } from "./mp4Casa";
export type Spezzone = { clip: Blob; prima?: Blob; dopo?: Blob };
export function dimensioniTour(formato: Taglio, q: "hd" | "full" | "uhd") {
  const d = dimensioniCinema(q, formato);
  return { ...d, fps: 24 };
}
export function ritaglio(w: number, h: number, l: number, a: number) {
  const k = Math.max(l / w, a / h);
  return [(l - w * k) / 2, (a - h * k) / 2, w * k, h * k] as const;
}
export async function montaTour(
  lista: Spezzone[],
  formato: Taglio,
  q: "hd" | "full" | "uhd",
  signal: AbortSignal,
  progresso: (n: number) => void,
) {
  if (!lista.length || lista.length > 5) throw Error("Scegli da una a cinque clip.");
  const { larghezza: w, altezza: h, fps } = dimensioniTour(formato, q);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Canvas non disponibile");
  ctx.imageSmoothingQuality = "high";
  const out = await mp4Casa(w, h, fps, lista.length * 7);
  if (!out) throw Error("Codifica MP4 non disponibile a questa risoluzione. Prova in HD.");
  function disegna(f: HTMLCanvasElement | OffscreenCanvas | ImageBitmap) {
    ctx!.drawImage(f, ...ritaglio(f.width, f.height, w, h));
  }
  try {
    for (const [i, s] of lista.entries()) {
      signal.throwIfAborted();
      const input = new Input({ source: new BlobSource(s.clip), formats: [MP4] });
      let prima: ImageBitmap | undefined, dopo: ImageBitmap | undefined;
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) throw Error("Clip MP4 non decodificabile");
        const start = await track.getFirstTimestamp();
        const durata = (await track.computeDuration()) - start;
        if (!Number.isFinite(durata) || durata < 0.5 || durata > 6)
          throw Error("Usa una clip MP4 di 5 secondi per stanza.");
        if (s.prima && s.dopo) {
          prima = await createImageBitmap(s.prima);
          dopo = await createImageBitmap(s.dopo);
          for (let j = 0; j < 48; j++) {
            signal.throwIfAborted();
            disegna(prima);
            const t = Math.max(0, Math.min(1, (j - 12) / 24));
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, w * t * t * (3 - 2 * t), h);
            ctx.clip();
            disegna(dopo);
            ctx.restore();
            await out.aggiungi(canvas, j === 0);
          }
        }
        const n = Math.round(Math.min(5, durata) * fps);
        const sink = new CanvasSink(track, { poolSize: 2 });
        let j = 0;
        for await (const f of sink.canvasesAtTimestamps(
          Array.from({ length: n }, (_, k) => start + k / fps),
        )) {
          signal.throwIfAborted();
          if (!f) throw Error("Fotogramma non leggibile");
          disegna(f.canvas);
          const fade = Math.min(1, (j + 1) / 7, (n - j) / 7);
          if (fade < 1 && (j >= 7 || !prima)) {
            ctx.fillStyle = "rgba(5,12,11," + (1 - fade) + ")";
            ctx.fillRect(0, 0, w, h);
          }
          await out.aggiungi(canvas, j === 0);
          if (++j % 6 === 0) progresso(Math.round(((i + j / n) * 100) / lista.length));
        }
        if (j !== n) throw Error("Clip incompleta");
      } finally {
        prima?.close();
        dopo?.close();
        input.dispose();
      }
    }
    return await out.completa();
  } finally {
    out.libera();
    canvas.width = canvas.height = 1;
  }
}
