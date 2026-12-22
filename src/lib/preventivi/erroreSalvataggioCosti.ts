/** Perché un costo non è stato salvato: chi legge deve sapere cosa fare, non quale codice ha risposto. */
export type MotivoMancato = "rete" | "collega" | "permesso";

export class ErroreSalvataggioCosti extends Error {
  constructor(readonly motivo: MotivoMancato, messaggio: string) {
    super(messaggio);
    this.name = "ErroreSalvataggioCosti";
  }
}

export const motivoMancato = (e: unknown): MotivoMancato => e instanceof ErroreSalvataggioCosti ? e.motivo : "rete";
