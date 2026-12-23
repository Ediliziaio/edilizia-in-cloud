import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { logger } from "@/utils/logger";

export const TASK_FIELD_LABELS: Record<string, string> = {
  title: "titolo",
  notes: "note",
  status: "stato",
  priority: "priorità",
  due_date: "scadenza",
  assigned_to: "assegnatario",
  category: "categoria",
  estimated_hours: "stima ore",
  order_id: "ordine collegato",
  stock_item_id: "articolo magazzino",
  cost_id: "costo collegato",
  contact_id: "contatto collegato",
  opportunity_id: "opportunità collegata",
  ticket_id: "ticket collegato",
  is_recurring: "ripetizione",
  recurrence_rule: "regola ripetizione",
  recurrence_end_date: "fine ripetizione",
  completed_at: "completamento",
  is_completed: "stato completamento",
  checklist_item_id: "voce della checklist",
  internal_project_id: "progetto",
  planned_start: "inizio",
  actual_hours: "ore effettive",
  ufficio_id: "area",
  linked_documents: "documenti collegati",
  activity_scope: "visibilità",
  office_stage: "fase dell'ufficio",
  parent_task_id: "attività principale",
  bloccata_da_task_id: "dipendenza",
  attende_fase_id: "fase da attendere",
  chiudi_su_evento: "chiusura automatica",
  sort_order: "ordine",
  callback_at: "orario del richiamo",
};

/** Le righe già registrate contengono nomi tecnici («internal_project_id»): a schermo si leggono in italiano. */
export function readableTaskActivity(text: string) {
  return text.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (key) => TASK_FIELD_LABELS[key] ?? key).replace(/l'attivita\b/g, "l'attività");
}

type ActivityData = { [key: string]: Json | undefined };

type TaskActivityParams = {
  companyId?: string | null;
  userId?: string | null;
  taskId?: string | null;
  taskTitle?: string | null;
  eventType: string;
  description: string;
  changes?: ActivityData | null;
  beforeSnapshot?: ActivityData | null;
  afterSnapshot?: ActivityData | null;
  metadata?: ActivityData;
  importance?: "low" | "normal" | "high" | "critical";
};

export function describeTaskChanges(changes?: Record<string, unknown> | null) {
  const keys = Object.keys(changes ?? {}).filter((key) => key !== "updated_at");
  if (keys.length === 0) return "ha modificato l'attività";
  const labels = keys.slice(0, 4).map((key) => TASK_FIELD_LABELS[key] ?? key);
  const suffix = keys.length > labels.length ? ` e altri ${keys.length - labels.length}` : "";
  return `ha modificato ${labels.join(", ")}${suffix}`;
}

export async function logTaskActivity({
  companyId,
  userId,
  taskId,
  taskTitle,
  eventType,
  description,
  changes,
  beforeSnapshot,
  afterSnapshot,
  metadata,
  importance = "normal",
}: TaskActivityParams) {
  if (!companyId || !userId || !taskId) return;

  const { error } = await supabase.rpc("log_activity", {
    p_company_id: companyId,
    p_category: "modification",
    p_event_type: eventType,
    p_actor_user_id: userId,
    p_target_table: "tasks",
    p_target_id: taskId,
    p_target_label: taskTitle || "Attività",
    p_description: description,
    p_changes: changes ?? null,
    p_before_snapshot: beforeSnapshot ?? null,
    p_after_snapshot: afterSnapshot ?? null,
    p_importance: importance,
    p_metadata: metadata ?? {},
    p_source_function: "web:tasks",
  });

  if (error) {
    logger.warn("Task activity log non salvato", error);
  }
}
