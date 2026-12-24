import { nuovoId, senzaCollegamento, spostaGiorno, type Giornata, type Intervento } from "./giornata";

export const MAX_GIORNI_PERIODO = 62;
export const GIORNI_PER_PAGINA = 7;
export const RIGHE_PER_PAGINA = 50;
export interface ComandoPeriodo {
  id: string; azione: "sposta" | "sostituisci" | "ripeti"; personaId?: string; sostitutoId?: string;
  dal?: string; al?: string; destinazione?: string; giorniSettimana?: number[];
}
export interface RigaPeriodo { chiave: string; giorno: string; intervento: Intervento; versione: number }
export type OperazionePeriodo =
  | { azione: "sposta"; destinazione: string }
  | { azione: "sostituisci"; personaId: string; sostitutoId: string }
  | { azione: "ripeti"; dal: string; al: string; giorniSettimana: number[] };
export interface PianoPeriodo { giornate: Giornata[]; attivita: number; copie: number }

export function dataPeriodoValida(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`))
    && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
export function giorniIntervallo(dal: string, al: string): string[] {
  if (!dataPeriodoValida(dal) || !dataPeriodoValida(al) || al < dal) throw new Error("Scegli un intervallo di date valido.");
  const numero = Math.round((Date.parse(`${al}T12:00:00Z`) - Date.parse(`${dal}T12:00:00Z`)) / 86_400_000) + 1;
  if (numero > MAX_GIORNI_PERIODO) throw new Error(`L’intervallo può contenere al massimo ${MAX_GIORNI_PERIODO} giorni.`);
  return Array.from({ length: numero }, (_, n) => spostaGiorno(dal, n));
}
export function paginaGiorniPeriodo(giorni: string[], pagina: number): string[] {
  return giorni.slice(Math.max(0, pagina) * GIORNI_PER_PAGINA, (Math.max(0, pagina) + 1) * GIORNI_PER_PAGINA);
}
export function righeGiornatePeriodo(giornate: Array<{ giorno: string; giornata: Giornata | null; versione: number }>): RigaPeriodo[] {
  return giornate.flatMap(g => (g.giornata?.interventi ?? []).map(i => ({ chiave: `${g.giorno}:${i.id}`, giorno: g.giorno, intervento: i, versione: g.versione })));
}

/** Le date di una ripetizione: i giorni della settimana scelti, tolte le feste e le chiusure dell'azienda (che si dicono a parte). */
export function dateRipetizione(op: Extract<OperazionePeriodo, { azione: "ripeti" }>, chiusure: ReadonlySet<string> = new Set()): { date: string[]; chiuse: string[] } {
  const scelte = giorniIntervallo(op.dal, op.al).filter(d => op.giorniSettimana.includes(new Date(`${d}T12:00:00Z`).getUTCDay()));
  return { date: scelte.filter(d => !chiusure.has(d)), chiuse: scelte.filter(d => chiusure.has(d)) };
}

export function giorniOperazionePeriodo(righe: RigaPeriodo[], op: OperazionePeriodo, oggi: string, chiusure?: ReadonlySet<string>): string[] {
  if (!righe.length) throw new Error("Seleziona almeno un’attività.");
  if (new Set(righe.map(r => r.chiave)).size !== righe.length || righe.some(r => !dataPeriodoValida(r.giorno))) throw new Error("La selezione delle attività non è valida.");
  const origine = [...righe.map(r => r.giorno)].sort()[0];
  const coinvolti = new Set(righe.map(r => r.giorno));
  if (op.azione === "sposta") {
    if (!dataPeriodoValida(op.destinazione)) throw new Error("Scegli la nuova data della prima attività selezionata.");
    const delta = Math.round((Date.parse(`${op.destinazione}T12:00:00Z`) - Date.parse(`${origine}T12:00:00Z`)) / 86_400_000);
    if (!delta) throw new Error("Scegli una data diversa da quella di partenza.");
    for (const r of righe) coinvolti.add(spostaGiorno(r.giorno, delta));
  } else if (op.azione === "sostituisci") {
    if (!op.personaId || !op.sostitutoId || op.personaId === op.sostitutoId) throw new Error("Scegli due persone diverse.");
    if (righe.some(r => r.giorno < oggi)) throw new Error("La sostituzione si applica soltanto alle attività di oggi o future.");
    if (!righe.some(r => r.intervento.persone.includes(op.personaId))) throw new Error("La persona da sostituire non è nelle attività selezionate.");
  } else {
    if (!op.giorniSettimana.length || op.giorniSettimana.some(n => !Number.isInteger(n) || n < 0 || n > 6)) throw new Error("Scegli almeno un giorno della settimana.");
    const { date, chiuse } = dateRipetizione(op, chiusure);
    if (!date.length) throw new Error(chiuse.length ? "Nel periodo scelto l’azienda è chiusa: ci sono solo feste o giorni di chiusura." : "Nel periodo non ci sono date nei giorni della settimana scelti.");
    for (const d of date) coinvolti.add(d);
  }
  if (coinvolti.size > MAX_GIORNI_PERIODO) throw new Error("L’operazione coinvolge più di 62 giornate. Riduci la selezione o la durata.");
  return [...coinvolti].sort();
}

const copiaIntervento = (i: Intervento): Intervento => ({ ...i, persone: [...i.persone], mezzi: [...i.mezzi], esterni: i.esterni ? [...i.esterni] : undefined });
function impronta(i: Intervento): string {
  return JSON.stringify([i.tipo, i.orderId, i.fonteId ?? null, i.faseId, i.titolo, i.inizio, i.fine, i.momento ?? null,
    [...i.persone].sort(), [...i.mezzi].sort(), [...(i.esterni ?? [])].sort(), i.note, i.servono ?? null, [...(i.richiede ?? [])].sort()]);
}
/** Merge sugli snapshot verificati: mai sostituire gli altri interventi di una
 * giornata per ricostruirla solo con ciò che era selezionato. */
export function preparaOperazionePeriodo(righe: RigaPeriodo[], op: OperazionePeriodo, precedenti: Record<string, Giornata>, oggi: string, chiusure?: ReadonlySet<string>): PianoPeriodo {
  const giorni = giorniOperazionePeriodo(righe, op, oggi, chiusure);
  const mappa = new Map<string, Giornata>();
  for (const d of giorni) {
    const g = precedenti[d];
    if (!g || g.giorno !== d || !Array.isArray(g.interventi)) throw new Error("Manca una giornata di riferimento. Aggiorna l’anteprima.");
    mappa.set(d, { ...g, interventi: g.interventi.map(copiaIntervento) });
  }
  for (const r of righe) if (!mappa.get(r.giorno)?.interventi.some(i => i.id === r.intervento.id)) throw new Error("Un’attività selezionata è cambiata. Aggiorna la selezione.");
  let copie = 0;
  const aggiungi = (data: string, i: Intervento, uguale = (x: Intervento) => impronta(x) === impronta(i)) => {
    const target = mappa.get(data)!;
    if (target.interventi.some(uguale)) return;
    target.interventi.push({ ...copiaIntervento(i), id: nuovoId() }); copie++;
  };
  if (op.azione === "sposta") {
    const primo = [...righe.map(r => r.giorno)].sort()[0];
    const delta = Math.round((Date.parse(`${op.destinazione}T12:00:00Z`) - Date.parse(`${primo}T12:00:00Z`)) / 86_400_000);
    // Togliere prima tutte le origini evita che un'attività copiata al giorno
    // seguente sia scambiata per un'altra origine selezionata nella catena.
    for (const r of righe) mappa.get(r.giorno)!.interventi = mappa.get(r.giorno)!.interventi.filter(i => i.id !== r.intervento.id);
    for (const r of righe) aggiungi(spostaGiorno(r.giorno, delta), r.intervento);
  } else if (op.azione === "sostituisci") {
    const chiavi = new Set(righe.map(r => r.chiave));
    for (const g of mappa.values()) g.interventi = g.interventi.map(i => chiavi.has(`${g.giorno}:${i.id}`) && i.persone.includes(op.personaId)
      ? { ...i, persone: [...new Set(i.persone.map(p => p === op.personaId ? op.sostitutoId : p))], capoId: i.capoId === op.personaId ? op.sostitutoId : i.capoId } : i);
  } else {
    // Un'assistenza o un sopralluogo in agenda sta in un giorno solo: la ripetizione è un lavoro slegato, e non raddoppia chi c'è già.
    for (const d of dateRipetizione(op, chiusure).date) {
      for (const r of righe) {
        const copia = senzaCollegamento(r.intervento);
        if (r.giorno !== d) aggiungi(d, copia, x => impronta(senzaCollegamento(x)) === impronta(copia));
      }
    }
  }
  const giornate = [...mappa.values()].filter(g => JSON.stringify(g) !== JSON.stringify(precedenti[g.giorno]));
  if (!giornate.length) throw new Error("Le attività richieste sono già presenti: nessuna modifica necessaria.");
  if (giornate.some(g => g.interventi.length > 300) || giornate.reduce((n, g) => n + g.interventi.length, 0) > 1500) throw new Error("Troppi interventi in una sola operazione. Riduci la selezione.");
  return { giornate, attivita: righe.length, copie };
}

export interface GruppoCantiereSettimana { id: string; nome: string; perGiorno: Map<string, Intervento[]> }
export function gruppiCantieriSettimana(giornate: Array<{ giorno: string; giornata: Giornata | null }>): GruppoCantiereSettimana[] {
  const gruppi = new Map<string, GruppoCantiereSettimana>();
  for (const g of giornate) for (const i of g.giornata?.interventi ?? []) {
    const id = i.orderId ?? "senza-cantiere";
    const gruppo = gruppi.get(id) ?? { id, nome: i.orderId ? i.codice || i.titolo : "Altre attività", perGiorno: new Map<string, Intervento[]>() };
    gruppo.perGiorno.set(g.giorno, [...(gruppo.perGiorno.get(g.giorno) ?? []), i]); gruppi.set(id, gruppo);
  }
  return [...gruppi.values()].sort((a, b) => a.nome.localeCompare(b.nome, "it", { numeric: true }));
}
