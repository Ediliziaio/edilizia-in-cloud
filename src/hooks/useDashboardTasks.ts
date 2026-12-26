import { queryKeys } from "@/lib/queryKeys";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { loadArchivedOrderIds, excludeArchivedOrders } from "@/lib/orders/archivedOrderScope";
import { loadDashboardRows, type DashboardTask } from "@/lib/attivita/dashboardTasks";
import { prioritaNota } from "@/lib/taskPriorities";

type PrioritaTeamTask = Pick<DashboardTask, "id" | "title" | "status" | "priority" | "due_date" | "category" | "assigned_to" | "estimated_hours" | "actual_hours" | "assignee">;

const ASSEGNATARIO = "assignee:profiles!tasks_assigned_to_fkey(first_name, last_name)";
const CAMPI_PRIORITA_TEAM = `id, title, status, priority, due_date, category, assigned_to, estimated_hours, actual_hours, ${ASSEGNATARIO}`;
const CAMPI_AGENDA = `id, updated_at, title, notes, status, priority, due_date, category, assigned_to, created_by,
  order_id, stock_item_id, contact_id, opportunity_id, completed_at, created_at, estimated_hours, actual_hours, ufficio_id, area_mia,
  order:orders!tasks_order_id_fkey(order_code), stock_item:warehouse_stock!tasks_stock_item_id_fkey(name),
  contatto:marketing_contacts!tasks_contact_id_fkey(id, first_name, last_name),
  opportunita:marketing_opportunities!tasks_opportunity_id_fkey(id, name), ${ASSEGNATARIO}`;

/** L'agenda resta personale anche per gli admin. Il team ha una query distinta. */
export function useDashboardTasks(scope?: "personal" | "projects"): UseQueryResult<DashboardTask[]>;
export function useDashboardTasks(scope: "team"): UseQueryResult<PrioritaTeamTask[]>;
export function useDashboardTasks(scope: "personal" | "team" | "projects" = "personal") {
  const { user, effectiveCompany } = useAuth();
  const { isAdmin, canViewTeamTasks, isLoading } = usePermissions();
  const companyId = effectiveCompany?.id;
  const seesTeam = isAdmin || canViewTeamTasks;
  return useQuery(dashboardTaskOptions(scope, user?.id, companyId, seesTeam, isLoading));
}

export function dashboardTaskOptions(scope: "personal" | "projects" | "team", userId: string | undefined,
  companyId: string | undefined, seesTeam: boolean, loading: boolean) {
  const ready = !!userId && !!companyId && !loading;
  return {
    queryKey: [...queryKeys.tasks.all, "dashboard", scope, userId, companyId, seesTeam],
    enabled: ready && (scope === "personal" || seesTeam),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!ready || (scope !== "personal" && !seesTeam)) throw new Error("Non hai accesso alle attività richieste");
      const archived = await loadArchivedOrderIds(companyId!);
      type Row = (DashboardTask | PrioritaTeamTask) & { created_at?: string };
      const rows = await loadDashboardRows<Row>((from, to, last) => {
        let q = supabase.from((scope === "personal" ? "tasks_personali_e_aree" : "tasks") as "tasks")
          .select(scope === "team" ? CAMPI_PRIORITA_TEAM : scope === "projects" ? CAMPI_AGENDA.replace("area_mia,", "sort_order, planned_start,") : CAMPI_AGENDA)
          .eq("company_id", companyId!).order("created_at", { ascending: false }).order("id");
        // Il cursore conserva i microsecondi e ordina gli ex aequo per UUID.
        // Così Postgres non deve rivalutare i permessi delle pagine già lette.
        if (scope === "projects" && last) {
          const date = last.created_at;
          if (!date || !/^[0-9T:.+-]+Z?$/.test(date) || !/^[a-f0-9-]{36}$/i.test(last.id)) {
            throw new Error("Impossibile continuare la lettura delle attività. Riprova.");
          }
          q = q.or(`created_at.lt.${date},and(created_at.eq.${date},id.gt.${last.id})`);
        }
        q = scope === "projects" ? q.range(0, to - from) : q.range(from, to);
        if (scope === "team") q = q.neq("status", "completata");

        return excludeArchivedOrders(q, archived, "order_id") as unknown as PromiseLike<{
          data: Row[] | null;
          error: { message: string } | null;
        }>;
      }, scope === "projects" ? 500 : 250);
      return rows.map(row => ({ ...row, priority: prioritaNota(row.priority) }));
    },
  };
}
