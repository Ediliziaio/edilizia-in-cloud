import { applicaValutazione, lavorazioneVuota, valutazioneDaElenchi, type Lavorazione } from "../../../supabase/functions/_shared/posModello";
import { chiaveFasePos, chiaveVoceComputoPos, chiaviFontiLavorazionePos, testoIntegraleVoceComputoPos, type FontiSchedaPos } from "../../../supabase/functions/_shared/posFontiScheda";
import { nuovaDaSchedaStandard, SCHEDE_STANDARD_POS, suggerisciSchedePos, testoRicercaSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";

export interface FonteLavorazionePos {
  chiave: string;
  titolo: string;
  dettaglio?: string;
  faseId?: string;
  computo?: FontiSchedaPos["computo"];
}

export interface IndiceLavorazioniPos {
  fonti: ReadonlySet<string>;
  titoli: ReadonlyMap<string, ReadonlyArray<{ titolo: string; fonti: ReadonlySet<string> }>>;
}

/** Build once per editor snapshot, not once per bill-of-quantities row. */
export function indicizzaLavorazioniPos(esistenti: Lavorazione[]): IndiceLavorazioniPos {
  const fonti = new Set<string>();
  const titoli = new Map<string, Array<{ titolo: string; fonti: ReadonlySet<string> }>>();
  for (const l of esistenti) {
    const chiavi = new Set(chiaviFontiLavorazionePos(l));
    chiavi.forEach(k => fonti.add(k));
    const titolo = testoRicercaSchedePos(l.titolo);
    if (!titolo) continue;
    const gruppo = titoli.get(titolo) ?? [];
    gruppo.push({ titolo: l.titolo, fonti: chiavi });
    titoli.set(titolo, gruppo);
  }
  return { fonti, titoli };
}

/** Complete descriptions govern candidates; excerpts must never hide exclusions at the end. */
export function testoFonteLavorazionePos(voce: FonteLavorazionePos): string | null {
  return voce.computo ? voce.computo.voci.length === 1 ? testoIntegraleVoceComputoPos(voce.computo.voci[0]) : null : voce.titolo;
}

/** Candidates, never semantic certainty: use the same conservative rules as the existing catalog. */
export function valutaPropostaLavorazionePos(voce: FonteLavorazionePos, esistenti: Lavorazione[] | IndiceLavorazioniPos) {
  const indice = Array.isArray(esistenti) ? indicizzaLavorazioniPos(esistenti) : esistenti;
  const testoCompleto = testoFonteLavorazionePos(voce);
  const schede = testoCompleto === null ? [] : suggerisciSchedePos(testoCompleto);
  const titolo = testoRicercaSchedePos(voce.titolo);
  return {
    schede,
    stato: schede.length === 1 ? "suggerita" as const : schede.length ? "ambigua" as const : "senza_modello" as const,
    collegata: indice.fonti.has(voce.chiave),
    // Same title is only a warning: distinct phases or source rows can need distinct cards.
    simili: (indice.titoli.get(titolo) ?? []).filter(l => !l.fonti.has(voce.chiave)).map(l => l.titolo),
  };
}

export interface SelezioneFontePos {
  voce: FonteLavorazionePos;
  standardId: string;
  assegnazione?: string;
}

/** All selected sources are validated before handing any new card to the editor. */
export function creaLavorazioniDaFontiPos(
  selezioni: SelezioneFontePos[], esistenti: Lavorazione[], ditte: string[], richiedeAssegnazione: boolean,
): Lavorazione[] {
  const usate = new Set(esistenti.flatMap(chiaviFontiLavorazionePos));
  const consentite = new Set(ditte.map(d => d.trim()).filter(Boolean));
  const nuove = selezioni.filter(({ voce }) => {
    if (usate.has(voce.chiave)) return false;
    usate.add(voce.chiave);
    return true;
  });
  for (const { voce, standardId, assegnazione } of nuove) {
    if (testoFonteLavorazionePos(voce) === null)
      throw new Error("Descrizione incompleta o oltre il limite: rileggi la voce prima di inserirla nel POS.");
    const chiavi = [
      ...(voce.faseId ? [chiaveFasePos(voce.faseId)] : []),
      ...(voce.computo?.voci.map(v => chiaveVoceComputoPos(voce.computo!.id, v.id)) ?? []),
    ];
    if (!voce.titolo.trim() || chiavi.length !== 1 || chiavi[0] !== voce.chiave)
      throw new Error("La fonte della lavorazione non è più disponibile. Riapri le proposte.");
    if (standardId && !SCHEDE_STANDARD_POS.some(s => s.id === standardId))
      throw new Error("La scheda standard selezionata non è disponibile.");
    if ((!assegnazione && richiedeAssegnazione) || (assegnazione && assegnazione !== "diretto"
      && (!assegnazione.startsWith("ditta:") || !consentite.has(assegnazione.slice(6)))))
      throw new Error("Indica chi svolge ogni lavorazione selezionata.");
  }
  return nuove.map<Lavorazione>(({ voce, standardId, assegnazione }) => {
    const standard = SCHEDE_STANDARD_POS.find(s => s.id === standardId);
    const l = standard ? nuovaDaSchedaStandard(standard, crypto.randomUUID()) : lavorazioneVuota(crypto.randomUUID());
    if (!standard) applicaValutazione(l, valutazioneDaElenchi(l));
    return {
      ...l, titolo: voce.titolo, fase_id: voce.faseId ?? null,
      origine: "modello", verificata: false,
      ...(voce.computo && { fonti_scheda: { ...l.fonti_scheda, computo: structuredClone(voce.computo) } }),
      ...(assegnazione?.startsWith("ditta:") && { svolgimento: "subappalto", svolgimento_con: assegnazione.slice(6) }),
    };
  });
}
