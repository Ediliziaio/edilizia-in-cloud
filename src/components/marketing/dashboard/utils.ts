/**
 * Shared formatters and utilities for the Marketing Dashboard components.
 * Centralized to avoid duplication across KPI cards, tables, and charts.
 */

import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";

const currencyFormatter = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0, useGrouping: "always" });

const numberFormatter = new Intl.NumberFormat("it-IT");

/** Format a number as Italian-locale number */
export const fmt = (n: number): string => numberFormatter.format(n);

/** Format a number as EUR currency (no decimals) */
export const fmtCur = (n: number): string => currencyFormatter.format(n);

/** Segno di «nessun dato»: un tasso senza base o un importo che non si può calcolare. */
export const NESSUN_DATO = "—";

/** Format a KPI value based on its type. `null` = nessun dato → «—», mai 0. */
export function formatValue(value: number | null | undefined, format: "number" | "currency" | "percent"): string {
  if (value == null || !Number.isFinite(value)) return NESSUN_DATO;
  if (format === "currency") return fmtCur(value);
  if (format === "percent") return `${value}%`;
  return fmt(value);
}

/**
 * Variazione rispetto al periodo precedente, con la regola comune
 * (`variazionePercentuale`): senza un dato o con base 0 non c'è variazione
 * (`null`), non «+100%». `value` è il valore assoluto arrotondato, il verso sta
 * in `direction`.
 */
export function calcDelta(
  curr: number | null | undefined,
  prev: number | null | undefined,
): { value: number; direction: "up" | "down" | "flat" } | null {
  const delta = variazionePercentuale(curr, prev);
  if (delta === null) return null;
  return {
    value: Math.abs(Math.round(delta)),
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
  };
}

/** Safely format a duration in seconds to human-readable "Xm Ys" */
export function formatDuration(seconds: number): string {
  if (!seconds) return "0s";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
