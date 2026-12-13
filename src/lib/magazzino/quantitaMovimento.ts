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
  if (available !== undefined && quantity > available) return `Disponibili ${available.toLocaleString("it-IT")}: riduci la quantità o verifica gli impegni.`;
  return null;
}

const quantitaIt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 20 });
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
  const n = leggiQuantitaMovimento(numero);
  const pezzi = leggiQuantitaMovimento(contenuto);
  const costo = leggiQuantitaNonNegativa(prezzo);
  if (!n || !pezzi || !Number.isSafeInteger(n) || !Number.isSafeInteger(pezzi) || !Number.isSafeInteger(n * pezzi)) return null;
  if (!prezzo.trim()) return { quantita: n * pezzi, prezzo: "" };
  if (costo == null || !/^\d+([.,]\d{1,2})?$/.test(prezzo.trim())) return null;
  const cent = Math.round(costo * 100);
  if (!Number.isSafeInteger(cent * n) || cent % pezzi !== 0) return null;
  return { quantita: n * pezzi, prezzo: String(cent / pezzi / 100) };
}

export function aumentoAcquisto(base: number | undefined, prezzo: string) {
  const attuale = leggiQuantitaNonNegativa(prezzo);
  if (!base || base <= 0 || !Number.isFinite(base) || attuale == null || attuale <= base) return null;
  return Math.round((attuale - base) * 1000 / base) / 10;
}
