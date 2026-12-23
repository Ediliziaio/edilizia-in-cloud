import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { SchedaInArrivo } from "./SchedaInArrivo";

const Panel = lazy(() => import("./TaskDetailPanel").then(m => ({ default: m.TaskDetailPanel })));

/** Nessuna riga, niente permesso, indirizzo scritto male: riprovare non serve. */
const SPARITA = ["PGRST116", "42501", "22P02"];

/** Una riga di registro non autorizza la lettura della scheda: si rilegge sempre con la sessione corrente. */
export function TaskById({ id, company, iniziale, messaggi, close, onSaved }: {
  id: string; company: string;
  /** La riga completa da cui si apre, se c'è: la scheda compare subito e intanto si rilegge. */
  iniziale?: { id: string; company_id: string } | null;
  /** Apre la scheda sulla conversazione. */
  messaggi?: boolean;
  close: () => void; onSaved?: () => void;
}) {
  const { user, role, effectiveCompany } = useAuth();
  const access = usePermissions();
  const t = useT();
  const enabled = !!user && effectiveCompany?.id === company && !access.isLoading;
  const detail = useQuery({
    queryKey: ["task-mail", company, user?.id, role, access.canViewTeamTasks, access.solaLettura, "detail", id],
    enabled, refetchOnMount: "always", gcTime: 0, retry: false, refetchInterval: 30000,
    meta: { silent: true },
    queryFn: async () => {
      const { data, error } = await supabase.from("tasks").select(`
        *,
        assignee:profiles!tasks_assigned_to_fkey(first_name,last_name),
        order:orders!tasks_order_id_fkey(order_code),
        contatto:marketing_contacts!tasks_contact_id_fkey(first_name,last_name),
        opportunita:marketing_opportunities!tasks_opportunity_id_fkey(name)
      `).eq("company_id", company).eq("id", id).single();
      if (error) throw error;
      if (data?.id !== id || data.company_id !== company) throw Object.assign(new Error("Task unavailable"), { code: SPARITA[0] });
      return data;
    },
  });
  if (!enabled) return null;
  const sparita = detail.isError && SPARITA.includes((detail.error as { code?: string }).code ?? "");
  // Un guasto di rete mentre la scheda è aperta non deve portarsi via quello che si stava scrivendo.
  const riga = sparita ? null : (detail.isFetchedAfterMount && detail.data)
    || (iniziale?.id === id && iniziale.company_id === company ? iniziale : null);
  if (!riga) return <SchedaInArrivo chiudi={close} occupato={detail.isFetching} riprova={sparita ? undefined : () => { void detail.refetch(); }}
    errore={sparita ? t("L’attività richiesta non è disponibile per questa azienda o per i tuoi permessi.")
      : detail.isError ? t("Non riesco ad aprire l’attività.") : undefined} />;
  return <Suspense fallback={<SchedaInArrivo chiudi={close} />}><Panel task={riga} messaggi={messaggi} onClose={close} onSaved={onSaved} /></Suspense>;
}
