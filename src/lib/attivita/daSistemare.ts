import { shiftWorkDay } from "@/lib/campo/workDay";
import { isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import type { DashboardTask } from "./dashboardTasks";
import { possibleDuplicates } from "./taskControl";

export const MOTIVI = ["scadute", "rischio", "urgenti", "senzaResponsabile", "inAttesa", "senzaStima", "duplicati"] as const;
export type Motivo = (typeof MOTIVI)[number];
export type DaSistemare = { row: DashboardTask; motivi: Motivo[]; /** Attività aperte che aspettano questa. */ blocca: number; assente: boolean };

/** Le attività aperte che chiedono un intervento, dalla più urgente: prima le scadute che ne bloccano altre. */
export function daSistemare(
  rows: DashboardTask[], statuses: TaskStatusDefinition[], today: string,
  { assente = () => false, dipendenze = [] }: { assente?: (persona: string) => boolean; dipendenze?: readonly (readonly [string, string])[] } = {},
): DaSistemare[] {
  const aperte = rows.filter(r => !r.completed_at && !isTaskDoneStatus(r.status, statuses));
  const vive = new Set(aperte.map(r => r.id));
  const blocca = new Map<string, number>();
  for (const [prima, dopo] of dipendenze) if (vive.has(dopo)) blocca.set(prima, (blocca.get(prima) ?? 0) + 1);
  const doppie = new Set(possibleDuplicates(aperte).flat().map(r => r.id));
  const fine = shiftWorkDay(today, 6);
  return aperte.map(row => {
    const giorno = row.due_date?.slice(0, 10), ferma = isTaskBlockedStatus(row.status, statuses);
    const presto = !!giorno && giorno >= today && giorno <= fine, via = !!row.assigned_to && assente(row.assigned_to);
    const vale: Record<Motivo, boolean> = {
      scadute: !!giorno && giorno < today && !ferma,
      rischio: presto && (!row.assigned_to || ferma || via),
      urgenti: row.priority === "urgente",
      senzaResponsabile: !row.assigned_to && !row.ufficio_id,
      inAttesa: ferma,
      senzaStima: presto && row.estimated_hours == null,
      duplicati: doppie.has(row.id),
    };
    return { row, motivi: MOTIVI.filter(m => vale[m]), blocca: blocca.get(row.id) ?? 0, assente: via };
  }).filter(voce => voce.motivi.length).sort((a, b) =>
    Number(b.motivi.includes("scadute")) - Number(a.motivi.includes("scadute")) || b.blocca - a.blocca
    || (a.row.due_date ?? "9999").localeCompare(b.row.due_date ?? "9999") || a.row.id.localeCompare(b.row.id));
}
