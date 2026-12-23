import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/** Filtri nell'indirizzo: si tengono tornando indietro e si possono mandare a un collega. */
export function useFiltriUrl() {
  const [params, setParams] = useSearchParams();
  const cambia = useCallback((valori: Record<string, string>) => setParams((prima) => {
    const p = new URLSearchParams(prima);
    for (const [k, v] of Object.entries(valori)) if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true }), [setParams]);
  return { leggi: (k: string) => params.get(k) ?? "", cambia };
}
