import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
export function useTaskRefresh(
  company?: string,
  user?: string,
  order?: string,
) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!company || !user || !supabase.channel) return;
    let timer: number;
    const refresh = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        void invalidateOfficeWorkspace(qc, order);
        void qc.invalidateQueries({ queryKey: ["task-mail", company] });
        void qc.invalidateQueries({ queryKey: ["task-children"] });
      }, 400);
    };
    const channel = supabase
      .channel("task-view-" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "task_refresh_signal",
          filter: "company_id=eq." + company,
        },
        refresh,
      )
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [qc, company, user, order]);
}
