/**
 * Tasto indietro: un solo ascoltatore, agganciato quando si carica l'app e quindi PRIMA del router.
 *
 * Chrome consegna «popstate» nell'ordine di registrazione, anche a chi chiede la fase di cattura: una pagina che si
 * aggancia da sola arriva dopo il router, che ha già smontato la bozza mentre la domanda è ancora aperta.
 * Va importato da App.tsx. Finché nessuna pagina imposta una guardia non fa niente.
 */
type Guardia = (event: PopStateEvent) => void;
let guardia: Guardia | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", (event) => guardia?.(event), true);
}

/** Restituisce come toglierla. Una pagina alla volta. */
export function impostaGuardiaIndietro(nuova: Guardia) {
  guardia = nuova;
  return () => {
    if (guardia === nuova) guardia = null;
  };
}
