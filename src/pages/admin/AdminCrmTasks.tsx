import { lazy } from "react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";

const Personali = lazy(() => import("@/pages/azienda/AttivitaStaff").then(m => ({ default: m.TabAttivita })));
const Regia = lazy(() => import("@/pages/azienda/UnifiedTasks"));

export default function AdminCrmTasks({ regia }: { regia: boolean }) {
  return (
    <PlatformCompanyProvider>
      {regia ? <Regia embedded initialTab="all" /> : <Personali />}
    </PlatformCompanyProvider>
  );
}
