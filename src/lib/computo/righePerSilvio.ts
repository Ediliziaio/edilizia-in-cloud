import {calcolaVoce,type VoceEditor} from './editorNativo';
import type {NativeComputoRow} from '@/lib/preventivi/wizardAiDraft';
import {progressioneIniziale} from '@/lib/preventivi/progressioneVoce';
export function rigaDaVoce(v: VoceEditor, ordine: number, companyId: string, draftId: string): NativeComputoRow {
  const c = calcolaVoce(v);
  return {
    id: v.id, progetto_id: draftId, company_id: companyId, capitolo_nome: v.capitolo.trim() || "Opere edili",
    descrizione: v.descrizione.trim() || "Lavorazione da completare",
    unita_misura: v.unita.trim() as NativeComputoRow["unita_misura"],
    quantita: c.quantita, prezzo_unitario: c.prezzo, costo_materiali: 0, costo_manodopera: 0, sconto_pct: 0,
    importo: c.importo, margine_eur: 0, margine_pct: 0, listino_voce_id: null, ordine, fonte: v.fonte || null, provenienza_prezzo: v.provenienza_prezzo, progressione_dati: v.progressione_dati ?? progressioneIniziale({quantita:v.quantita,vendita:v.prezzo,basePrezzo:v.corpo?"corpo":"misura"}),
  };
}

/** Keep detailed specifications, but do not repeat a title differing only in punctuation. */
export function descrizioneRigaPerEditor(titolo: string, dettaglio?: string | null): string {
  const normalizza = (testo: string) => testo.trim().replace(/\s+/gu, " ").replace(/[.!?;:]+$/u, "").toLocaleLowerCase("it");
  return dettaglio?.trim() && normalizza(dettaglio) !== normalizza(titolo)
    ? `${titolo}\n${dettaglio}` : titolo;
}
