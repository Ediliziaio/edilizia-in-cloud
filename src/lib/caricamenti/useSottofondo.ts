import { useEffect, useRef } from "react";
import { segnaCaricamento, togliCaricamento, type CaricamentoAttivo } from "./registro";

const RESTA_FATTO_MS = 5000;

/**
 * I file di un pop-up nel registro comune: finché è aperto li mostra lui, quando si chiude passano all'indicatore e
 * l'invio continua. Un file riuscito sparisce da solo, uno fallito resta con «Riprova».
 */
export function useSottofondo() {
  const aperto = useRef(true);
  const seguiti = useRef(new Set<string>());
  useEffect(() => {
    const ids = seguiti.current;
    aperto.current = true;
    return () => {
      aperto.current = false;
      for (const id of ids) segnaCaricamento(id, { nascosto: false });
    };
  }, []);
  const togli = (id: string) => { seguiti.current.delete(id); togliCaricamento(id); };
  return {
    aperto: () => aperto.current,
    togli,
    segna: (id: string, modifica: Partial<Omit<CaricamentoAttivo, "id">>) => {
      const finito = modifica.stato === "fatto" || modifica.stato === "errore";
      if (finito && aperto.current) return togli(id);
      seguiti.current.add(id);
      segnaCaricamento(id, { ...modifica, nascosto: aperto.current });
      if (modifica.stato === "fatto") setTimeout(() => togli(id), RESTA_FATTO_MS);
    },
  };
}
