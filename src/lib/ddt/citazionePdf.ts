import { testoDiConfronto } from "./evidenzeLettura";
import type { EvidenzaDocumento } from "./evidenzeLettura";

interface TestoPdf {
  str: string;
  width: number;
  height: number;
  transform: number[];
}
interface VistaPdf {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
}

/** Un'unica citazione esatta nel testo: il riquadro deriva dai caratteri PDF, non dall'AI. */
export function trovaCitazioneInElementi(items: readonly TestoPdf[], vista: VistaPdf, citazione: string): EvidenzaDocumento["riquadro"] | null {
  const cercata = testoDiConfronto(citazione);
  if (cercata.length < 3 || vista.width <= 0 || vista.height <= 0) return null;
  let testo = "";
  const blocchi = items.map(item => {
    const da = testo.length;
    const pezzo = testoDiConfronto(item.str);
    testo += pezzo + " ";
    return { item, da, a: da + pezzo.length };
  });
  const inizio = testo.indexOf(cercata);
  if (inizio < 0 || testo.indexOf(cercata, inizio + 1) >= 0) return null;
  const usati = blocchi.filter(b => b.a > inizio && b.da < inizio + cercata.length);
  const punti: number[][] = [];
  for (const { item } of usati) {
    const [a, b, c, d, x, y] = item.transform;
    const base = Math.hypot(a, b), alto = Math.hypot(c, d);
    if (![a, b, c, d, x, y, item.width, item.height].every(Number.isFinite) || !base || !alto) return null;
    const dx = item.width * a / base, dy = item.width * b / base;
    const hx = item.height * c / alto, hy = item.height * d / alto;
    punti.push(...[[x, y], [x + dx, y + dy], [x + hx, y + hy], [x + dx + hx, y + dy + hy]]
      .map(([px, py]) => vista.convertToViewportPoint(px, py)));
  }
  if (!punti.length) return null;
  const x = Math.max(0, Math.min(...punti.map(p => p[0])) / vista.width);
  const y = Math.max(0, Math.min(...punti.map(p => p[1])) / vista.height);
  const destra = Math.min(1, Math.max(...punti.map(p => p[0])) / vista.width);
  const basso = Math.min(1, Math.max(...punti.map(p => p[1])) / vista.height);
  return destra > x && basso > y ? [x, y, destra - x, basso - y] : null;
}

/** Verifica solo la pagina richiesta; annullamento e distruzione liberano il lettore. */
export async function trovaCitazionePdf(file: File, numero: number, citazione: string, signal?: AbortSignal): Promise<EvidenzaDocumento["riquadro"] | null> {
  signal?.throwIfAborted();
  const lib = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  if (typeof worker === "string" && !lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = worker;
  signal?.throwIfAborted();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: `${import.meta.env.BASE_URL}pdfjs-wasm/` });
  const annulla = () => { void task.destroy(); };
  signal?.addEventListener("abort", annulla, { once: true });
  try {
    const doc = await task.promise;
    signal?.throwIfAborted();
    if (!Number.isInteger(numero) || numero < 1 || numero > doc.numPages) return null;
    const pagina = await doc.getPage(numero);
    const testo = await pagina.getTextContent();
    signal?.throwIfAborted();
    return trovaCitazioneInElementi(testo.items.filter((i): i is TestoPdf & typeof i => "str" in i), pagina.getViewport({ scale: 1 }), citazione);
  } finally {
    signal?.removeEventListener("abort", annulla);
    await task.destroy();
  }
}
