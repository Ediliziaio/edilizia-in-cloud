import { origineMisura, type Elemento, type Origine } from "./modello.ts";

/** La calibrazione sposta il centro su un altro punto del foglio. I lati
 * misurati a mano e quelli assegnati dal catalogo mantengono il valore in cm. */
export function ricalibraIngombro(e: Elemento, k: number, origine: Origine): Elemento {
  const risultato = { ...e, origineMisure: { ...e.origineMisure, posizione: origine } };
  for (const lato of ["larghezza", "profondita"] as const) {
    if (e.fonteIngombro === "catalogo" || origineMisura(e, lato) === "rilevata") continue;
    risultato[lato] = Math.round(e[lato] * k * 100) / 100;
    risultato.origineMisure[lato] = origine;
  }
  return risultato;
}
