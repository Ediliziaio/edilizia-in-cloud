// Unità in affitto (docs/piano-nuovi-tipi-di-commessa.md, tappa 7): chi costruisce per affittare guarda canone e scadenza, non il listino.
import { NOMI_STATO, type UnitaGenerale } from "./unita.ts";

export interface AffittoUnita {
  inquilino: string | null;
  /** Al mese; null = chi guarda non vede gli importi. */
  canone: number | null;
  dal: string | null;
  scadenza: string | null;
}

export const GIORNI_AFFITTO = 90;

export function leggiAffitti(v: unknown): Map<string, AffittoUnita> {
  const testo = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
  return new Map((Array.isArray(v) ? v : []).filter((r) => r && typeof r.order_id === "string").map((r) => [r.order_id as string, {
    inquilino: testo(r.inquilino), canone: r.canone === null || r.canone === undefined ? null : Number(r.canone), dal: testo(r.dal), scadenza: testo(r.scadenza),
  }]));
}

export const conAffitti = (unita: UnitaGenerale[], affitti: ReadonlyMap<string, AffittoUnita>): UnitaGenerale[] =>
  affitti.size ? unita.map((u) => (affitti.has(u.orderId) ? { ...u, affitto: affitti.get(u.orderId) } : u)) : unita;

/** In affitto invece che in vendita: una volta prenotata o venduta conta la vendita. */
export const inAffitto = (u: Pick<UnitaGenerale, "affitto" | "stato" | "divisaIl">): boolean => !!u.affitto && u.stato === "libera" && !u.divisaIl;
export const nomeStatoUnita = (u: Pick<UnitaGenerale, "affitto" | "stato" | "divisaIl">): string => (inAffitto(u) ? "In affitto" : NOMI_STATO[u.stato].una);

/** Quanti giorni mancano alla scadenza, se è vicina o passata; altrimenti null. */
export function scadenzaVicina(a: AffittoUnita, oggi: string): number | null {
  if (!a.scadenza) return null;
  const giorni = Math.round((Date.parse(`${a.scadenza}T00:00:00Z`) - Date.parse(`${oggi}T00:00:00Z`)) / 86_400_000);
  return giorni <= GIORNI_AFFITTO ? giorni : null;
}
