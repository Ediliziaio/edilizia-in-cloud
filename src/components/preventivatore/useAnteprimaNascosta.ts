/**
 * Chi nasconde l'anteprima la vuole nascosta in ogni preventivatore: la scelta è
 * della persona, non del modulo. Vale per questo browser (senza memoria, per la
 * visita). Di default parte chiusa: la mostra chi la vuole.
 */
import { useCallback, useState } from "react";

const CHIAVE = "preventivatore_anteprima_nascosta";

export function useAnteprimaNascosta(): readonly [boolean, (nascosta: boolean) => void] {
  const [nascosta, setNascosta] = useState<boolean>(() => {
    try {
      const salvata = localStorage.getItem(CHIAVE);
      return salvata === null ? true : salvata === "1";
    } catch { return true; }
  });
  const imposta = useCallback((valore: boolean) => {
    setNascosta(valore);
    try { localStorage.setItem(CHIAVE, valore ? "1" : "0"); } catch { /* senza memoria vale per questa visita */ }
  }, []);
  return [nascosta, imposta] as const;
}
