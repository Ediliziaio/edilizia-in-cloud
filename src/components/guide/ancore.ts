import { ancoreIntegrazioni } from "./ancoreIntegrazioni";
import { ancoreModuli } from "./ancoreModuli";
import { ancoreProfilo } from "./ancoreProfilo";
import { ancoreUtenti } from "./ancoreUtenti";

export type Procedura = {
  numero: number; percorso: string; titolo: string; passi: string[];
  attenzione: string; verifica: string;
};

/** I comandi da indicare sullo schermo, passo per passo: numero della guida → data-guide-id. */
export const ancore: Record<number, string[]> = { ...ancoreUtenti, ...ancoreProfilo, ...ancoreModuli, ...ancoreIntegrazioni };
export const haPuntatore = (id: string) => /^\d+$/.test(id) && Boolean(ancore[Number(id)]);
