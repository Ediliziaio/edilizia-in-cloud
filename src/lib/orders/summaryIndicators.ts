import { costiDelLavoro } from "@/lib/marginalita/fasceMargine";
import type { OrderMarginRow } from "./listScope";

/** Margine ponderato sul venduto netto; i costi mancanti non sono un utile del 100%. */
export function directMarginSummary(rows: readonly OrderMarginRow[], ids: ReadonlySet<string>) {
  let revenue = 0, costs = 0, count = 0, missing = 0;
  const byId = new Map(rows.filter(row => row.id).map(row => [row.id!, row]));
  for (const id of ids) {
    const row = byId.get(id);
    if (!row || row.preventivo_totale == null || row.consuntivo == null
      || !Number.isFinite(row.preventivo_totale) || !Number.isFinite(row.consuntivo)
      || row.preventivo_totale <= 0 || costiDelLavoro(row) <= 0) { missing++; continue; }
    revenue += row.preventivo_totale;
    costs += row.consuntivo;
    count++;
  }
  const margin = count ? revenue - costs : null;
  return { revenue, costs, margin, percentage: revenue > 0 ? ((revenue - costs) / revenue) * 100 : null, count, missing };
}

/**
 * Margine cantieri A FINE LAVORI (07/12/2026). Il margine sui soli costi registrati premia i
 * cantieri aperti: ricavo intero, costi a metà (Demo 2: 39% contro 3,2% sulle commesse finite).
 * Qui una commessa aperta conta con il costo che avrà a fine lavori: il più alto tra il registrato
 * e il costo previsto delle lavorazioni. Senza un previsto completo resta fuori, e si dice quante.
 * Una commessa finita conta con i costi veri, se ne ha. Le provvigioni si aggiungono al previsto, che non le ha dentro;
 * da sole non bastano a dire che i costi ci sono.
 */
export function margineCantieriAFine(
  rows: readonly OrderMarginRow[],
  ids: ReadonlySet<string>,
  previsti: ReadonlyMap<string, { costo: number; parziale: boolean }>,
  completate: ReadonlySet<string>,
) {
  let revenue = 0, costs = 0, count = 0, apertePrevisto = 0, senzaPrevisto = 0, finiteSenzaCosti = 0;
  const byId = new Map(rows.filter(row => row.id).map(row => [row.id!, row]));
  for (const id of ids) {
    const row = byId.get(id);
    const ricavo = Number(row?.preventivo_totale);
    if (!row || !Number.isFinite(ricavo) || ricavo <= 0) continue;
    const registrati = Math.max(0, Number(row.consuntivo) || 0);
    const lavoro = costiDelLavoro(row);
    let costo: number;
    if (completate.has(id)) {
      if (lavoro <= 0) { finiteSenzaCosti++; continue; }
      costo = registrati;
    } else {
      const previsto = previsti.get(id);
      if (!previsto || previsto.costo <= 0 || previsto.parziale) { senzaPrevisto++; continue; }
      costo = Math.max(lavoro, previsto.costo) + Math.max(0, Number(row.costo_provvigioni) || 0);
      apertePrevisto++;
    }
    revenue += ricavo;
    costs += costo;
    count++;
  }
  return {
    revenue, costs, count, apertePrevisto, senzaPrevisto, finiteSenzaCosti,
    margin: count ? revenue - costs : null,
    percentage: revenue > 0 ? ((revenue - costs) / revenue) * 100 : null,
  };
}

/** Debiti registrati: esclude impegni senza fattura e prestazioni ancora da maturare. */
export function registeredPayables(rows: readonly { stato: string; residuo: number }[]) {
  return rows.reduce((sum, row) => ["scaduto", "da_pagare", "parziale"].includes(row.stato)
    && Number.isFinite(row.residuo) ? sum + Math.max(0, row.residuo) : sum, 0);
}

/** Incassato e residuo condividono una scheda; il posto libero rende visibile il venduto. */
export function groupedSummaryCards<T extends string>(cards: readonly T[]): (T | "venduto")[] {
  if (!cards.includes("incassato" as T) || !cards.includes("da_incassare" as T)) return [...cards];
  const grouped = cards.filter(id => id !== "da_incassare");
  return grouped.includes("venduto" as T) ? grouped : ["venduto", ...grouped];
}

/** Scorporo per singola commessa: le aliquote diverse non vanno sostituite con una media fissa. */
export function netOrderTotals(rows: readonly { sold: number; collected: number; pending: number; vatRate: number | null }[]) {
  const totals = { sold: 0, collected: 0, pending: 0 };
  let missing = 0;
  for (const row of rows) {
    if (row.vatRate == null || !Number.isFinite(row.vatRate) || row.vatRate < 0) {
      if (row.sold !== 0 || row.collected !== 0 || row.pending !== 0) missing++;
      continue;
    }
    for (const key of ["sold", "collected", "pending"] as const) totals[key] += Math.round(row[key] / (1 + row.vatRate / 100) * 100);
  }
  return { sold: missing ? null : totals.sold / 100, collected: missing ? null : totals.collected / 100, pending: missing ? null : totals.pending / 100, missing };
}
