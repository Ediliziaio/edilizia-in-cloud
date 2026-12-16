import { addDays, format, isValid, parseISO } from "date-fns";
import { mapClassicoStato } from "@/lib/preventivi/statoUnificato";

export const day = (date: string, offset = 0) =>
  format(addDays(parseISO(date), offset), "yyyy-MM-dd");
export const rome = (d: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(d);
function stamp(s: string | null) {
  if (!s || !isValid(parseISO(s))) return "";
  return s.length === 10 ? s : rome(parseISO(s));
}
export type Deal = {
  status: string;
  won_at: string | null;
  lost_at: string | null;
  source: string | null;
};
export type Quote = {
  id: string;
  parent_quote_id: string | null;
  status: string | null;
  created_at: string;
  revision_number: number | null;
  margine_pct_snapshot: number | null;
  totale_costo_interno: number | null;
};
export type Due = {
  direction: string;
  status: string;
  amount: number;
  paid_amount: number | null;
  due_date: string | null;
  tipo: string;
  is_previsionale: boolean | null;
};
export function sales(rows: Deal[], today: string, n: number) {
  const start = day(today, 1 - n),
    prior = day(start, -n);
  const bucket = () => ({ won: 0, total: 0, unknown: 0 });
  const now = bucket(),
    before = bucket();
  let missing = 0;
  for (const r of rows) {
    if (!["won", "lost"].includes(r.status)) continue;
    const d = stamp(r.status === "won" ? r.won_at : r.lost_at);
    if (!d || d > today) {
      missing++;
      continue;
    }
    if (d < prior) continue;
    const b = d >= start ? now : before;
    b.total++;
    if (r.status === "won") b.won++;
    if (!r.source?.trim()) b.unknown++;
  }
  const rate = (b: ReturnType<typeof bucket>) =>
    b.total ? (100 * b.won) / b.total : null;
  const a = rate(now),
    b = rate(before);
  return {
    now,
    before,
    missing,
    rate: a,
    previous: b,
    delta:
      a !== null &&
      b !== null &&
      !missing &&
      Math.min(now.total, before.total) >= 20
        ? a - b
        : null,
  };
}
export function margins(
  rows: Quote[],
  today: string,
  n: number,
  target: number,
) {
  const byId = new Map(rows.map((q) => [q.id, q])),
    latest = new Map<string, Quote>();
  let invalid = 0;
  for (const q of rows) {
    let root = q;
    const visited = new Set<string>();
    while (
      root.parent_quote_id &&
      byId.has(root.parent_quote_id) &&
      !visited.has(root.id)
    ) {
      visited.add(root.id);
      root = byId.get(root.parent_quote_id)!;
    }
    if (visited.has(root.id) || !stamp(q.created_at)) {
      invalid++;
      continue;
    }
    const key = root.parent_quote_id || root.id;
    const old = latest.get(key);
    const diff = (q.revision_number ?? 0) - (old?.revision_number ?? 0);
    if (
      !old ||
      diff > 0 ||
      (!diff &&
        (q.created_at > old.created_at ||
          (q.created_at === old.created_at && q.id > old.id)))
    )
      latest.set(key, q);
  }
  const from = day(today, 1 - n);
  const accepted = [...latest.values()].filter(
    (q) =>
      mapClassicoStato(q.status) === "vinto" &&
      stamp(q.created_at) >= from &&
      stamp(q.created_at) <= today,
  );
  const pct = accepted
    .filter(
      (q) =>
        q.totale_costo_interno != null &&
        q.totale_costo_interno > 0 &&
        q.margine_pct_snapshot != null &&
        Number.isFinite(q.margine_pct_snapshot) &&
        q.margine_pct_snapshot <= 100,
    )
    .map((q) => q.margine_pct_snapshot!)
    .sort((a, b) => a - b);
  const i = Math.floor(pct.length / 2);
  return {
    total: accepted.length,
    valid: pct.length,
    invalid,
    below: pct.filter((x) => x < target).length,
    loss: pct.filter((x) => x < 0).length,
    median: pct.length ? (pct[i] + pct[pct.length - 1 - i]) / 2 : null,
  };
}
export function cash(rows: Due[], today: string, n: number, delay = 0) {
  let incoming = 0,
    outgoing = 0,
    lateIn = 0,
    lateOut = 0,
    tax = 0,
    invalid = 0,
    open = 0,
    undated = 0,
    min = 0,
    minDate = "";
  const end = day(today, n - 1),
    daily = new Map<string, number>();
  for (const r of rows) {
    if (r.is_previsionale || r.status === "pagata" || r.status === "annullata")
      continue;
    const amount = Math.round(r.amount * 100),
      paid = Math.round((r.paid_amount ?? 0) * 100);
    if (
      !["da_pagare", "parziale"].includes(r.status) ||
      !["entrata", "uscita"].includes(r.direction) ||
      !Number.isSafeInteger(amount) ||
      !Number.isSafeInteger(paid) ||
      amount <= 0 ||
      paid < 0 ||
      paid >= amount ||
      (r.status === "parziale" && !paid)
    ) {
      invalid++;
      continue;
    }
    const date = stamp(r.due_date),
      value = amount - paid,
      credit = r.direction === "entrata";
    if (!date) {
      undated++;
      continue;
    }
    if (date < today) {
      if (credit) lateIn += value;
      else lateOut += value;
      continue;
    }
    const when = credit ? day(date, delay) : date;
    if (when > end) continue;
    open++;
    if (credit) incoming += value;
    else {
      outgoing += value;
      if (r.tipo === "scadenza_fiscale") tax += value;
    }
    daily.set(when, (daily.get(when) ?? 0) + (credit ? value : -value));
  }
  let balance = 0;
  for (const d of [...daily.keys()].sort()) {
    balance += daily.get(d)!;
    if (balance < min) {
      min = balance;
      minDate = d;
    }
  }
  return {
    incoming,
    outgoing,
    net: incoming - outgoing,
    lateIn,
    lateOut,
    tax,
    open,
    invalid,
    undated,
    min,
    minDate,
  };
}

export type Job = {
  preventivo_totale: number | null;
  consuntivo: number | null;
  margine: number | null;
  movimenti_magazzino_senza_costo: number | null;
};
export function jobMargins(rows: Job[], target: number) {
  let revenue = 0,
    cost = 0,
    valid = 0,
    below = 0,
    loss = 0;
  for (const r of rows) {
    const [a, b, m] = [r.preventivo_totale, r.consuntivo, r.margine].map((x) =>
      x == null ? NaN : Math.round(x * 100),
    );
    if (
      ![a, b, m].every(Number.isSafeInteger) ||
      a <= 0 ||
      b <= 0 ||
      Math.abs(a - b - m) > 2 ||
      r.movimenti_magazzino_senza_costo !== 0
    )
      continue;
    valid++;
    revenue += a;
    cost += b;
    if ((a - b) * 100 < target * a) below++;
    if (b > a) loss++;
  }
  return {
    revenue,
    cost,
    valid,
    below,
    loss,
    rate: valid ? (100 * (revenue - cost)) / revenue : null,
  };
}
