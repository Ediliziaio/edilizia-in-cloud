/** Una sola ripresa della lettura della sessione quando la connessione cade brevemente. */
export const PAUSA_RIPRESA_AUTH_MS = 400;

function letturaUtente(input: RequestInfo | URL, init?: RequestInit): boolean {
  const metodo = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (metodo.toUpperCase() !== "GET") return false;
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return url.pathname === "/auth/v1/user";
  } catch {
    return false;
  }
}

function attendiRipresa(signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const annulla = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", annulla);
      resolve();
    }, PAUSA_RIPRESA_AUTH_MS);
    signal?.addEventListener("abort", annulla, { once: true });
  });
}

export function creaFetchAuthConRipresa(esegui: typeof fetch): typeof fetch {
  return async (input, init) => {
    try {
      return await esegui(input, init);
    } catch (errore) {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const erroreRete = errore instanceof TypeError || (errore instanceof DOMException && errore.name === "TimeoutError");
      // Solo GET /user è ripetibile: login, rinnovi, scritture e risposte HTTP
      // restano intatti. Una revoca deve arrivare al SDK, che chiude la sessione.
      if (!letturaUtente(input, init) || !erroreRete || signal?.aborted ||
        (typeof navigator !== "undefined" && navigator.onLine === false)) throw errore;
      await attendiRipresa(signal);
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw errore;
      // Il secondo errore, se c'è, risale normalmente: niente loop o errori nascosti.
      return esegui(input, init);
    }
  };
}
