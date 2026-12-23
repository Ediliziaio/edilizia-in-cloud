/** Perché i numeri non sono arrivati, in parole semplici. */
export function erroreRiepilogo(errore: unknown): string {
  const codice = (errore as { code?: string } | null)?.code;
  if (codice === "PGRST202") return "I numeri non sono ancora attivi su questo ambiente.";
  if (codice === "42501") return "Il tuo accesso non permette di leggere questi numeri.";
  return "Impossibile caricare i numeri.";
}
