export interface RiepilogoOcrPsc {
  id: string;
  stato: "in_coda" | "in_lettura" | "pronta" | "parziale" | "errore";
  totale: number | null;
  esaminate: number;
  letto: number;
  bianche: number;
  illeggibili: number[];
  /** Pagine con un disegno che il testo non racconta: vanno guardate sull'originale. */
  da_guardare?: number[];
  /** False o assente: lettura salvata prima del controllo sui disegni. */
  disegni_controllati?: boolean;
  errore: string | null;
}

/**
 * Esito del controllo «poco testo, molta grafica», scritto in testa al testo salvato della pagina.
 * Le pagine salvate prima di questo controllo non hanno il segno: si aprono come sempre,
 * ma la loro lettura non si dichiara completa.
 */
export const SEGNO_PAGINA = "[[disegno:";
export const SEGNO_DA_GUARDARE = `${SEGNO_PAGINA}guarda]]\n`;
const SEGNO_CONTROLLATA = `${SEGNO_PAGINA}no]]\n`;

export const conSegnoPagina = (testo: string, daGuardare: boolean) =>
  (daGuardare ? SEGNO_DA_GUARDARE : SEGNO_CONTROLLATA) + testo;

export function senzaSegnoPagina(salvato: string): { testo: string; daGuardare: boolean } {
  if (salvato.startsWith(SEGNO_DA_GUARDARE)) return { testo: salvato.slice(SEGNO_DA_GUARDARE.length), daGuardare: true };
  return { testo: salvato.startsWith(SEGNO_CONTROLLATA) ? salvato.slice(SEGNO_CONTROLLATA.length) : salvato, daGuardare: false };
}
