import { creaMiniatura } from "@/lib/commesse/miniatura";

const MAX = 15 * 1024 * 1024;
export const haAnteprimaPdf = (file: File) =>
  (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) && file.size > 0 && file.size <= MAX && typeof Worker !== "undefined";

const pronte = new WeakMap<File, Promise<Blob | null>>();
let coda: Promise<unknown> = Promise.resolve();

/** La prima pagina, una alla volta e calcolata una volta sola per file. `serve` salta quelle ormai fuori dallo schermo. */
export function anteprimaPdf(file: File, serve: () => boolean): Promise<Blob | null> {
  const fatta = pronte.get(file);
  if (fatta) return fatta;
  const lavoro = coda.then(() => {
    if (serve()) return creaMiniatura(file);
    pronte.delete(file);
    return null;
  });
  coda = lavoro.catch((): null => null);
  pronte.set(file, lavoro);
  return lavoro;
}
