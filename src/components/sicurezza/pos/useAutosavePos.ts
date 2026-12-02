import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBoundedAutosave } from "@/hooks/useBoundedAutosave";

interface Opzioni {
  scope: string;
  snapshot: string;
  modificato: boolean;
  automaticoAbilitato: boolean;
  manualeAbilitato: boolean;
  occupato?: boolean;
  /** Automatico salva soltanto il contenuto della bozza, manuale anche l'iter. */
  salva: (automatico: boolean) => Promise<boolean>;
  delayMs?: number;
  maxWaitMs?: number;
}
interface Stato { scope: string; errore: string | null; occupato: boolean; automatico: boolean; snapshotSalvato: string | null }

/** Una sola scrittura per volta. Ogni errore sospende il timer fino a un
 * tentativo esplicito: digitare, tornare online o cambiare scheda non ritenta. */
export function useAutosavePos(opzioni: Opzioni) {
  const ultime = useRef(opzioni);
  const sospeso = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (ultime.current.scope !== opzioni.scope) sospeso.current = null;
    ultime.current = opzioni;
  }, [opzioni]);
  const montato = useRef(false);
  const inCorso = useRef(false);
  const [stato, setStato] = useState<Stato>({ scope: opzioni.scope, errore: null, occupato: false, automatico: false, snapshotSalvato: null });
  useEffect(() => { montato.current = true; return () => { montato.current = false; }; }, []);

  const esegui = useCallback(async (automatico: boolean, esplicito = false) => {
    const corrente = ultime.current;
    if (!montato.current || inCorso.current || corrente.occupato ||
      (automatico ? !corrente.automaticoAbilitato || !corrente.modificato : !corrente.manualeAbilitato)) return false;
    if (automatico && !esplicito && sospeso.current === corrente.scope) return false;
    if (esplicito) sospeso.current = null;
    inCorso.current = true;
    const scope = corrente.scope;
    // A previous identical snapshot is no longer proof of what is on the
    // server once another write starts (A saved, B pending, user returns to A).
    setStato(precedente => ({ scope, errore: esplicito || precedente.scope !== scope ? null : precedente.errore, occupato: true, automatico, snapshotSalvato: null }));
    try {
      const completo = await corrente.salva(automatico);
      if (montato.current && ultime.current.scope === scope) {
        sospeso.current = null;
        setStato(precedente => ({ scope, errore: null, occupato: false, automatico: false, snapshotSalvato: completo ? corrente.snapshot : precedente.snapshotSalvato }));
      }
      return completo && montato.current && ultime.current.scope === scope;
    } catch (errore) {
      if (montato.current && ultime.current.scope === scope) {
        sospeso.current = scope;
        const messaggio = errore instanceof Error ? errore.message : "POS non salvato";
        setStato(precedente => ({ scope, errore: messaggio || "POS non salvato", occupato: false, automatico: false, snapshotSalvato: precedente.scope === scope ? precedente.snapshotSalvato : null }));
      }
      return false;
    } finally {
      inCorso.current = false;
      // Una scrittura già partita può finire dopo il cambio POS/azienda: libera
      // la coda, senza trasferire esito o errore alla nuova identità.
      if (montato.current && ultime.current.scope !== scope) {
        setStato({ scope: ultime.current.scope, errore: null, occupato: false, automatico: false, snapshotSalvato: null });
      }
    }
  }, []);
  const errore = stato.scope === opzioni.scope ? stato.errore : null;
  useBoundedAutosave(opzioni.snapshot,
    opzioni.automaticoAbilitato && opzioni.modificato && !opzioni.occupato && !stato.occupato && !errore && !(stato.scope === opzioni.scope && stato.snapshotSalvato === opzioni.snapshot),
    () => { void esegui(true); }, opzioni.scope, opzioni.delayMs, opzioni.maxWaitMs);
  const salvaOra = useCallback(() => esegui(false, true), [esegui]);
  const riprova = useCallback(() => esegui(true, true), [esegui]);
  return { salvaOra, riprova, errore, salvato: stato.scope === opzioni.scope && stato.snapshotSalvato === opzioni.snapshot && !errore && !stato.occupato, occupato: stato.occupato, automaticoInCorso: stato.occupato && stato.automatico };
}
