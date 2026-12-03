export class ConflittoDocumento extends Error {
  readonly code = "40001";
  constructor(message = "Il documento è cambiato in un'altra sessione. Le tue modifiche restano qui: scaricane una copia e ricarica la versione online prima di continuare.") {
    super(message);
    this.name = "ConflittoDocumento";
  }
}

export function eConflittoDocumento(errore: unknown): boolean {
  return !!errore && typeof errore === "object" && "code" in errore && ["40001", "PT409"].includes(String(errore.code));
}
