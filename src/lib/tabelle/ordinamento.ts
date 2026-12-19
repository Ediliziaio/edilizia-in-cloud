/**
 * Ordinare un elenco cliccando la testa di una colonna (07/12/2026).
 *
 * Un clic ordina dal più piccolo, il secondo dal più grande, il terzo torna all'ordine di
 * serie. Nell'indirizzo si scrive «chiave» o «-chiave», così chi ricarica o condivide il link
 * ritrova l'elenco come l'aveva lasciato.
 */
export interface Ordinamento {
  chiave: string;
  crescente: boolean;
}

export function leggiOrdinamento(valore: string | null | undefined): Ordinamento | null {
  if (!valore) return null;
  const decrescente = valore.startsWith("-");
  const chiave = decrescente ? valore.slice(1) : valore;
  return chiave ? { chiave, crescente: !decrescente } : null;
}

export function scriviOrdinamento(o: Ordinamento | null): string {
  return o ? `${o.crescente ? "" : "-"}${o.chiave}` : "";
}

export function prossimoOrdinamento(attuale: Ordinamento | null, chiave: string): Ordinamento | null {
  if (!attuale || attuale.chiave !== chiave) return { chiave, crescente: true };
  if (attuale.crescente) return { chiave, crescente: false };
  return null;
}

export type ValoreOrdinabile = number | string | null | undefined;

/** I vuoti vanno sempre in fondo, in qualunque verso: chi ordina per prezzo vuole vedere i prezzi. */
export function confrontaValori(a: ValoreOrdinabile, b: ValoreOrdinabile, crescente: boolean): number {
  const vuotoA = a === null || a === undefined || a === "";
  const vuotoB = b === null || b === undefined || b === "";
  if (vuotoA || vuotoB) return vuotoA === vuotoB ? 0 : vuotoA ? 1 : -1;
  const esito = typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "it", { numeric: true, sensitivity: "base" });
  return crescente ? esito : -esito;
}

/** Ordina una copia; a parità resta l'ordine di partenza. */
export function ordinaPer<T>(righe: readonly T[], o: Ordinamento | null, valore: (riga: T, chiave: string) => ValoreOrdinabile): T[] {
  if (!o) return [...righe];
  return righe
    .map((riga, i) => ({ riga, i, v: valore(riga, o.chiave) }))
    .sort((x, y) => confrontaValori(x.v, y.v, o.crescente) || x.i - y.i)
    .map((x) => x.riga);
}
