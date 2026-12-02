import type { Lavorazione } from "../../../supabase/functions/_shared/posModello";
import { nuovaDaSchedaStandard, SCHEDE_STANDARD_POS } from "../../../supabase/functions/_shared/posSchedeStandard";
import { stessaLavorazionePos } from "./testiLavorazionePos";

/** Navigation choices, not a declaration that other activities/risks are absent. */
export const INTERVENTI_GUIDA_POS = [
  {id:"interni", titolo:"Interni e ristrutturazioni", schede:["allestimento","demolizioni","tramezzi","varco","cartongesso","finiture","serramenti","porte","smobilizzo"]},
  {id:"esterni", titolo:"Esterni, coperture e scavi", schede:["allestimento","ponteggi","copertura","facciate","scavi","impermeabilizzazioni","murature","traffico","smobilizzo"]},
  {id:"impianti", titolo:"Impianti e installazioni", schede:["termoidraulica","elettrico","fotovoltaico","sollevamento","schermature"]},
] as const;
export type InterventoGuidaPos = typeof INTERVENTI_GUIDA_POS[number]["id"] | "tutti";

export function schedeInterventoPos(intervento: InterventoGuidaPos) {
  if (intervento === "tutti") return SCHEDE_STANDARD_POS;
  const ids = new Set<string>(INTERVENTI_GUIDA_POS.find(i => i.id === intervento)?.schede ?? []);
  return SCHEDE_STANDARD_POS.filter(s => ids.has(s.id));
}
/** Conservative deduplication: one standard may underpin several distinct documented phases. */
export function attivitaGuidaPresentePos(lavorazioni: Lavorazione[], standardId: string): boolean {
  const standard = SCHEDE_STANDARD_POS.find(s => s.id === standardId);
  return !!standard && lavorazioni.some(l => l.fonti_scheda?.standard?.id === standardId || stessaLavorazionePos({titolo:standard.titolo,descrizione:"",fase_id:null},l));
}
/** Only explicitly selected native drafts are added. Existing content and review flags are never overwritten. */
export function nuoveAttivitaGuidatePos(lavorazioni: Lavorazione[], ids: readonly string[], creaId: () => string = () => crypto.randomUUID()): Lavorazione[] {
  const aggiunte: Lavorazione[] = [];
  for (const id of new Set(ids)) {
    const standard = SCHEDE_STANDARD_POS.find(s => s.id === id);
    if (!standard || attivitaGuidaPresentePos([...lavorazioni,...aggiunte],id)) continue;
    aggiunte.push(nuovaDaSchedaStandard(standard,creaId()));
  }
  return aggiunte;
}
