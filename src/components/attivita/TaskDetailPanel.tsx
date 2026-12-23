import { lazy, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { SchedaInArrivo } from "./SchedaInArrivo";

const Editor = lazy(() => import("@/pages/azienda/AttivitaStaff").then(m => ({ default: m.ExistingTaskEditor })));

interface TaskDetailPanelProps {
  task: any | null;
  /** Apre la scheda sulla conversazione. */
  messaggi?: boolean;
  onSaved?: () => void;
  onClose: () => void;
}

export function TaskDetailPanel({task, messaggi, onClose, onSaved}: TaskDetailPanelProps) {
  const { effectiveCompany, user, role } = useAuth();
  const access = usePermissions();
  if (!task || !user?.id || !effectiveCompany?.id || task.company_id !== effectiveCompany.id || access.isLoading) return null;
  return <Suspense fallback={<SchedaInArrivo chiudi={onClose} />}>
    <Editor key={[task.company_id,user.id,role,task.id].join(":")} task={task} messaggi={messaggi} onClose={onClose} onSaved={onSaved}/>
  </Suspense>;
}
