import { useSearchParams } from "react-router-dom";

/** Filtri nell'indirizzo: si tengono tornando indietro e si possono mandare a un collega. */
export function useFiltriIndirizzo() {
  const [params, setParams] = useSearchParams();
  return {
    params,
    valore: (chiave: string) => params.get(chiave) ?? "",
    cambia: (cambi: Record<string, string>) => setParams((vecchi) => {
      const nuovi = new URLSearchParams(vecchi);
      for (const [k, v] of Object.entries(cambi)) if (v) nuovi.set(k, v); else nuovi.delete(k);
      return nuovi;
    }, { replace: true }),
  };
}
