/** Errori delle funzioni dello studio, in parole semplici. Le frasi scritte nel database sono già in italiano. */
export function erroreStudio(errore: unknown): string {
  const e = errore as { code?: string; message?: string } | null;
  if (e?.code === "PGRST202") return "Questa funzione non è ancora attiva su questo ambiente.";
  if (["22023", "42501", "40001", "P0002"].includes(e?.code ?? "") && e?.message && !/permission denied|row-level/i.test(e.message)) return e.message;
  if (e?.code === "42501") return "Il tuo accesso non permette questa operazione.";
  // Il tetto delle funzioni (per esempio 20 richieste di collegamento al giorno): la frase del database lo spiega già.
  if (e?.code === "54000") return e.message && !/statement|stack|memory/i.test(e.message) ? e.message : "Hai raggiunto il limite per oggi: riprova domani.";
  return "Operazione non riuscita. Riprova tra poco.";
}
