import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useParametriSubito } from "@/hooks/useParametriSubito";

/** Filtri nell'indirizzo: si tengono tornando indietro e si possono mandare a un collega. */
export function useFiltriUrl() {
  const [params, setParams] = useSearchParams();
  const [letti, segna] = useParametriSubito(params);
  const cambia = useCallback((valori: Record<string, string>) => {
    const p = new URLSearchParams(letti);
    for (const [k, v] of Object.entries(valori)) if (v) p.set(k, v); else p.delete(k);
    segna(p);
    setParams(p, { replace: true });
  }, [letti, segna, setParams]);
  return { leggi: (k: string) => letti.get(k) ?? "", cambia };
}
