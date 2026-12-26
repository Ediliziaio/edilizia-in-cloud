import {
  fetchAuthorizationFieldQuantities,
  fetchAuthorizationFieldSubphases,
  fetchAuthorizationFieldProgressSubphases,
  type FieldProgressCursor,
} from "@/lib/authorization/api";
import { sottofaseDaRiga, type Sottofase } from "@/lib/orders/sottofasi";

/** Rapportino and site detail share one projection and one invalidation key. */
export const chiaveSottofasiCommessa = (orderId: string | undefined) =>
  ["campo-sottofasi", "commessa", orderId] as const;

export async function leggiSottofasiCommessa(
  orderId: string,
): Promise<Sottofase[]> {
  return (await fetchAuthorizationFieldSubphases(orderId))
    .map(sottofaseDaRiga)
    .sort((a, b) => a.position - b.position);
}

export async function leggiQuantitaSottofasi(orderId: string) {
  const rows = await fetchAuthorizationFieldQuantities(orderId);
  return new Map(
    rows.map((row) => [
      row.subphase_id,
      {
        quantita: row.quantita,
        unita: row.unita,
      },
    ]),
  );
}

/** Load every child page of the phases actually shown by progress. A missing
 * continuation must not turn a phase with children into a manual close button. */
export async function leggiSottofasiAvanzamento(
  companyId: string,
  phaseIds: string[],
  signal?: AbortSignal,
): Promise<Sottofase[]> {
  const rows: Record<string, unknown>[] = [],
    seen = new Set<string>();
  const after = (left: FieldProgressCursor, right: FieldProgressCursor) =>
    left.position > right.position ||
    (left.position === right.position && left.id > right.id);
  const phases = [...new Set(phaseIds)];
  // Read shown parents in bounded batches, without a query for each row.
  for (let offset = 0; offset < phases.length; offset += 1000) {
    let cursor: FieldProgressCursor | null = null;
    do {
      const page = await fetchAuthorizationFieldProgressSubphases(
        companyId,
        phases.slice(offset, offset + 1000),
        cursor,
        signal,
      );
      if (cursor && !page.rows.length)
        throw new Error(
          "Elenco sottofasi non coerente. Riprova il caricamento.",
        );
      let previous = cursor;
      for (const row of page.rows) {
        const current = {
          id: row.id as string,
          position: row.position as number,
        };
        if (seen.has(current.id) || (previous && !after(current, previous)))
          throw new Error(
            "Elenco sottofasi non coerente. Riprova il caricamento.",
          );
        seen.add(current.id);
        rows.push(row);
        previous = current;
      }
      cursor = page.next;
    } while (cursor);
  }
  return rows.map(sottofaseDaRiga).sort((a, b) => a.position - b.position);
}
