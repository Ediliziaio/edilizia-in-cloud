import { differenceInCalendarDays, parseISO } from "date-fns";
import type { DashboardTask } from "./dashboardTasks";
import type { Edge } from "./piano";

/** Stima minima a calendario. Un predecessore finisce prima dell'inizio del successivo. */
export function rischiPiano(
  rows: DashboardTask[],
  edges: Edge[],
  today: string,
) {
  const indice = new Map(rows.map((r) => [r.id, r]));
  const figli = new Map<string, string[]>(),
    entrate = new Map(rows.map((r) => [r.id, 0]));
  for (const [a, b] of edges) {
    if (!indice.has(a) || !indice.has(b)) continue;
    if (!figli.has(a)) figli.set(a, []);
    figli.get(a)!.push(b);
    entrate.set(b, entrate.get(b)! + 1);
  }
  const giorni = (a: string, b: string) =>
    differenceInCalendarDays(
      parseISO(a.slice(0, 10)),
      parseISO(b.slice(0, 10)),
    );
  const coda = rows.filter((r) => !entrate.get(r.id));
  const ritardi = new Map<string, number>();
  for (const r of coda) {
    const fine = r.due_date;
    const ritardo = fine
      ? Math.max(0, giorni(today, fine), ritardi.get(r.id) ?? 0)
      : 0;
    ritardi.set(r.id, ritardo);
    for (const id of figli.get(r.id) ?? []) {
      const next = indice.get(id)!;
      if (fine && next.planned_start && next.due_date) {
        const slittamento = ritardo + giorni(fine, next.planned_start) + 1;
        ritardi.set(id, Math.max(ritardi.get(id) ?? 0, slittamento));
      }
      entrate.set(id, entrate.get(id)! - 1);
      if (!entrate.get(id)) coda.push(next);
    }
  }
  if (coda.length !== rows.length) return null;
  return rows
    .map((row) => ({
      row,
      giorni: ritardi.get(row.id)!,
      successive: figli.get(row.id)?.length ?? 0,
    }))
    .filter((x) => x.giorni > 0)
    .sort((a, b) => b.successive - a.successive || b.giorni - a.giorni);
}
