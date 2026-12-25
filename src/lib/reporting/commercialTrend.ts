// ============================================================================
// commercialTrend — serie temporale + confronto periodi per la reportistica
// CRM-vendite. Lavora su un RANGE esplicito {from, to} + granularità (giorno/
// settimana/mese). Le righe arrivano già filtrate alla finestra dal hook.
// Stesse unità della lib report (importi euro → cents ×100). Date in locale.
// ============================================================================
import {
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  eachWeekOfInterval,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { it } from "date-fns/locale";

import { sommaVisibile } from "@/lib/numberUtils";
import { mediaPesata, variazionePercentuale } from "@/lib/kpi/definizioniComuni";

import {
  isDraftOnlyQuote,
  type CommercialContactRow,
  isWonStatus,
  quoteMarginPesato,
  type CommercialOpportunityRow,
  type CommercialQuoteRow,
} from "@/lib/reporting/commercialPerformanceReport";

export interface CommercialTrendRows {
  contacts: CommercialContactRow[];
  quotes: CommercialQuoteRow[];
  /** Le opportunità vinte nel periodo (`venditeDelPeriodo`). */
  vendite: CommercialOpportunityRow[];
}

/**
 * Una vendita è un'opportunità vinta, datata dal giorno in cui è stata vinta: la stessa regola di «Venditori», di «Oggi» e
 * della dashboard Marketing. Fino al 25/12/2026 qui si contavano le commesse collegate a un preventivo, e la stessa azienda
 * leggeva 0 € in questa scheda e 317.200 € in quella accanto.
 */
export function venditeDelPeriodo<T extends CommercialOpportunityRow>(opportunita: readonly T[], da: Date, a: Date): T[] {
  return opportunita.filter((o) => {
    const quando = isWonStatus(o.status) ? parseDate(o.won_at) : null;
    return quando !== null && quando >= da && quando <= a;
  });
}

/** Quanto valgono, in centesimi. `null` se anche una sola non si può vedere: una somma parziale sembrerebbe quella vera. */
export function valoreVendite(vendite: readonly CommercialOpportunityRow[]): number | null {
  return sommaVisibile(vendite.map((o) => (o.value_visible === false ? null : toCents(o.value))));
}

export type TimeGranularity = "day" | "week" | "month";

export interface CommercialTrendPoint {
  key: string; // ISO della data di inizio bucket (stabile per chart key)
  label: string;
  lead: number;
  preventivi: number;
  vinte: number;
  fatturatoCents: number | null;
  marginePct: number | null; // margine % medio dei preventivi nel bucket
}

export type CommercialTrendMetric = "fatturatoCents" | "preventivi" | "lead" | "vinte" | "marginePct";

function toCents(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function roundOne(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Granularità sensata di default in base alla durata del range. */
export function autoGranularity(from: Date, to: Date): TimeGranularity {
  const days = Math.max(1, differenceInCalendarDays(to, from));
  if (days <= 31) return "day";
  if (days <= 180) return "week";
  return "month";
}

/** Conta/somma le righe (già filtrate al range) in ciascun bucket temporale. */
export function buildCommercialTrend(
  rows: CommercialTrendRows,
  range: { from: Date; to: Date; granularity?: TimeGranularity },
): CommercialTrendPoint[] {
  const { from, to } = range;
  const granularity = range.granularity ?? autoGranularity(from, to);

  const bucketStarts =
    granularity === "month"
      ? eachMonthOfInterval({ start: startOfMonth(from), end: to })
      : granularity === "week"
        ? eachWeekOfInterval({ start: startOfWeek(from, { weekStartsOn: 1 }), end: to }, { weekStartsOn: 1 })
        : eachDayOfInterval({ start: startOfDay(from), end: to });

  if (bucketStarts.length === 0) return [];

  const labelFmt = granularity === "month" ? "MMM yy" : "d MMM";
  const points: CommercialTrendPoint[] = bucketStarts.map((bucketStart) => ({
    key: bucketStart.toISOString(),
    label: format(bucketStart, labelFmt, { locale: it }),
    lead: 0,
    preventivi: 0,
    vinte: 0,
    fatturatoCents: 0,
    marginePct: null as null,
  }));
  // margine % e valore di ogni preventivo del periodo: la media si pesa sul
  // valore (un preventivo da 100.000 € non conta quanto uno da 1.000 €), come il
  // «margine medio» in cima al report. Prima era la media semplice delle percentuali.
  const margini: Array<Array<{ pct: number; valore: number }>> = bucketStarts.map((): Array<{ pct: number; valore: number }> => []);

  const edges = bucketStarts.map((d) => d.getTime());
  const findBucket = (date: Date | null): number => {
    if (!date) return -1;
    const t = date.getTime();
    if (t < edges[0]) return -1;
    let idx = -1;
    for (let i = 0; i < edges.length; i++) {
      if (edges[i] <= t) idx = i;
      else break;
    }
    return idx;
  };

  for (const c of rows.contacts) {
    const i = findBucket(parseDate(c.created_at));
    if (i >= 0) points[i].lead += 1;
  }
  // 15/11/2026: le bozze mai inviate non sono preventivi emessi, come nel riquadro in cima
  // (sullo stesso periodo la pagina diceva 96 sopra e 105 nel confronto).
  for (const q of rows.quotes) {
    if (isDraftOnlyQuote(q)) continue;
    const i = findBucket(parseDate(q.created_at));
    if (i >= 0) {
      points[i].preventivi += 1;
      const m = quoteMarginPesato(q);
      if (m) margini[i].push(m);
    }
  }
  for (const o of rows.vendite) {
    const i = findBucket(parseDate(o.won_at));
    if (i >= 0) {
      const p = points[i];
      p.vinte += 1;
      p.fatturatoCents = p.fatturatoCents === null || o.value_visible === false ? null : p.fatturatoCents + toCents(o.value);
    }
  }

  points.forEach((p, i) => {
    const m = mediaPesata(margini[i], (r) => r.pct, (r) => r.valore);
    p.marginePct = m === null ? null : roundOne(m);
  });

  return points;
}

export interface PeriodComparisonMetric {
  key: CommercialTrendMetric;
  label: string;
  money?: boolean;
  /** `null` quando l'importo non si può vedere: si scrive «—». */
  current: number | null;
  previous: number | null;
  deltaPct: number | null; // null se il periodo di confronto è a zero
}

/** Aggrega le righe di un periodo (già filtrate alla finestra dal hook). */
function aggregatePeriod(rows: CommercialTrendRows) {
  return {
    lead: rows.contacts.length,
    preventivi: rows.quotes.filter((q) => !isDraftOnlyQuote(q)).length,
    vinte: rows.vendite.length,
    fatturatoCents: valoreVendite(rows.vendite),
  };
}

/**
 * Confronto del periodo corrente vs un periodo di base (precedente o anno scorso).
 * Ogni set di righe è già filtrato alla sua finestra dal hook → qui si aggrega e basta.
 */
export function buildPeriodComparison(
  current: CommercialTrendRows,
  baseline: CommercialTrendRows,
): PeriodComparisonMetric[] {
  const cur = aggregatePeriod(current);
  const prev = aggregatePeriod(baseline);
  // regola comune: base 0 = nessuna variazione (null), non +100%
  const delta = (c: number | null, p: number | null) => {
    const v = c === null || p === null ? null : variazionePercentuale(c, p);
    return v === null ? null : roundOne(v);
  };
  return [
    { key: "fatturatoCents", label: "Venduto", money: true, current: cur.fatturatoCents, previous: prev.fatturatoCents, deltaPct: delta(cur.fatturatoCents, prev.fatturatoCents) },
    { key: "preventivi", label: "Preventivi", current: cur.preventivi, previous: prev.preventivi, deltaPct: delta(cur.preventivi, prev.preventivi) },
    { key: "lead", label: "Lead", current: cur.lead, previous: prev.lead, deltaPct: delta(cur.lead, prev.lead) },
    { key: "vinte", label: "Vendite", current: cur.vinte, previous: prev.vinte, deltaPct: delta(cur.vinte, prev.vinte) },
  ];
}

export const TREND_METRICS: Array<{ key: CommercialTrendMetric; label: string; money?: boolean; percent?: boolean }> = [
  { key: "fatturatoCents", label: "Venduto", money: true },
  { key: "preventivi", label: "Preventivi" },
  { key: "lead", label: "Lead" },
  { key: "vinte", label: "Vendite" },
  { key: "marginePct", label: "Margine %", percent: true },
];
