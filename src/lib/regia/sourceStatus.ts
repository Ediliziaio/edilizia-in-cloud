/** A missing/failed/denied read is never a measured zero. */
export type SourceStatus = "loading" | "ready" | "error" | "denied" | "partial";
export interface FonteRegia { status: SourceStatus; updatedAt: number | null }
export interface QuerySource { isPending: boolean; isFetching: boolean; isError: boolean; dataUpdatedAt: number; error: unknown }
export function fonteRegia(allowed: boolean, pendingIdentity: boolean, query: QuerySource, partial = false): FonteRegia {
  if (pendingIdentity) return { status: "loading", updatedAt: null };
  if (!allowed) return { status: "denied", updatedAt: null };
  if (query.isError) {
    const error = query.error as { code?: string; status?: number } | null;
    return { status: error?.code === "42501" || error?.status === 403 ? "denied" : "error", updatedAt: null };
  }
  if (query.isPending || query.isFetching || !query.dataUpdatedAt) return { status: "loading", updatedAt: null };
  return { status: partial ? "partial" : "ready", updatedAt: query.dataUpdatedAt };
}
export function fonteDisponibile(source: FonteRegia): boolean { return source.status === "ready" || source.status === "partial"; }
export function aggregaFonti(sources: FonteRegia[]): FonteRegia {
  const available = sources.filter(fonteDisponibile);
  if (sources.every(s => s.status === "ready")) return { status: "ready", updatedAt: Math.min(...sources.map(s => s.updatedAt!)) };
  if (available.length) return { status: "partial", updatedAt: Math.min(...available.map(s => s.updatedAt!)) };
  if (sources.some(s => s.status === "loading")) return { status: "loading", updatedAt: null };
  return { status: sources.every(s => s.status === "denied") ? "denied" : "error", updatedAt: null };
}
export function conteggioVerificato(count: number | null): number {
  if (!Number.isSafeInteger(count) || count === null || count < 0) throw new Error("Conteggio non verificato");
  return count;
}
