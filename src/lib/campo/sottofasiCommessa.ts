import {
  fetchAuthorizationFieldQuantities,
  fetchAuthorizationFieldSubphases,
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
