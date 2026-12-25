import { formatDecimalIT } from "@/lib/parseDecimalIT";

/**
 * Un prezzo dentro al campo in cui si corregge: «1.250,00», «0,1234». Le quattro cifre sono quelle che
 * il database conserva. Si rimette nel campo quando se ne esce: se volevi 1,25 e hai scritto «1.250»,
 * lo vedi prima di mandare l'ordine.
 */
export const prezzoNelCampo = (n: number | null | undefined): string => formatDecimalIT(n, { maxDecimals: 4 });
