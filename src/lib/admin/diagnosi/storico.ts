import { day } from "./indicatori";
export type Series = Record<string, number | null>;
export type History = Record<string, Series>;
export function record(
  history: History,
  date: string,
  values: Series,
): History {
  const next: History = {};
  for (const [d, row] of Object.entries(history)) {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(d) &&
      d >= day(date, -180) &&
      d <= date &&
      row &&
      typeof row === "object"
    )
      next[d] = row;
  }
  next[date] = { ...next[date], ...values };
  return next;
}
// A parità di giorno della settimana. Nessuna interpolazione dei buchi.
export function trend(
  values: (number | null)[],
  threshold: number,
  lowerBad = false,
  percent = false,
  minimum = 0,
) {
  const end = values.length - 1,
    now = values[end],
    before = values[end - 1];
  const delta = now == null || before == null ? null : now - before;
  const direction =
    delta == null
      ? null
      : Math.abs(delta) < threshold
        ? 0
        : Math.sign(delta) * (lowerBad ? -1 : 1);
  const recent = values.slice(-6);
  const empty = {
    direction,
    delta,
    estimate: null as number | null,
    error: null as number | null,
    baseline: null as number | null,
  };
  if (
    recent.length < 6 ||
    !recent.every((v): v is number => v != null && Number.isFinite(v))
  )
    return empty;
  const project = (i: number) =>
    Math.min(
      percent ? 100 : Infinity,
      Math.max(minimum, recent[i] + (recent[i] - recent[i - 2]) / 2),
    );
  let error = 0,
    baseline = 0;
  for (let i = 2; i < 5; i++) {
    error += Math.abs(project(i) - recent[i + 1]);
    baseline += Math.abs(recent[i] - recent[i + 1]);
  }
  return {
    direction,
    delta,
    estimate: error < baseline ? project(5) : (null as number | null),
    error: error / 3,
    baseline: baseline / 3,
  };
}
