import { fireEvent } from "@testing-library/react";

/**
 * Scrive come una persona: un tasto alla volta, partendo ogni volta da quello che il campo MOSTRA.
 *
 * Un solo `fireEvent.change` a «12,5» non dice niente di quello che succede battendo: il campo che
 * riscriveva il numero a ogni tasto perdeva la virgola appena scritta («12,5» diventava 125) e i
 * test, che scrivevano tutto in un colpo, erano verdi (22/12/2026).
 */
export function battiTasti(campo: HTMLElement, testo: string) {
  for (const tasto of testo) {
    fireEvent.change(campo, { target: { value: (campo as HTMLInputElement).value + tasto } });
  }
}

/** Lo svuota e ci scrive da capo. */
export function riscrivi(campo: HTMLElement, testo: string) {
  if ((campo as HTMLInputElement).value !== "") fireEvent.change(campo, { target: { value: "" } });
  battiTasti(campo, testo);
}

/** Quello che si batte → il numero che deve arrivare al salvataggio (lettura all'italiana). */
export const NUMERI_BATTUTI: Array<[scritto: string, letto: number]> = [
  ["12,5", 12.5], ["0,75", 0.75], ["0,05", 0.05], ["1.020", 1020], ["1.020,5", 1020.5],
];

/** Lo stesso per gli importi: il punto delle migliaia e la virgola dei centesimi. */
export const IMPORTI_BATTUTI: Array<[scritto: string, letto: number]> = [
  ["12,5", 12.5], ["12.5", 12.5], ["0,05", 0.05], ["1.250", 1250], ["1.250,50", 1250.5],
];
