import { lazy } from "react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";

const Personali = lazy(() => import("@/pages/azienda/AttivitaStaff").then(m => ({ default: m.TabAttivita })));
const Regia = lazy(() => import("@/pages/azienda/UnifiedTasks"));

import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { Button } from "@/components/ui/button";

function PlatformTeam(){
  const query=useDashboardTasks("projects");
  const {statuses}=useTaskStatuses(PLATFORM_ADMIN_COMPANY_ID);
  if(query.isError) return <div role="alert">Attività CRM non disponibili. <Button variant="outline" onClick={()=>void query.refetch()}>Riprova</Button></div>;
  if(!query.data) return <p role="status">{query.isLoading?"Caricamento attività CRM…":"Vista team non disponibile"}</p>;
  return <Regia embedded initialTab="all" platformIndex={{rows:query.data,statuses,version:query.dataUpdatedAt}}/>;
}

export default function AdminCrmTasks({ regia }: { regia: boolean }) {
  return (
    <PlatformCompanyProvider>
      {regia ? <PlatformTeam /> : <Personali />}
    </PlatformCompanyProvider>
  );
}
