import { useEffect, useSyncExternalStore } from "react";

/** Il documento aperto, per il titolo della scheda del browser: la pagina lo dice, il layout lo scrive. */
let titolo: string | null = null;
const ascolta = new Set<() => void>();
const scrivi = (nuovo: string | null) => { titolo = nuovo; ascolta.forEach((f) => f()); };

export function useTitoloScheda(testo: string | null | undefined) {
  const pulito = testo?.replace(/\s+/g, " ").trim() || null;
  useEffect(() => {
    if (!pulito) return;
    scrivi(pulito);
    return () => { if (titolo === pulito) scrivi(null); };
  }, [pulito]);
}

export const useTitoloDocumento = () => useSyncExternalStore(
  (f) => { ascolta.add(f); return () => { ascolta.delete(f); }; }, () => titolo, (): string | null => null);

/** «Rossi Mario · LAV-12 · Commesse · Azienda»: prima il documento, che nella linguetta stretta è l'unica parte che si legge. */
export const titoloBrowser = (documento: string | null | undefined, pagina: string | null | undefined, azienda: string | null | undefined) =>
  [documento, pagina, azienda || "Edilizia in Cloud"].filter(Boolean).join(" · ");
