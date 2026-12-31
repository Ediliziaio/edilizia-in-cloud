import {useTaskStatuses} from "./useTaskStatuses";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadArchivedOrderIds, excludeArchivedOrders } from "@/lib/orders/archivedOrderScope";
import { useAuth } from "@/contexts/AuthContext";
import { addDays, format, startOfDay } from "date-fns";
import { withClientTimeout } from "@/lib/query-timeout";
import { contaAttivita, LIMITE_RIGHE_ATTIVITA, type ConteggiAttivita } from "@/lib/badgeConteggi";

type TaskCounts = ConteggiAttivita;

export function useMyTaskCount(enabled = true): { data: TaskCounts | null; isLoading: boolean } {
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const userId = user?.id;

  const {statuses}=useTaskStatuses(enabled?companyId:undefined);
  const omit=statuses.filter(s=>(s.stage==="done"||s.stage==="blocked")&&/^[a-zA-Z0-9_-]+$/.test(s.value)).map(s=>s.value).join(",")||"completata,in_attesa";
  return useQuery({
    queryKey: ["my-task-count", userId, companyId,omit],
    queryFn: async (): Promise<TaskCounts> => {
      if (!userId || !companyId) return { total: 0, overdue: 0, dueToday: 0 };
      const archivedIds = await loadArchivedOrderIds(companyId);

      const now = new Date();
      const todayStart = format(startOfDay(now), "yyyy-MM-dd");
      const tomorrowStart = format(startOfDay(addDays(now, 1)), "yyyy-MM-dd");

      const aperte = (head = false) => excludeArchivedOrders(
        supabase.from("tasks_personali_e_aree" as "tasks")
          .select("due_date", { count: "exact", head })
          .eq("company_id", companyId)
          .not("status", "in", "("+omit+")"),
        archivedIds, "order_id",
      );
      const query = aperte().order("due_date", { ascending: true, nullsFirst: false })
        .limit(LIMITE_RIGHE_ATTIVITA);
      const res = await withClientTimeout(query, "Conteggio attività", 12_000);
      if (res.error) throw res.error;

      const counts = contaAttivita(res.data, res.count, todayStart, tomorrowStart);
      const lette = res.data?.length ?? 0;
      // Se siamo già alle scadenze future o alle righe senza data, i due
      // conteggi sono completi. Altrimenti chiediamo solo i totali mancanti.
      if (counts.total <= lette || counts.overdue + counts.dueToday < lette) return counts;
      const contaPrima = async (limite: string) => {
        const result = await withClientTimeout(aperte(true).lt("due_date", limite), "Conteggio scadenze", 12_000);
        if (result.error) throw result.error;
        if (result.count == null) throw new Error("Conteggio scadenze non disponibile");
        return result.count;
      };
      const [overdue, entroOggi] = await Promise.all([
        counts.dueToday ? counts.overdue : contaPrima(todayStart),
        contaPrima(tomorrowStart),
      ]);
      return { total: counts.total, overdue, dueToday: Math.max(0, entroOggi - overdue) };
    },
    enabled: enabled && !!userId && !!companyId,
    // 15/09/2026: 60s → 180s, mai con la scheda nascosta; al ritorno sulla
    // scheda si aggiorna subito.
    refetchInterval: 180_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
    // 2026-05-27: silent — badge sidebar, se va in timeout il count
    // precedente resta visibile. No toast: era rumore intermittente.
    meta: { silent: true },
  });
}
