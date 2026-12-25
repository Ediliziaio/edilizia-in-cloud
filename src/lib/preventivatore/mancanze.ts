/**
 * Cosa manca al preventivo prima di mandarlo, e in quale passo si completa. Una regola sola per i dieci
 * preventivatori: la leggono i puntini rossi della barra, il menu dei passi e «Cosa manca» nel piede.
 */
import { righeSenzaPrezzo, type AnteprimaPreventivo } from "./anteprima";

export interface Mancanza {
  /** La chiave del passo in cui si completa. */
  passo: string;
  /** La frase in italiano, da tradurre a video con `valori`. */
  testo: string;
  valori?: Record<string, string | number>;
}

export function mancanzeDelPreventivo(
  anteprima: Pick<AnteprimaPreventivo, "gruppi" | "prezzoACorpo">,
  stato: { cliente: boolean; voci: boolean },
  passi: { cliente: string; voci: string },
): Mancanza[] {
  const elenco: Mancanza[] = [];
  if (!stato.cliente) elenco.push({ passo: passi.cliente, testo: "Manca il nome del cliente" });
  if (!stato.voci) elenco.push({ passo: passi.voci, testo: "Il preventivo è ancora senza voci" });
  else {
    const n = righeSenzaPrezzo(anteprima);
    if (n === 1) elenco.push({ passo: passi.voci, testo: "1 voce senza prezzo" });
    if (n > 1) elenco.push({ passo: passi.voci, testo: "{n} voci senza prezzo", valori: { n } });
  }
  return elenco;
}
