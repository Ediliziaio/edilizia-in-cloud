/**
 * Le etichette dei campi propri dell'azienda nella lingua di chi legge.
 *
 * I dizionari dell'area operai traducono le frasi della piattaforma; i campi che l'azienda aggiunge al rapportino
 * non ci sono dentro, le loro traduzioni stanno nel modello (`CampoModulo.etichette`). Chi compila le riceve
 * già tradotte da `CampiModulo`; chi RILEGGE un documento scritto ha in mano l'etichetta italiana salvata con il
 * valore — che non si cambia mai, è la prova di cosa aveva davanti chi ha compilato — e passa da qui.
 *
 * `useTestoModulo()` traduce un testo italiano se nel modello dell'azienda c'è la traduzione DI QUEL TESTO:
 * un campo rinominato non fa comparire parole che in quel documento non c'erano. Fuori dal contenitore (ufficio,
 * PDF, export) non traduce niente e resta l'italiano.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useLinguaCampo } from "./LinguaCampo";
import { inLingua, traduzioniPerTesto, type ModuloSchema, type TraduzioniPerTesto } from "../../../../supabase/functions/_shared/moduliCantiere";

const VUOTO: TraduzioniPerTesto = {};
const Contesto = createContext<TraduzioniPerTesto>(VUOTO);

const traduttore = (traduzioni: TraduzioniPerTesto, codice: string) =>
  (italiano: string) => inLingua(italiano, traduzioni[(italiano ?? "").trim()], codice);

export function TestiModuloProvider({ schemi, children }: { schemi: Array<ModuloSchema | null | undefined>; children: ReactNode }) {
  const valore = useMemo(() => traduzioniPerTesto(schemi.filter((s): s is ModuloSchema => !!s)), [schemi]);
  return <Contesto.Provider value={valore}>{children}</Contesto.Provider>;
}

/** `testo("Misure da ricontrollare")` → la frase nella lingua di chi legge, o l'italiano. */
export function useTestoModulo(): (italiano: string) => string {
  const traduzioni = useContext(Contesto);
  const { lingua } = useLinguaCampo();
  return useMemo(() => traduttore(traduzioni, lingua.codice), [traduzioni, lingua.codice]);
}

/** Lo stesso, per chi ha già in mano i modelli e non passa dal contenitore (la pagina del collaudo). */
export function useTestiDaSchemi(schemi: Array<ModuloSchema | null | undefined>): (italiano: string) => string {
  const { lingua } = useLinguaCampo();
  const traduzioni = useMemo(() => traduzioniPerTesto(schemi.filter((s): s is ModuloSchema => !!s)), [schemi]);
  return useMemo(() => traduttore(traduzioni, lingua.codice), [traduzioni, lingua.codice]);
}
