import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const Panel = lazy(() => import("./TaskDetailPanel").then(m => ({ default: m.TaskDetailPanel })));

// Una riga di registro non autorizza la lettura della scheda. Rileggerla sempre con la sessione corrente.
export function TaskById({ id, company, close, onSaved }: { onSaved?: () => void; id: string; company: string; close: () => void }) {
  const { user, role, effectiveCompany } = useAuth();
  const access = usePermissions();
  const t = useT();
  const enabled = !!user && effectiveCompany?.id === company && !access.isLoading;
  const detail = useQuery({
    queryKey: ["task-mail", company, user?.id, role, access.canViewTeamTasks, access.solaLettura, "detail", id],
    enabled, refetchOnMount: "always", gcTime: 0, retry: false, refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await supabase.from("tasks").select(`
        *,
        assignee:profiles!tasks_assigned_to_fkey(first_name,last_name),
        order:orders!tasks_order_id_fkey(order_code),
        contatto:marketing_contacts!tasks_contact_id_fkey(first_name,last_name),
        opportunita:marketing_opportunities!tasks_opportunity_id_fkey(name)
      `).eq("company_id", company).eq("id", id).single();
      if (error || data?.id !== id || data.company_id !== company) throw error ?? new Error("Task unavailable");
      return data;
    },
  });
  if (!enabled) return null;
  const loading = <Button type="button" variant="outline" onClick={close}>{t("Caricamento…")} · {t("Annulla")}</Button>;
  if (detail.isError) return <Button type="button" variant="outline" onClick={close}>{t("Attività non disponibile · Chiudi")}</Button>;
  if (detail.isPending || !detail.isFetchedAfterMount) return loading;
  return <Suspense fallback={loading}><Panel task={detail.data} onClose={close} onSaved={onSaved}/></Suspense>;
}
