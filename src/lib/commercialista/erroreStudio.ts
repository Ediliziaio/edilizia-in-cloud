/** Errori delle funzioni dello studio, in parole semplici. Le frasi scritte nel database sono già in italiano. */
export function erroreStudio(errore: unknown): string {
  const e = errore as { code?: string; message?: string } | null;
  if (e?.code === "PGRST202") return "Questa funzione non è ancora attiva su questo ambiente.";
  if (["22023", "42501", "40001", "P0002"].includes(e?.code ?? "") && e?.message && !/permission denied|row-level/i.test(e.message)) return e.message;
  if (e?.code === "42501") return "Il tuo accesso non permette questa operazione.";
  return "Operazione non riuscita. Riprova tra poco.";
}
