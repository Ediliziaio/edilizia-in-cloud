/** Gli errori di Facebook sono in inglese e coi codici: qui diventano una frase con cosa fare (25/12/2026). Le frasi passano da `t()`. */
const FRASI: [RegExp, string][] = [
  [/privacy/i, "Manca il link all'informativa privacy, o non si apre."],
  [/access token|session has expired|OAuth|\b190\b|token_missing|token_expired/i, "Il collegamento con Facebook è scaduto: va ricollegato."],
  [/payment|billing|funding|unsettled|account.{0,20}(disabled|closed)/i, "Il conto pubblicitario ha un problema di pagamento: controllalo su Facebook."],
  [/permission|not authorized|\b200\b.*error|\(#10\)|\(#200\)/i, "Facebook non ti dà il permesso su questo conto o su questa pagina: ricollega e accetta tutti i permessi."],
  [/budget.{0,60}(too low|minimum|at least|less than)/i, "Il budget è troppo basso per Facebook: alzalo."],
  [/image|creative|aspect ratio/i, "Facebook non accetta la foto dell'annuncio: provane un'altra."],
  [/polic(y|ies)|disapproved|rejected/i, "Facebook ha rifiutato l'annuncio per le sue regole: rivedi testo e foto."],
  [/targeting|audience|location|geo/i, "Facebook non riconosce la zona o il pubblico: riscrivi la zona."],
  [/rate limit|too many|temporar|try again|\b(17|32|613)\)/i, "Facebook è occupato: riprova fra qualche minuto."],
];

/** La frase in italiano; `null` se l'errore non è tra quelli conosciuti (o è già in italiano) e va mostrato com'è. */
export function spiegaErroreFacebook(errore: string | null | undefined): string | null {
  return errore ? FRASI.find(([r]) => r.test(errore))?.[1] ?? null : null;
}
export const FRASI_ERRORI_FACEBOOK = FRASI.map(([, f]) => f);
