const isNonRetriableQueryError = (error: unknown) => {
  // Una richiesta già rifiutata per quota non deve ripartire dopo 1 o 2 secondi.
  // Non dedurre lo stato da numeri presenti nei testi o negli identificativi.
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    error.status === 429
  )
    return true;
  // PostgREST restituisce anche oggetti semplici con messaggi tradotti.
  // Non ripetere una query cancellata dal server o rifiutata dai permessi.
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    ["57014", "42501", "PGRST301"].includes(String(error.code))
  )
    return true;
  const message =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();
  return (
    message.includes("timeout") ||
    message.includes("aborted") ||
    message.includes("aborterror") ||
    message.includes("jwt") ||
    message.includes("permission") ||
    message.includes("not authorized") ||
    message.includes("unauthorized") ||
    message.includes("forbidden") ||
    message.includes("401") ||
    message.includes("403") ||
    message.includes("404")
  );
};

// v8.6.101 — retry policy meno aggressiva per network glitch mobile/cantiere.
// Prima: 1 solo retry → mobile flaky network → toast errore frequente.
// Dopo: max 2 retry con backoff (gestito da react-query default = exponential).
// Errori non-retriable (auth, 4xx user-fault) sempre saltati.
export const shouldRetryQuery = (failureCount: number, error: unknown) => {
  if (isNonRetriableQueryError(error)) return false;
  return failureCount < 2;
};
