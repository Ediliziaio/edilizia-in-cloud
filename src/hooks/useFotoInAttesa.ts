import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { aggiungiFoto, ascoltaArrivi, ascoltaFoto, avviaFoto, statoFoto, type FotoInAttesa, type PostoFoto } from "@/lib/surveys/fotoInAttesa";
import type { SurveyMediaRow } from "@/types/surveys";

type Posto = Pick<PostoFoto, "areaId" | "elementId" | "checklistKey">;
const stesso = (a: string | null | undefined, b: string | null | undefined) => (a ?? null) === (b ?? null);

/** Quelle di un posto preciso: la voce della lista, l'elemento, la stanza o il rilievo intero. */
export const fotoDelPosto = (foto: FotoInAttesa[], posto: Posto) =>
  foto.filter((f) => stesso(f.areaId, posto.areaId) && stesso(f.elementId, posto.elementId) && stesso(f.checklistKey, posto.checklistKey));

/**
 * Le foto di un sopralluogo ancora su questo telefono. `attivo` spento (computer): niente archivio, niente invii.
 * `onArrivata` riceve la riga vera: con `dove`, solo per le foto di quella stanza o di quell'elemento.
 */
export function useFotoInAttesa(surveyId: string, attivo: boolean, onArrivata?: (riga: SurveyMediaRow) => void, dove?: Pick<Posto, "areaId" | "elementId">) {
  const { foto, inInvio } = useSyncExternalStore(ascoltaFoto, statoFoto, statoFoto);
  const tutte = !dove, areaId = dove?.areaId ?? null, elementId = dove?.elementId ?? null;
  const arrivata = useRef(onArrivata);
  useEffect(() => { arrivata.current = onArrivata; });
  useEffect(() => {
    if (!attivo) return;
    avviaFoto();
    return ascoltaArrivi((riga) => {
      if (riga.survey_id === surveyId && (tutte || (stesso(riga.area_id, areaId) && stesso(riga.element_id, elementId)))) arrivata.current?.(riga);
    });
  }, [attivo, surveyId, tutte, areaId, elementId]);
  const mie = useMemo(() => (attivo ? foto.filter((f) => f.surveyId === surveyId) : []), [attivo, foto, surveyId]);
  return { foto: mie, inInvio };
}

/** Prima sul telefono, poi l'invio. `fuori` sono le foto che il telefono non ha potuto tenere: vanno mandate subito. */
export async function mettiAlSicuro(posto: PostoFoto, files: File[]): Promise<{ scarti: string[]; fuori: File[] }> {
  const scarti: string[] = [], fuori: File[] = [];
  for (const file of files) {
    try { scarti.push(...await aggiungiFoto(posto, [file])); } catch (e) { console.warn("[sopralluoghi] foto non tenuta sul telefono", e); fuori.push(file); }
  }
  return { scarti, fuori };
}
