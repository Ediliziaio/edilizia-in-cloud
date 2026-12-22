import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { ContestoProgressione, type CampoDatoProgressivo, type RichiestaDatoProgressivo } from '@/lib/preventivi/contestoProgressione';
import { identitaVoceProgressiva } from '@/lib/preventivi/progressioneVoce';
import { useQuoteInputHydration } from './useQuoteInputHydration';

export function useCompletamentoProgressivo() {
  const sequenza = useRef(0);
  const [richiestaDato, setRichiestaDato] = useState<RichiestaDatoProgressivo | null>(null);
  const richiediDato = useCallback((id: string, campo: CampoDatoProgressivo) => {
    sequenza.current += 1;
    setRichiestaDato({ id, campo, seq: sequenza.current });
  }, []);
  const datoPuntato = useCallback((seq: number) => {
    setRichiestaDato(previous => previous?.seq === seq ? null : previous);
  }, []);
  return { richiestaDato, richiediDato, datoPuntato };
}

type Identita = { id?: string; analisi_riga_id?: string | null; client_temp_id?: string | null };
export function useApriCapitoloProgressivo(voci: readonly Identita[], apri: (open: boolean) => void) {
  const { richiestaDato, vediCosti } = useContext(ContestoProgressione);
  useQuoteInputHydration(richiestaDato, richiesta => {
    if (!richiesta || richiesta.campo === 'costo' && !vediCosti) return;
    if (voci.some(voce => identitaVoceProgressiva(voce) === richiesta.id)) apri(true);
  });
}

/** A new request opens the necessary details once, then acknowledges real DOM focus. */
export function useDettaglioProgressivo(id: string, apri: (open: boolean) => void) {
  const { richiestaDato, datoPuntato, vediCosti } = useContext(ContestoProgressione);
  const ref = useRef<HTMLDivElement>(null);
  const richiesta = richiestaDato?.id === id && (richiestaDato.campo !== 'costo' || vediCosti) ? richiestaDato : null;
  useQuoteInputHydration(richiesta, nuova => {
    if (nuova?.campo === 'materiale' || nuova?.campo === 'costo') apri(true);
  });
  useLayoutEffect(() => {
    if (!richiesta) return;
    const riga = ref.current?.closest<HTMLElement>('[id^="progress-row-"]');
    const target = richiesta.campo === 'quantita' || richiesta.campo === 'vendita'
      ? riga?.querySelector<HTMLInputElement>(`input[data-progress-input="${richiesta.campo}"]`)
      : ref.current?.querySelector<HTMLSelectElement>(`[data-progress-field="${richiesta.campo}"] select`);
    if (!target || target.disabled) return;
    target.focus();
    target.scrollIntoView?.({ block: 'nearest' });
    if (document.activeElement === target) datoPuntato?.(richiesta.seq);
  }, [richiesta, datoPuntato]);
  return ref;
}

/**
 * Tabella a capitoli (gli otto preventivatori edili): «Completa il dato» apre il capitolo
 * della voce e, per materiale e costo, i suoi dettagli (dove `VoceDettagli` punta il campo);
 * quantità e prezzo stanno sulla riga e si puntano qui. La riga porta `id="progress-row-<id>"`
 * e i campi `data-progress-input="quantita" | "vendita"`.
 */
export function useDatoRichiestoInTabella(voci: readonly (Identita & { id: string })[], apri: (voceId: string, dettagli: boolean) => void) {
  const { richiestaDato, datoPuntato, vediCosti } = useContext(ContestoProgressione);
  const richiesta = richiestaDato && (richiestaDato.campo !== 'costo' || vediCosti) ? richiestaDato : null;
  const voce = richiesta ? voci.find(v => identitaVoceProgressiva(v) === richiesta.id) : undefined;
  useQuoteInputHydration(richiesta, nuova => {
    if (nuova && voce) apri(voce.id, nuova.campo === 'materiale' || nuova.campo === 'costo');
  });
  useLayoutEffect(() => {
    if (!richiesta || !voce || (richiesta.campo !== 'quantita' && richiesta.campo !== 'vendita')) return;
    const target = document.getElementById(`progress-row-${voce.id}`)?.querySelector<HTMLInputElement>(`input[data-progress-input="${richiesta.campo}"]`);
    if (!target || target.disabled) return;
    target.focus();
    target.scrollIntoView?.({ block: 'nearest' });
    if (document.activeElement === target) datoPuntato?.(richiesta.seq);
  }, [richiesta, voce, datoPuntato]);
}
