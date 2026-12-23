import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";

/**
 * Quantità scritta a mano in un campo: «1.250» vale milleduecentocinquanta, «62,5» sessantadue e mezzo;
 * null se è vuota, non si legge o non è positiva. I numeri che arrivano già col punto decimale (server,
 * lettura AI) passano da `leggiQuantitaMovimento`.
 */
export function quantitaScritta(testo: string): number | null {
  const n = numeroScritto(testo);
  return n !== null && n > 0 ? n : null;
}

/** Lo stesso dove anche lo zero ha un senso: inventario, prenotazioni, riordino, prezzi. */
export function quantitaScrittaOZero(testo: string): number | null {
  const n = numeroScritto(testo);
  return Number.isNaN(n) ? null : n;
}

/** Nessun troncamento, nessuna riduzione silenziosa della quantità richiesta. */
export function leggiQuantitaMovimento(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const quantity = Number(text);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : null;
}

export function erroreQuantitaMovimento(quantity: number | null, serialized: boolean, available?: number): string | null {
  if (quantity == null || !Number.isFinite(quantity) || quantity <= 0) return "Inserisci una quantità maggiore di zero.";
  if (serialized && !Number.isInteger(quantity)) return "Per gli articoli con seriale serve una quantità intera.";
  if (available !== undefined && quantity > available) return `Disponibili ${available.toLocaleString("it-IT", { useGrouping: true })}: riduci la quantità o verifica gli impegni.`;
  return null;
}

const quantitaIt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 20, useGrouping: true });
/** Solo presentazione: non arrotonda o converte la quantità inviata al servizio. */
export const formattaQuantitaMovimento = (value: number) => Number.isFinite(value) ? quantitaIt.format(value) : "—";

/** L’inventario e il riordino ammettono lo zero, ma mai stringhe parziali. */
export function leggiQuantitaNonNegativa(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Conversione esplicita per articoli a pezzi. Rifiuta prezzi non rappresentabili al centesimo. */
export function daConfezioni(numero: string, contenuto: string, prezzo: string) {
  const n = quantitaScritta(numero);
  const pezzi = quantitaScritta(contenuto);
  const costo = quantitaScrittaOZero(prezzo);
  if (!n || !pezzi || !Number.isSafeInteger(n) || !Number.isSafeInteger(pezzi) || !Number.isSafeInteger(n * pezzi)) return null;
  if (!prezzo.trim()) return { quantita: n * pezzi, prezzo: "" };
  if (costo == null) return null;
  const cent = Math.round(costo * 100);
  if (Math.abs(costo * 100 - cent) > 1e-6) return null;
  if (!Number.isSafeInteger(cent * n) || cent % pezzi !== 0) return null;
  return { quantita: n * pezzi, prezzo: testoDelNumero(cent / pezzi / 100) };
}

export function aumentoAcquisto(base: number | undefined, prezzo: string) {
  const attuale = quantitaScrittaOZero(prezzo);
  if (!base || base <= 0 || !Number.isFinite(base) || attuale == null || attuale <= base) return null;
  return Math.round((attuale - base) * 1000 / base) / 10;
}
