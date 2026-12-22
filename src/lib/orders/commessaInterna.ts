// src/lib/orders/commessaInterna.ts
// Commessa interna: un lavoro dell'azienda per sé stessa. Ha costi veri ma nessun ricavo, quindi non è
// né una vendita né una perdita: fuori da venduto, margini, incassi e classifiche.

export const TIPO_INTERNA = "interna";

export const eInterna = (o: { order_type?: string | null } | null | undefined): boolean => o?.order_type === TIPO_INTERNA;

/** Quanto resta, o di quanto si è andati oltre. Senza un previsto non c'è una quota. */
export function quotaSpesa(speso: number, previsto: number | null): { percento: number; resta: number; oltre: number } | null {
  if (previsto === null || !(previsto > 0)) return null;
  return { percento: Math.round((speso / previsto) * 100), resta: Math.max(0, previsto - speso), oltre: Math.max(0, speso - previsto) };
}
