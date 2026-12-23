import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { usePermissions } from "@/hooks/usePermissions";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { filterDashboardTasks } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { isTaskBlockedStatus } from "@/lib/taskStatuses";
import type { RigaLavoro } from "./RigaAttivita";
import { ElencoInArrivo, ErroreElenco } from "./StatiElenco";
import { TaskAgendaView } from "./TaskAgendaView";
import { TaskById } from "./TaskById";
import { useCambioRapido } from "./useCambioRapido";

/** Le mie attività da fare, giorno per giorno: lo stesso elenco delle altre viste, con le stesse modifiche dalla riga. */
export function MyDayView({ aggiungi }: { aggiungi?: (giorno: string) => void }) {
  const t = useT();
  const client = useQueryClient();
  const { user, effectiveCompany } = useAuth();
  const { isAdmin, solaLettura, isLoading: permessi } = usePermissions();
  const companyId = effectiveCompany?.id;
  const { data = [], isPending, isError, refetch } = useDashboardTasks("personal");
  const { statuses } = useTaskStatuses(companyId, [...new Set(data.map(row => row.status))]);
  const [aperta, setAperta] = useState<{ id: string; messaggi?: boolean } | null>(null);

  const puo = (row: { status: string; assigned_to?: string | null }) => !!user?.id && !permessi && !solaLettura
    && (isAdmin || row.assigned_to === user.id) && !isTaskBlockedStatus(row.status, statuses);
  const { cambia } = useCambioRapido({
    companyId, userId: user?.id, admin: isAdmin, statuses, puo, aggiorna: () => invalidateOfficeWorkspace(client),
  });
  const riga: RigaLavoro = {
    statuses, gestibile: puo,
    persona: row => [row.assignee?.first_name, row.assignee?.last_name].filter(Boolean).join(" "),
    dataModificabile: row => isAdmin || !row.ufficio_id || row.created_by === user?.id,
    cambia: (row, field, value) => { void cambia(row, field, value); },
    apri: (row, messaggi) => setAperta({ id: row.id, messaggi }),
  };
  const righe = filterDashboardTasks(data, "tutte", new Date(), "", null, statuses);

  return <>
    {isPending ? <ElencoInArrivo />
      : isError && !data.length ? <ErroreElenco riprova={() => { void refetch(); }} />
        : righe.length ? <TaskAgendaView righe={righe} riga={riga} commessa={row => row.order?.order_code ?? ""} aggiungi={aggiungi} />
          : <p className="rounded-xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">{t("Non hai attività da fare.")}</p>}
    {aperta && companyId && <TaskById key={aperta.id} company={companyId} id={aperta.id} messaggi={aperta.messaggi} close={() => setAperta(null)} />}
  </>;
}
