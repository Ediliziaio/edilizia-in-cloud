import type { DashboardTask } from "./dashboardTasks";
import { shiftWorkDay } from "@/lib/campo/workDay";
export type Edge = [string, string];
export type DragMode = "move" | "start" | "end";
export function planDates(
  rows: DashboardTask[],
  edges: Edge[],
  id: string,
  delta: number,
  mode: DragMode,
  cascade: boolean,
) {
  const reachable = new Set([id]);
  if (cascade) {
    const children = new Map<string, string[]>();
    for (const [from, to] of edges) {
      if (!children.has(from)) children.set(from, []);
      children.get(from)!.push(to);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    function visit(key: string) {
      if (visiting.has(key)) throw Error("Ciclo nelle dipendenze. Correggi il piano prima di spostare le attività.");
      if (visited.has(key)) return;
      if (reachable.size > 100) throw Error("Sposta al massimo 100 attività insieme.");
      visiting.add(key);
      for (const child of children.get(key) ?? []) {
        reachable.add(child);
        visit(child);
      }
      visiting.delete(key);
      visited.add(key);
    }
    visit(id);
  }
  const lookup = new Map(rows.map((r) => [r.id, r]));
  return [...reachable].map((key) => {
    const row = lookup.get(key);
    if (!row || !row.updated_at)
      throw Error("Una scheda collegata non è disponibile. Aggiorna il piano.");
    const originalStart = row.planned_start?.slice(0, 10),
      originalEnd = row.due_date?.slice(0, 10);
    if (!originalStart && !originalEnd)
      throw Error("Imposta prima le date di " + row.title);
    const shift = key === id ? mode : "move";
    const start =
      shift === "start"
        ? shiftWorkDay(originalStart || originalEnd!, delta)
        : originalStart
          ? shiftWorkDay(originalStart, shift === "move" ? delta : 0)
          : null;
    const end =
      shift === "end"
        ? shiftWorkDay(originalEnd || originalStart!, delta)
        : originalEnd
          ? shiftWorkDay(originalEnd, shift === "move" ? delta : 0)
          : null;
    if (start && end && start > end)
      throw Error("La fine deve seguire l’inizio.");
    return { id: key, start, end, version: row.updated_at, title: row.title };
  });
}
export function overlaps(rows: DashboardTask[]) {
  const ids = new Set<string>();
  const last = new Map<string, { end: string; id: string }>();
  const sorted = rows
    .filter((r) => r.assigned_to && r.planned_start && r.due_date)
    .sort((a, b) => a.planned_start!.localeCompare(b.planned_start!));
  for (const r of sorted) {
    const recent = last.get(r.assigned_to!);
    const end = r.due_date!.slice(0, 10);
    if (recent && recent.end >= r.planned_start!.slice(0, 10)) {
      ids.add(r.id);
      ids.add(recent.id);
    }
    if (!recent || recent.end < end)
      last.set(r.assigned_to!, { end, id: r.id });
  }
  return ids;
}
