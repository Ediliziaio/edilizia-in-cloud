import { useCallback, useState } from "react";

const CHIAVE = "eic-schede-pannello-destro";

/** La colonna destra delle schede cliente, committente e contatto: aperta o chiusa, come l'ha lasciata chi lavora. */
export function usePannelloDestro(partiAperto = false) {
  const [aperto, setAperto] = useState(() => {
    if (partiAperto) return true;
    try { return localStorage.getItem(CHIAVE) !== "chiuso"; } catch { return true; }
  });
  const cambia = useCallback((v: boolean) => {
    setAperto(v);
    try { localStorage.setItem(CHIAVE, v ? "aperto" : "chiuso"); } catch { /* memoria del browser non disponibile: vale per questa pagina */ }
  }, []);
  return [aperto, cambia] as const;
}
