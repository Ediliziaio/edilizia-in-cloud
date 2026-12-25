/**
 * Il prezzo del preventivo scritto a mano nella fase Economia (vedi
 * components/preventivi/PrezzoPreventivoAMano.tsx): il numero scritto nel campo.
 * Vuoto, zero o non valido = nessun prezzo scritto, e si torna alla somma delle
 * righe. «15.000» vale quindicimila; si arrotonda al centesimo.
 */
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";

export function prezzoDaTesto(testo: string): number | null {
  const valore = parseDecimalITStrict(testo);
  if (!(valore > 0)) return null;
  const alCentesimo = Math.round(valore * 100) / 100;
  // «0,004» arrotonda a zero: non è un prezzo, e il vincolo quotes.prezzo_manuale > 0
  // rifiuterebbe il salvataggio di tutto il preventivo.
  return alCentesimo > 0 ? alCentesimo : null;
}
