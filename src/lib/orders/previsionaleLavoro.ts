import { addDays, differenceInCalendarDays, format, isValid, parseISO } from "date-fns";
import type { GiornoLavorativo } from "./sottofasi";
import { plannedLaborCost } from "./laborEconomics";

export const INTERA_COMMESSA = "commessa";

export interface AmbitoLavoro {
  id: string;
  nome: string;
  faseId: string | null;
  voceId?: string | null;
  sottofaseId?: string | null;
  dal?: string | null;
  al?: string | null;
}

// L'ultima scelta prevale. Una fase intera comprende già tutte le sue voci.
export function selezionaLavorazione(albero: readonly AmbitoLavoro[], stato: { ids: string[]; attiva: string }, r: AmbitoLavoro, aggiungi: boolean) {
  const ids = stato.ids.filter(id => id !== r.id);
  if (aggiungi) {
    const incompatibili = new Set([INTERA_COMMESSA]);
    if (r.id === INTERA_COMMESSA) ids.length = 0;
    else if (r.id === r.faseId) {
      for (const a of albero) if (a.faseId === r.id) incompatibili.add(a.id);
    } else if (r.faseId) incompatibili.add(r.faseId);
    const nuove = [...ids.filter(id => !incompatibili.has(id)), r.id];
    return { ids: nuove, attiva: nuove.includes(stato.attiva) ? stato.attiva : r.id };
  }
  return { ids, attiva: ids.includes(stato.attiva) ? stato.attiva : ids[0] ?? stato.attiva };
}

export function incarichiSottofasi(ambiti: readonly AmbitoLavoro[], persone: string[], squadre: string[],
  presente: (id: string, tipo: "persona" | "squadra", ambito: AmbitoLavoro) => boolean | undefined) {
  const voci = ambiti.filter(a => a.sottofaseId);
  const gruppi = (ids: string[], tipo: "persona" | "squadra") => [...new Set(ids)].map(id => ({
    id, tipo, sottofaseIds: [...new Set(voci.filter(a => !presente(id, tipo, a)).map(a => a.sottofaseId!))],
  })).filter(g => g.sottofaseIds.length > 0);
  return [...gruppi(persone, "persona"), ...gruppi(squadre, "squadra")];
}

export function ambitiOperativi(scelte: readonly AmbitoLavoro[]): AmbitoLavoro[] {
  const fasi = new Set(scelte.filter((s) => s.id === s.faseId).map((s) => s.id));
  const visti = new Set<string>();
  return scelte.filter((s) => {
    if (s.id !== s.faseId && s.faseId && fasi.has(s.faseId)) return false;
    const chiave = s.sottofaseId ?? s.id;
    if (visti.has(chiave)) return false;
    visti.add(chiave);
    return true;
  });
}

export function vociDelSubappalto(scelte: readonly AmbitoLavoro[], albero: readonly AmbitoLavoro[]): string[] {
  const ids = new Set(scelte.flatMap((s) => s.voceId ? [s.voceId] : []));
  const fasi = new Set(scelte.filter((s) => s.id === s.faseId).map((s) => s.id));
  const intera = scelte.some((s) => s.id === INTERA_COMMESSA);
  for (const voce of albero) {
    if (voce.voceId && (intera || (voce.faseId && fasi.has(voce.faseId)))) ids.add(voce.voceId);
  }
  return [...ids];
}

export function giorniPrevisti(dal: string, al: string, lavorativo: GiornoLavorativo): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dal) || !/^\d{4}-\d{2}-\d{2}$/.test(al)) return null;
  const inizio = parseISO(dal);
  const fine = parseISO(al);
  if (!isValid(inizio) || !isValid(fine)) return null;
  const distanza = differenceInCalendarDays(fine, inizio);
  if (distanza < 0 || distanza >= 3650) return null;
  let giorni = 0;
  for (let i = 0; i <= distanza; i++) {
    if (lavorativo(format(addDays(inizio, i), "yyyy-MM-dd"))) giorni++;
  }
  return giorni;
}

export function previsionalePersone(
  persone: readonly { id: string; tariffa: number | null }[],
  orePerPersona: number,
  lavorazioni: number,
) {
  const uniche = [...new Map(persone.map((p) => [p.id, p])).values()];
  const ripartizione = Array.from({ length: lavorazioni }, (_, indice) => {
    const totale = Math.round(orePerPersona * 1_000_000);
    return (Math.floor(totale / lavorazioni) + Number(indice < totale % lavorazioni)) / 1_000_000;
  });
  let centesimi = 0;
  let mancanti = 0;
  for (const p of uniche) {
    const costi = ripartizione.map((ore) => plannedLaborCost(ore, p.tariffa));
    if (p.tariffa == null || costi.some((costo) => costo == null)) {
      mancanti++;
      continue;
    }
    for (const costo of costi) centesimi += Math.round((costo ?? 0) * 100);
  }
  return { costo: centesimi / 100, mancanti, ripartizione };
}

// La quota di una voce o di un incarico già presente non va riversata sulle
// altre fasi. Lo stesso elenco alimenta l'anteprima e le scritture.
export function nuoviIncarichiDiretti(
  ambiti: readonly AmbitoLavoro[], persone: readonly string[], quote: readonly number[],
  tariffe: ReadonlyMap<string, number | null> | undefined,
  presente: (persona: string, ambito: AmbitoLavoro) => boolean,
) {
  const righe: { persona: string; ambito: AmbitoLavoro; ore: number | null }[] = [];
  let centesimi = 0, microOre = 0, senzaStima = 0;
  const uniche = new Set(persone);
  ambiti.forEach((ambito, i) => {
    if (ambito.voceId || ambito.sottofaseId) return;
    for (const persona of uniche) {
      if (presente(persona, ambito)) continue;
      const ore = quote[i];
      const costo = ore > 0 ? plannedLaborCost(ore, tariffe?.get(persona)) : null;
      righe.push({ persona, ambito, ore: costo == null ? null : ore });
      if (costo == null) senzaStima++;
      else {
        centesimi += Math.round(costo * 100);
        microOre += Math.round(ore * 1e6);
      }
    }
  });
  return { righe, ore: microOre / 1e6, costo: centesimi / 100, senzaStima };
}
