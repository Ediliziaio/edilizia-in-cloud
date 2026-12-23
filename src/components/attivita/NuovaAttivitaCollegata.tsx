import { lazy, Suspense, useState } from "react";
import { ListPlus, Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { RelatedTasks } from "./TaskDocuments";
import { taskRecordPath, usePuoCollegare, type TaskKind } from "./TaskLinks";

const TaskDialog = lazy(() => import("@/components/tasks/TaskDialog").then(m => ({ default: m.TaskDialog })));

/** «+ Attività» nella scheda di un documento: apre la nuova attività con il collegamento già messo. */
export function NuovaAttivitaCollegata({ kind, id, className }: { kind: TaskKind; id?: string | null; className?: string }) {
  const t = useT();
  const { solaLettura } = usePermissions();
  const allowed = usePuoCollegare(kind);
  const { effectiveCompany, user } = useAuth();
  const { pathname } = useLocation();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!id || !allowed || !effectiveCompany) return null;
  const record = taskRecordPath(kind, id);
  // Nella pagina della scheda le attività sono già nella barra in alto; nei popup e nelle impostazioni no.
  const elenco = !!record.search || pathname.replace(/\/dettaglio$/, "") !== record.path.replace(/\/dettaglio$/, "");
  return <>
    {elenco && <RelatedTasks inScheda company={effectiveCompany.id} path={record.path} search={record.search} />}
    {!solaLettura && <Button type="button" variant="ghost" size="sm" aria-label={t("Nuova attività")} title={t("Nuova attività")}
      className={cn("shrink-0 gap-1 px-2 font-normal text-muted-foreground hover:text-foreground max-sm:w-8 max-sm:!px-0 [details+&>span]:hidden", className)} onClick={() => setOpen(true)}>
      <Plus className="size-4 max-sm:hidden" aria-hidden />
      <ListPlus className="size-4 sm:hidden" aria-hidden />
      <span className="max-sm:hidden">{t("Attività")}</span>
    </Button>}
    {open && <Suspense fallback={null}>
      <TaskDialog workspace open onOpenChange={setOpen} defaultLinks={[{ kind, id }]} defaultAssignedTo={user?.id}
        onSaved={() => { void client.invalidateQueries({ queryKey: ["tasks"] }); }} />
    </Suspense>}
  </>;
}
