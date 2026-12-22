import { createContext, useContext, useEffect, useId } from "react";

export interface Bozza { nome: string; scheda: string }
export const BozzeScheda = createContext<((id: string, bozza: Bozza | null) => void) | null>(null);

/**
 * I riquadri con un salvataggio proprio dicono qui se c'è qualcosa di scritto e non salvato: la scheda avvisa prima di
 * chiudersi invece di buttarlo via. Fuori dalla scheda persona non fa niente.
 */
export function useBozzaScheda(aperta: boolean, nome: string, scheda: string) {
  const id = useId();
  const segna = useContext(BozzeScheda);
  useEffect(() => {
    if (!aperta || !segna) return;
    segna(id, { nome, scheda });
    return () => segna(id, null);
  }, [aperta, nome, scheda, id, segna]);
}
