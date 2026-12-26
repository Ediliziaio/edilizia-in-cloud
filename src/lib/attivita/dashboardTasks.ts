import { matchesTask } from "./workspace";
import { format, addDays } from "date-fns";
import { isTaskReviewStatus, isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";

export type DashboardTaskFilter = "tutte" | "oggi" | "scadute" | "settimana" | "senza-data" | "completate" | "attesa" | "revisione";
export interface DashboardTask {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  priority: string | null;
  due_date: string | null;
  category: string | null;
  assigned_to: string | null;
  created_at?: string;
  updated_at?: string;
  sort_order?:number|null;
  planned_start?:string|null;
  estimated_hours?: number | null;
  actual_hours?: number | null;
  ufficio_id?: string | null;
  area_mia?: boolean;
  created_by: string | null;
  order_id: string | null;
  stock_item_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  completed_at: string | null;
  order: { order_code: string | null } | null;
  stock_item: { name: string | null } | null;
  contatto: { id: string; first_name: string | null; last_name: string | null } | null;
  opportunita: { id: string; name: string | null } | null;
  assignee: { first_name: string | null; last_name: string | null } | null;
}

export const dashboardDateKey = (date: string | null | undefined) => date?.slice(0, 10) || null;
export function dashboardTasksForAssignee<T extends Pick<DashboardTask, "assigned_to" | "area_mia">>(tasks: T[], assignee: string, userId?: string, seesTeam = false) {
  if (!seesTeam || assignee === "me") return tasks.filter(t => t.assigned_to === userId || t.area_mia === true);
  return assignee === "all" ? tasks : tasks.filter(t => t.assigned_to === assignee);
}

type TaskForFilters = Pick<DashboardTask, "id" | "title" | "notes" | "category" | "status" | "due_date" | "priority"> & Partial<Pick<DashboardTask, "order" | "assignee" | "contatto" | "opportunita" | "stock_item">>;

export function matchesTaskSearch(task: TaskForFilters, query: string, project = "") {
  return matchesTask(query, task.title, task.notes, task.category, task.order?.order_code,
    task.assignee?.first_name, task.assignee?.last_name, project, task.contatto?.first_name,
    task.contatto?.last_name, task.opportunita?.name, task.stock_item?.name);
}
export function isDashboardTaskOverdue(task: Pick<DashboardTask, "status" | "due_date">, today: Date, statuses?: TaskStatusDefinition[]) {
  const due = dashboardDateKey(task.due_date);
  return !!due && due < format(today, "yyyy-MM-dd") && !isTaskDoneStatus(task.status, statuses) && !isTaskBlockedStatus(task.status, statuses);
}

export function dashboardTaskStats(tasks: TaskForFilters[], today: Date, statuses?: TaskStatusDefinition[]) {
  const key = format(today, "yyyy-MM-dd");
  const end = format(addDays(today, 6), "yyyy-MM-dd");
  const active = tasks.filter(t => !isTaskDoneStatus(t.status, statuses));
  const actionable = active.filter(t => !isTaskBlockedStatus(t.status, statuses));
  return {
    total: active.length,
    today: actionable.filter(t => dashboardDateKey(t.due_date) === key).length,
    overdue: actionable.filter(t => isDashboardTaskOverdue(t, today, statuses)).length,
    week: actionable.filter(t => t.due_date && dashboardDateKey(t.due_date)! >= key && dashboardDateKey(t.due_date)! <= end).length,
    undated: actionable.filter(t => !t.due_date).length,
    completed: tasks.length - active.length,
  };
}

/** I numeri delle pillole «Quando», uguali in Le mie e in Progetti: le chiuse contano solo in «Completate». */
export function conteggiQuando(tasks: TaskForFilters[], today: Date, statuses?: TaskStatusDefinition[]): Record<DashboardTaskFilter, number> {
  const s = dashboardTaskStats(tasks, today, statuses);
  return {
    tutte: s.total, scadute: s.overdue, oggi: s.today, settimana: s.week, "senza-data": s.undated, completate: s.completed,
    revisione: tasks.filter(t => isTaskReviewStatus(t.status, statuses)).length,
    attesa: tasks.filter(t => isTaskBlockedStatus(t.status, statuses)).length,
  };
}

/** Il giorno selezionato sostituisce solo il filtro temporale, mai persona e ricerca. */
export function filterDashboardTasks<T extends TaskForFilters>(tasks: T[], filter: DashboardTaskFilter, today: Date, search = "", selectedDate?: string | null, statuses?: TaskStatusDefinition[]): T[] {
  const key = format(today, "yyyy-MM-dd");
  const end = format(addDays(today, 6), "yyyy-MM-dd");
  const query = search.trim().toLocaleLowerCase("it");
  const priority = { urgente: 0, alta: 1, normale: 2, bassa: 3 };
  return tasks.filter(t => {
    const done = isTaskDoneStatus(t.status, statuses);
    const blocked = isTaskBlockedStatus(t.status, statuses);
    const due = dashboardDateKey(t.due_date);
    if (selectedDate) {
      if (done || due !== selectedDate) return false;
    } else if (filter === "attesa") {
      if (!blocked) return false;
    } else if (filter === "revisione") {
      if (!isTaskReviewStatus(t.status, statuses)) return false;
    } else if (filter === "completate") {
      if (!done) return false;
    } else {
      if (done) return false;
      if (filter !== "tutte" && blocked) return false;
      if (filter === "oggi" && due !== key) return false;
      if (filter === "scadute" && (!due || due >= key)) return false;
      if (filter === "settimana" && (!due || due < key || due > end)) return false;
      if (filter === "senza-data" && due) return false;
    }
    return matchesTaskSearch(t, query);
  }).sort((a, b) => {
    const aDate = dashboardDateKey(a.due_date);
    const bDate = dashboardDateKey(b.due_date);
    const overdue = Number(!!bDate && bDate < key) - Number(!!aDate && aDate < key);
    return overdue || (priority[a.priority as keyof typeof priority] ?? 2) - (priority[b.priority as keyof typeof priority] ?? 2)
      || (aDate ?? "9999").localeCompare(bDate ?? "9999") || a.title.localeCompare(b.title, "it", { numeric: true }) || a.id.localeCompare(b.id);
  });
}

export type ColonnaOrdine = "title" | "order" | "status" | "due" | "person" | "prio";
const PESO_PRIORITA = ["urgente", "alta", "normale", "bassa"];
const ordineNaturale = new Intl.Collator("it", { numeric: true, sensitivity: "base" });

/** Ordina per una colonna dell'elenco («-due» = al contrario). A parità resta l'ordine di partenza; chi non ha il dato va in fondo. */
export function ordinaAttivita<T extends TaskForFilters & { order?: { order_code: string | null } | null }>(rows: T[], ordine: string, statuses: TaskStatusDefinition[] = []): T[] {
  const colonna = ordine.replace(/^-/, "") as ColonnaOrdine;
  if (!["title", "order", "status", "due", "person", "prio"].includes(colonna)) return rows;
  const verso = ordine.startsWith("-") ? -1 : 1;
  const valore = (t: T) => colonna === "title" ? t.title
    : colonna === "order" ? t.order?.order_code || null
      : colonna === "due" ? dashboardDateKey(t.due_date)
        : colonna === "person" ? [t.assignee?.first_name, t.assignee?.last_name].filter(Boolean).join(" ") || null
          : colonna === "prio" ? String(PESO_PRIORITA.indexOf(t.priority ?? "normale") + 1 || 3)
        : String(statuses.findIndex(s => s.value === t.status) + 1 || 999);
  return rows.map(t => ({ t, v: valore(t) }))
    .sort((a, b) => Number(!a.v) - Number(!b.v) || (a.v && b.v ? verso * ordineNaturale.compare(a.v, b.v) : 0))
    .map(({ t }) => t);
}

/** L'ordine di Progetti e Bacheca: prima quello che si può fare (posizione scelta a mano, poi scadenza), poi le ferme, in fondo le fatte dalla più recente. */
export function ordinaPerLavoro<T extends Pick<DashboardTask, "id" | "status" | "due_date" | "sort_order" | "completed_at">>(rows: T[], statuses: TaskStatusDefinition[] = []): T[] {
  const peso = (t: T) => isTaskDoneStatus(t.status, statuses) ? 2 : isTaskBlockedStatus(t.status, statuses) ? 1 : 0;
  return rows.map(t => ({ t, peso: peso(t) })).sort(({ t: a, peso: pa }, { t: b, peso: pb }) => pa - pb
    || (pa === 2 ? (b.completed_at ?? "").localeCompare(a.completed_at ?? "") : (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity))
    || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.id.localeCompare(b.id)).map(({ t }) => t);
}

export function dashboardTaskDateGroup(task: TaskForFilters, today: Date, statuses?: TaskStatusDefinition[]) {
  if (isTaskDoneStatus(task.status, statuses)) return "Completate";
  if (isTaskBlockedStatus(task.status, statuses)) return "In attesa";
  const due = dashboardDateKey(task.due_date);
  const key = format(today, "yyyy-MM-dd");
  if (!due) return "Senza data";
  if (due < key) return "Scadute";
  if (due === key) return "Oggi";
  return due <= format(addDays(today, 6), "yyyy-MM-dd") ? "Prossimi 7 giorni" : "Più avanti";
}

export const GRUPPI_DATA = ["Scadute", "Oggi", "Prossimi 7 giorni", "Più avanti", "Senza data", "In attesa", "Completate"];

export type GruppoInPagina<T> = { nome: string; totale: number; righe: T[] };
/**
 * Divide in pagine un elenco a gruppi: le righe dello stesso gruppo stanno vicine anche fra una pagina e l'altra,
 * `totale` conta tutto il gruppo e un gruppo chiuso occupa una riga sola. I gruppi seguono `ordine`; quelli che non
 * ci sono vanno dopo, in ordine alfabetico, e `ultimo` («Senza commessa») chiude l'elenco.
 */
export function pagineAGruppi<T>(rows: T[], gruppoDi: (row: T) => string, { chiusi, perPagina = 20, ordine = [], ultimo }: {
  chiusi?: ReadonlySet<string>; perPagina?: number; ordine?: string[]; ultimo?: string;
} = {}): GruppoInPagina<T>[][] {
  const gruppi = new Map<string, T[]>();
  for (const row of rows) {
    const nome = gruppoDi(row);
    const righe = gruppi.get(nome);
    if (righe) righe.push(row); else gruppi.set(nome, [row]);
  }
  const posto = (nome: string) => nome === ultimo ? Infinity : ordine.includes(nome) ? ordine.indexOf(nome) : ordine.length;
  const pagine: GruppoInPagina<T>[][] = [];
  let posti = 0;
  for (const [nome, tutte] of [...gruppi].sort(([a], [b]) => posto(a) === posto(b) ? ordineNaturale.compare(a, b) : posto(a) - posto(b))) {
    let da = 0;
    do {
      if (!pagine.length || posti >= perPagina) { pagine.push([]); posti = 0; }
      const righe = chiusi?.has(nome) ? [] : tutte.slice(da, da + perPagina - posti);
      pagine[pagine.length - 1].push({ nome, totale: tutte.length, righe });
      da += righe.length;
      posti += righe.length || 1;
    } while (da < tutte.length && !chiusi?.has(nome));
  }
  return pagine;
}

/** Legge anche oltre il limite REST, con ordine stabile e senza risultati parziali. */
export async function loadDashboardRows<T extends { id: string }>(load: (from: number, to: number, last?: T) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, pageSize: 250 | 500 = 250): Promise<T[]> {
  const rows: T[] = [];
  const ids = new Set<string>();
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await load(from, from + pageSize - 1, rows[rows.length - 1]);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    for (const row of page) {
      if (ids.has(row.id)) throw new Error("I dati sono cambiati durante il caricamento. Riprova.");
      ids.add(row.id);
      rows.push(row);
    }
    if (page.length < pageSize) return rows;
  }
}
