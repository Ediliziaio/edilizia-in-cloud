/** L'errore del database quando il venduto delle fasi supera contratto e varianti (20291227100000). */
export interface LimiteVenduto { venduto: number; limite: number; eccedenza: number }

export const oltreContratto = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === "EC001";

/** Gli importi, se il database li ha mandati: chi non li vede riceve solo il messaggio. */
export function limiteDaErrore(e: unknown): LimiteVenduto | null {
  const testo = (e as { details?: unknown } | null)?.details;
  if (!oltreContratto(e) || typeof testo !== "string") return null;
  try {
    const d = JSON.parse(testo) as Record<string, unknown>;
    const r = { venduto: Number(d.venduto), limite: Number(d.limite), eccedenza: Number(d.eccedenza) };
    return Object.values(r).every(Number.isFinite) ? r : null;
  } catch {
    return null;
  }
}
