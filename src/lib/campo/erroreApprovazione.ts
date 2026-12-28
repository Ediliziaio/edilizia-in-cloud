import { messaggioErrore } from "./messaggioErrore";

/** Il testo da mostrare quando un'approvazione di rapportino non va a buon fine. */
export function messaggioApprovazione(error: unknown): string {
  // In inglese dal browser: Chrome, Safari e Firefox lo dicono ognuno a modo suo.
  const testo = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
  if (/failed to fetch|load failed|networkerror/i.test(testo)) return "Controlla la connessione e riprova.";
  return messaggioErrore(error, "Errore durante l'approvazione");
}
