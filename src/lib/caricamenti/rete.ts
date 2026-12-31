const ATTESA_RETE_MS = 120_000;

/** Aspetta che il dispositivo torni in rete. Falso se si interrompe o passano due minuti. */
export function tornaLaRete(segnale?: AbortSignal | null) {
  return new Promise<boolean>((resolve) => {
    const fine = (tornata: boolean) => {
      clearTimeout(limite);
      window.removeEventListener("online", online);
      segnale?.removeEventListener("abort", ferma);
      resolve(tornata);
    };
    const online = () => fine(true);
    const ferma = () => fine(false);
    const limite = setTimeout(ferma, ATTESA_RETE_MS);
    window.addEventListener("online", online);
    segnale?.addEventListener("abort", ferma);
    if (segnale?.aborted) ferma();
    else if (navigator.onLine) online();
  });
}
