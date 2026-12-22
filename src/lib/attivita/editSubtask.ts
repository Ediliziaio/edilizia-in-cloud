import { supabase } from "@/integrations/supabase/client";
import { buildTaskStatusUpdate, isTaskBlockedStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import type { MailRow } from "./collaboration";

export const priorities = { bassa: "Bassa", normale: "Normale", alta: "Alta", urgente: "Urgente" };
export type Field = "assigned_to" | "priority" | "status" | "due_date";
export type Edit = { task: MailRow; field: Field; value: string };
export type Access = { company: string; user: string; admin: boolean; locked: boolean };
export const conflict = "Attività modificata da un altro utente o non più accessibile. Ricarica.";
export const failed = "Errore durante il salvataggio";

export function editable(task: MailRow, field: Field, access: Access, statuses: TaskStatusDefinition[]) {
  if (access.locked || !access.user || !access.company) return false;
  if (!access.admin && (field === "assigned_to" || task.assigned_to !== access.user)) return false;
  return field !== "status" || (task.stage !== "blocked" && !isTaskBlockedStatus(task.status, statuses));
}

export async function editSubtask(
  { task, field, value }: Edit,
  access: Access,
  statuses: TaskStatusDefinition[],
  recipients: ReadonlySet<string>,
) {
  if (!editable(task, field, access, statuses)) throw Error("Attività in sola lettura");
  if ((field === "assigned_to" && !recipients.has(value)) ||
      (field === "priority" && !Object.hasOwn(priorities, value)) ||
      (field === "status" && !statuses.some(s => s.value === value && s.stage !== "blocked")) ||
      (field === "due_date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value))) throw Error(failed);
  if ((task[field] ?? "") === value) return;

  // La posta non espone updated_at. Confronta i quattro valori mostrati in
  // un unico UPDATE atomico, senza sovrascrivere note o altri campi.
  const patch = field === "status" ? buildTaskStatusUpdate(value, statuses)
    : field === "due_date" ? { due_date: value || null }
    : field === "priority" ? { priority: value } : { assigned_to: value };
  let query = supabase.from("tasks").update(patch)
    .eq("company_id", access.company).eq("id", task.id);
  for (const key of ["status", "priority", "assigned_to", "due_date"] as const) {
    const expected = task[key];
    query = expected == null ? query.is(key, null) : query.eq(key, expected);
  }
  if (!access.admin) query = query.or(`ufficio_id.is.null,created_by.eq.${access.user}`);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) throw Error(error.code === "PT409" ? error.message : failed);
  if (data?.id !== task.id) throw Error(conflict);
}
