/** Riconosce il blocco contabile senza confondere un errore di rete o permessi. */
export function incassoParzialeDaVerificare(errore: unknown): boolean {
  if (!errore || typeof errore !== "object" || !("message" in errore)) return false;
  return typeof errore.message === "string" && (errore.message.includes("Incasso parziale su più commesse: attribuzione da verificare") || errore.message.includes("Incasso su più commesse: attribuzione da verificare"));
}
