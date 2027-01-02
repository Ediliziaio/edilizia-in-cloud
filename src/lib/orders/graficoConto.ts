import type { PrevisioneAFinire } from "./previsioneAFinire";

const cent = (n: number) => Math.round(n * 100);
export function composizioneCosti(p: PrevisioneAFinire, finale: boolean) {
  const voci = p.voci
    .map((v) => ({
      ...v,
      importo: (cent(v.consuntivo ?? 0) + (finale ? cent(v.coperto) + cent(v.libero ?? 0) : 0)) / 100,
    }))
    .filter((v) => v.importo !== 0 || (v.budget ?? 0) > 0 || (finale && v.libero == null))
    .sort((a, b) => b.importo - a.importo);
  const totale = voci.reduce((s, v) => s + cent(v.importo), 0) / 100;
  // Gli storni riducono il totale. Non rappresentarli come fette positive.
  const torta = totale > 0 && !voci.some((v) => v.importo < 0);
  return { voci, totale, torta, parziale: finale && p.costiDiretti.finale == null };
}

export function scenarioGrafico(p: PrevisioneAFinire, extra: number) {
  const ricavo = p.ricavi.finale;
  const costo = (cent(p.costiFinaliNoti) + cent(extra)) / 100;
  const diretto = ricavo == null ? null : (cent(ricavo) - cent(costo)) / 100;
  const dopo =
    diretto == null || p.struttura.finale == null ? null : (cent(diretto) - cent(p.struttura.finale)) / 100;
  return { ricavo, costo, diretto, dopo, parziale: p.costiDiretti.finale == null };
}

export type PuntoConto = { giorno: string; valore: number | null };
export function periodoGrafico(giorno: string, mese: boolean) {
  if (mese) return giorno.slice(0, 7);
  const d = new Date(giorno + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// SAL e margine sono fotografie, i rapportini sono movimenti.
export function serieGrafico(punti: PuntoConto[], mese: boolean, cumula = false) {
  const perPeriodo = new Map<string, PuntoConto>();
  let somma = 0;
  let incompleto = false;
  for (const p of [...punti].sort((a, b) => a.giorno.localeCompare(b.giorno))) {
    if (!/^\d{4}-\d\d-\d\d$/.test(p.giorno) || !Number.isFinite(Date.parse(p.giorno))) continue;
    const valido = p.valore != null && Number.isFinite(Number(p.valore));
    if (!valido) incompleto = true;
    if (valido) somma += cent(Number(p.valore));
    const valore = cumula ? (incompleto ? null : somma / 100) : valido ? Number(p.valore) : null;
    perPeriodo.set(periodoGrafico(p.giorno, mese), { giorno: p.giorno, valore });
  }
  return perPeriodo;
}

// A una data con movimenti di un'altra serie il cumulato documentato non si azzera.
// Le fotografie di SAL e margine restano invece soltanto sulle date osservate.
export function progressiviGrafico(dati: Map<string, PuntoConto>, periodi: string[]) {
  const progressivi = new Map<string, PuntoConto>();
  let precedente: PuntoConto | undefined;
  for (const periodo of periodi) {
    precedente = dati.get(periodo) ?? precedente;
    if (precedente) progressivi.set(periodo, precedente);
  }
  return progressivi;
}
