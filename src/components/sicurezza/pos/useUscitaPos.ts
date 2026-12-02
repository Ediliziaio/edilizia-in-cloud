import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { UNSAFE_NavigationContext } from "react-router-dom";
import { proteggiUscitaPos, type UscitaRichiestaPos } from "@/lib/sicurezza/uscitaPos";

/** Protegge le modifiche ancora in memoria, incluse quelle in attesa di autosave. */
export function useUscitaPos(abilitato: boolean, indipendente = true) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const attivo = useRef(abilitato);
  useLayoutEffect(() => { attivo.current = abilitato; }, [abilitato]);
  const [richiesta, setRichiesta] = useState<UscitaRichiestaPos | null>(null);
  const richiestaRef = useRef<UscitaRichiestaPos | null>(null);
  useEffect(() => indipendente ? proteggiUscitaPos(navigator, () => attivo.current, () => richiestaRef.current, nuova => {
    richiestaRef.current = nuova;
    setRichiesta(nuova);
  }) : undefined, [navigator, indipendente]);
  useEffect(() => {
    // An autosave can complete while the confirmation is open. Wait until a
    // pending history restoration has finished, then dismiss without navigating.
    if (!abilitato && richiesta?.pronta) {
      richiestaRef.current = null;
      // Synchronizes the external history guard after a completed save/POP;
      // the request must survive until history restoration has finished.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRichiesta(null);
    }
  }, [abilitato, richiesta]);
  const annulla = () => {
    if (!richiestaRef.current?.pronta) return;
    richiestaRef.current = null;
    setRichiesta(null);
  };
  const esci = () => {
    const corrente = richiestaRef.current;
    if (!corrente?.pronta) return;
    richiestaRef.current = null;
    setRichiesta(null);
    corrente.esegui();
  };
  return { richiesta: indipendente && richiesta !== null, pronta: richiesta?.pronta === true, annulla, esci };
}
