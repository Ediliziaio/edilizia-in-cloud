import { lazy, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const Editor = lazy(() => import("@/pages/azienda/AttivitaStaff").then(m => ({ default: m.ExistingTaskEditor })));

interface TaskDetailPanelProps {
  task: any | null;
  onSaved?: () => void;
  onClose: () => void;
}

export function TaskDetailPanel({task, onClose, onSaved}: TaskDetailPanelProps) {
  const { effectiveCompany, user, role } = useAuth();
  const access = usePermissions();
  const t = useT();
  if (!task || !user?.id || !effectiveCompany?.id || task.company_id !== effectiveCompany.id || access.isLoading) return null;
  return <Suspense fallback={<p role="status">{t("Caricamento…")}</p>}>
    <Editor key={[task.company_id,user.id,role,task.id].join(":")} task={task} onClose={onClose} onSaved={onSaved}/>
  </Suspense>;
}
