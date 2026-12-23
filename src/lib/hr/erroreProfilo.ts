import { messaggioErrore } from "@/lib/messaggioErrore";
import { testoTecnico } from "@/lib/userErrorMessage";

/**
 * Il database ha un solo vincolo unico sui profili HR: il Badge ID, unico per
 * azienda (idx_hr_profili_badge_id). Quando scatta, la scheda diceva «Esiste
 * già un elemento con questi dati. Controlla e riprova.»: vero, ma non dice
 * QUALE dato, e chi compila nove campi non ha modo di indovinare. Il 02/12/2026
 * l'ufficio di 2D S.r.l. ci ha sbattuto sette volte di fila in mezz'ora, con il
 * Badge ID usato per metterci l'email di accesso.
 *
 * Il messaggio in inglese di Postgres non sta in `message` — il client lo
 * traduce prima (traduciErrorePostgrest) e sposta l'originale in `details`.
 * Per riconoscere il vincolo si guarda quindi il testo tecnico intero.
 */
export function messaggioErroreProfilo(errore: unknown): string {
  const tecnico = testoTecnico(errore);
  const codice = String((errore as { code?: string | number } | null)?.code ?? "");
  if (tecnico.includes("idx_hr_profili_badge_id") || (codice === "23505" && tecnico.includes("badge"))) {
    return "Questo Badge ID è già assegnato a un'altra persona dell'azienda: scegline uno diverso, oppure lascialo vuoto.";
  }
  // Un rifiuto scritto in italiano dal database («… li cambia un amministratore.») passa com'è.
  return messaggioErrore(errore);
}
