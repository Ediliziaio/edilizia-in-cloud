import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { COLONNE_REGISTRO, type RigaRegistro } from "@/lib/attivita/cronologia";
import type { Extra } from "./TaskDocuments";

export type TaskRecord = Extra & { id?: string; created_at?: string | null; created_by?: string | null };

/** Pianificazione e nascita dell'attività: gli elenchi non le caricano, la scheda sì (una sola lettura per tutti). */
export function useTaskRecord(company?: string, taskId?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["tasks", "extra", company, user?.id, taskId],
    enabled: !!taskId && !!company,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id,created_at,created_by,source_kind,source_id,planned_start,estimated_hours,actual_hours,is_recurring,recurrence_rule,recurrence_end_date",
        )
        .eq("company_id", company!)
        .eq("id", taskId!)
        .single();
      if (error) throw error;
      return data as unknown as TaskRecord;
    },
  });
}

export const RIGHE_REGISTRO = 100;
export function useTaskLog(company?: string, taskId?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["task-activity-log", company, taskId, user?.id],
    enabled: !!company && !!taskId,
    staleTime: 15_000,
    retry: false,
    meta: { silent: true },
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_activity_log")
        .select(COLONNE_REGISTRO as "id")
        .eq("company_id", company!)
        .eq("target_id", taskId!)
        .or("target_table.eq.tasks,target_type.eq.tasks,target_type.eq.task")
        .order("created_at", { ascending: false })
        .limit(RIGHE_REGISTRO);
      if (error) throw error;
      return data as unknown as RigaRegistro[];
    },
  });
}
