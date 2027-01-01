import { costiDelLavoro } from "@/lib/marginalita/fasceMargine";

/** Solo le tre colonne facoltative della tabella usano elenco_commesse_dettagli. */
export function servonoDettagliElenco(
  vista: "table" | "pipeline", telefono: boolean, colonne: ReadonlySet<string>, puoVedereCosti: boolean,
) {
  return vista === "table" && !telefono &&
    (colonne.has("salesperson") || colonne.has("supplier") || (puoVedereCosti && colonne.has("labor")));
}

/** Read every page: API row limits must never turn a page into a company total. */
export async function readAllOrderRows<T>(read: (from: number, to: number) => PromiseLike<{data: T[] | null; error: unknown}>, size = 500): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const {data, error} = await read(from, from + size - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < size) return rows;
  }
}

/** Limit embedded joins to explicit parent IDs, including unpaginated summaries.
 * Two requests at a time bound database load; every detail reader must repeat
 * its tenant/visibility filters. Missing rows may have been revoked meanwhile.
 */
export async function readOrderRowsById<T extends {id: string}>(
  readIds: (from: number, to: number) => PromiseLike<{data: {id: string}[] | null; error: unknown}>,
  readDetails: (ids: string[]) => PromiseLike<{data: T[] | null; error: unknown}>,
  signal?: AbortSignal,
): Promise<T[]> {
  const ids = (await readAllOrderRows(readIds)).map(row => row.id);
  return readOrderDetails(ids, readDetails, signal);
}

/** Condivide il limite di due letture tra pagine, esportazioni e riepiloghi. */
export async function readOrderDetails<T extends {id: string}>(
  selected: string[],
  readDetails: (ids: string[]) => PromiseLike<{data: T[] | null; error: unknown}>,
  signal?: AbortSignal,
): Promise<T[]> {
  const ids = [...new Set(selected)];
  const byId = new Map<string, T>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    signal?.throwIfAborted();
    const batches = [ids.slice(offset, offset + 50), ids.slice(offset + 50, offset + 100)].filter(batch => batch.length);
    await Promise.all(batches.map(async batch => {
      const {data, error} = await readDetails(batch);
      signal?.throwIfAborted();
      if (error) throw error;
      const requested = new Set(batch);
      for (const row of data ?? []) if (requested.has(row.id)) byId.set(row.id, row);
    }));
  }
  return ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
}

export interface OrderMarginRow {
  id: string | null;
  preventivo_totale: number | null;
  consuntivo: number | null;
  costo_provvigioni?: number | null;
  margine: number | null;
  margine_perc: number | null;
  /** Media delle fasi (0-100): la legge solo l'elenco commesse, gli altri non la chiedono. */
  percentuale_avanzamento?: number | null;
}
export type MarginKind = "negative_margin" | "low_margin" | "missing_costs" | "good";
export type OrderFocus = "all" | MarginKind | "missing_data";

export function orderMarginKind(row?: OrderMarginRow): MarginKind {
  if (!row || !Number.isFinite(row.preventivo_totale) || !Number.isFinite(row.consuntivo)
    || !Number.isFinite(row.margine) || !Number.isFinite(row.margine_perc)
    || Number(row.preventivo_totale) <= 0 || costiDelLavoro(row) <= 0) return "missing_costs";
  if (Number(row.margine) < 0) return "negative_margin";
  return Number(row.margine_perc) < 20 ? "low_margin" : "good";
}

export function orderMarginGroups(ids: string[], rows: OrderMarginRow[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const groups: Record<MarginKind, string[]> = {negative_margin: [], low_margin: [], missing_costs: [], good: []};
  for (const id of ids) groups[orderMarginKind(byId.get(id))].push(id);
  return groups;
}

export const ORDER_FOCUS_LABELS: Record<OrderFocus, string> = {
  all: "Tutte le commesse", negative_margin: "Margine negativo", low_margin: "Margine sotto il 20%",
  missing_costs: "Costi da completare", missing_data: "Dati da completare", good: "Margine almeno al 20%",
};
