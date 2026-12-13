import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, X, Lock, ArrowRight, Search, CheckCircle2 } from "lucide-react";
import { ChipIcona } from "./SezioneCard";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { isTaskDoneStatus } from "@/lib/taskStatuses";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const PRIORITY_DOT: Record<string, string> = {
  bassa:   "bg-slate-400",
  normale: "bg-blue-500",
  alta:    "bg-orange-500",
  urgente: "bg-red-500",
};

interface DepTask {
  id: string;
  title: string;
  status: string;
  priority: string;
}

interface TaskDependencySectionProps {
  taskId: string;
  companyId: string;
}

export function TaskDependencySection({ taskId, companyId }: TaskDependencySectionProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");

  const { solaLettura, isLoading: permissionsLoading } = usePermissions();
  const debouncedSearch = useDebounce(search.trim(), 250);
  const qk = ["task-dependencies", companyId, taskId];

  // Tasks this task depends on (blockers)
  // Use explicit table hint `tasks!fk_column` because task_dependencies has two FKs to tasks
  const { data: blockers = [], isError: blockersError, isPending: blockersPending, refetch: refetchBlockers } = useQuery({
    queryKey: [...qk, "blockers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_dependencies")
        .select("depends_on:tasks!depends_on_id(id, title, status, priority)")
        .eq("task_id", taskId);
      if (error) throw error;
      return (data ?? []).map((r: any) => r.depends_on).filter(Boolean) as DepTask[];
    },
    enabled: !!taskId && !!companyId,
  });

  // Tasks blocked by this task
  const { data: blocking = [], isError: blockingError, isPending: blockingPending, refetch: refetchBlocking } = useQuery({
    queryKey: [...qk, "blocking"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_dependencies")
        .select("task:tasks!task_id(id, title, status, priority)")
        .eq("depends_on_id", taskId);
      if (error) throw error;
      return (data ?? []).map((r: any) => r.task).filter(Boolean) as DepTask[];
    },
    enabled: !!taskId && !!companyId,
  });

  // All tasks in company for picker (excluding self and already linked)
  const { data: allTasks = [], isError: pickerError, isFetching: pickerLoading, refetch: refetchPicker } = useQuery({
    queryKey: ["all-tasks-for-dep", companyId, taskId, debouncedSearch],
    queryFn: async () => {
      let query = supabase
        .from("tasks")
        .select("id, title, status, priority")
        .eq("company_id", companyId)
        .neq("id", taskId)
        .order("created_at", { ascending: false })
        .order("id")
        .limit(51);
      if (debouncedSearch) query = query.ilike("title", `%${debouncedSearch.replace(/[\\%_]/g, "\\$&")}%`);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as DepTask[];
    },
    enabled: addOpen && !!companyId && !!taskId && !solaLettura && !permissionsLoading,
  });

  const blockerIds = new Set(blockers.map((t) => t.id));
  const blockingIds = new Set(blocking.map((t) => t.id));
  const observedStatuses = [...blockers, ...blocking, ...allTasks].map((task) => task.status).filter(Boolean);
  const { statuses: statusOptions } = useTaskStatuses(companyId, observedStatuses);

  const addMutation = useMutation({
    mutationFn: async (dependsOnId: string) => {
      if (solaLettura || permissionsLoading || blockersError || blockingError) throw new Error("Dipendenze non modificabili");
      const { error } = await supabase
        .from("task_dependencies")
        .insert({ task_id: taskId, depends_on_id: dependsOnId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk });
      setAddOpen(false);
    },
    onError: () => toast.error(tr("Errore aggiunta dipendenza")),
  });

  const removeMutation = useMutation({
    mutationFn: async ({ task_id, depends_on_id }: { task_id: string; depends_on_id: string }) => {
      if (solaLettura || permissionsLoading) throw new Error("Sei in sola lettura");
      const { error } = await supabase
        .from("task_dependencies")
        .delete()
        .eq("task_id", task_id)
        .eq("depends_on_id", depends_on_id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk }),
    onError: () => toast.error(tr("Errore rimozione dipendenza")),
  });

  const filtered = allTasks.slice(0, 50).filter((t) => {
    if (blockerIds.has(t.id) || blockingIds.has(t.id)) return false;
    return t.title.toLowerCase().includes(debouncedSearch.toLowerCase());
  });

  const canShowDependencies = !blockersError && !blockingError && !blockersPending && !blockingPending;
  const hasBlockers = canShowDependencies && blockers.some((t) => !isTaskDoneStatus(t.status, statusOptions));

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <ChipIcona icon={Lock} tono="arancio" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex-1">
          {tr("Dipendenze")}
        </span>
        {hasBlockers && (
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 text-warning">
            {tr("Bloccata")}
          </Badge>
        )}
        {!solaLettura && !permissionsLoading && <Popover open={addOpen} onOpenChange={(v) => { setAddOpen(v); if (v) setSearch(""); }}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground hover:text-foreground" disabled={blockersError || blockingError || blockersPending || blockingPending}>
              <Plus className="h-3.5 w-3.5 mr-1" />
              {tr("Aggiungi")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-0" align="start">
            <div className="p-2 border-b">
              <p className="text-xs text-muted-foreground mb-1.5 px-1">
                {tr("Questa task dipende da:")}
              </p>
              <div className="relative">
                <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder={tr("Cerca attività...")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-7 text-sm pl-7"
                  autoFocus
                />
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto">
              {pickerError ? (
                <div role="alert" className="p-3 text-xs"><p>{tr("Non riesco a cercare le attività.")}</p><Button size="sm" variant="outline" onClick={() => void refetchPicker()}>{tr("Riprova")}</Button></div>
              ) : pickerLoading || search.trim() !== debouncedSearch ? (
                <p role="status" className="p-4 text-xs text-muted-foreground">{tr("Cerco le attività…")}</p>
              ) : filtered.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  {search ? tr("Nessun risultato") : tr("Nessuna altra attività")}
                </p>
              ) : (
                filtered.map((t) => (
                  <button
                    key={t.id}
                    className="w-full text-left px-3 py-2 hover:bg-muted transition-colors flex items-center gap-2"
                    onClick={() => addMutation.mutate(t.id)}
                    disabled={addMutation.isPending}
                  >
                    <span className={cn("w-2 h-2 rounded-full shrink-0", PRIORITY_DOT[t.priority] ?? "bg-slate-400")} />
                    <span dir="auto" className="flex-1 text-sm truncate">{t.title}</span>
                    {isTaskDoneStatus(t.status, statusOptions) && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                    )}
                  </button>
                ))
              )}
            </div>
            {allTasks.length > 50 && !pickerLoading && <p className="border-t p-2 text-xs text-muted-foreground">{tr("Mostro le prime 50 attività. Affina la ricerca per trovarne altre.")}</p>}
          </PopoverContent>
        </Popover>}
      </div>

      {(blockersError || blockingError) ? <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs"><p>{tr("Non riesco a leggere le dipendenze. Non significa che siano assenti.")}</p><Button variant="ghost" size="sm" onClick={() => { void refetchBlockers(); void refetchBlocking(); }}>{tr("Riprova")}</Button></div> : (blockersPending || blockingPending) ? <p role="status" className="pl-7 text-xs text-muted-foreground">{tr("Carico le dipendenze…")}</p> : blockers.length === 0 && blocking.length === 0 && (
        <p className="text-xs text-muted-foreground/60 italic pl-7">{tr("Nessuna dipendenza")}</p>
      )}

      {/* Blockers: tasks this depends on */}
      {canShowDependencies && blockers.length > 0 && (
        <div className="pl-7 space-y-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{tr("Dipende da")}</p>
          {blockers.map((t) => (
            <div key={t.id} className={cn(
              "flex items-center gap-2 rounded border px-2.5 py-1.5",
              !isTaskDoneStatus(t.status, statusOptions) ? "border-warning/40 bg-warning/5" : "border-border",
            )}>
              <span className={cn("w-2 h-2 rounded-full shrink-0", PRIORITY_DOT[t.priority] ?? "bg-slate-400")} />
              <span className={cn("flex-1 text-sm truncate", isTaskDoneStatus(t.status, statusOptions) && "line-through text-muted-foreground")}>
                {t.title}
              </span>
              {isTaskDoneStatus(t.status, statusOptions)
                ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                : <Lock className="h-3 w-3 text-warning shrink-0" />
              }
              {!solaLettura && !permissionsLoading && <button
                className="text-muted-foreground hover:text-destructive transition-colors"
                onClick={() => removeMutation.mutate({ task_id: taskId, depends_on_id: t.id })}
                title={tr("Rimuovi dipendenza")}
                aria-label={tr("Rimuovi dipendenza")}
              >
                <X className="h-3 w-3" />
              </button>}
            </div>
          ))}
        </div>
      )}

      {/* Blocking: tasks that depend on this */}
      {canShowDependencies && blocking.length > 0 && (
        <div className="pl-7 space-y-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{tr("Sblocca")}</p>
          {blocking.map((t) => (
            <div key={t.id} className="flex items-center gap-2 rounded border px-2.5 py-1.5 border-primary/20 bg-primary/5">
              <ArrowRight className="h-3 w-3 text-primary shrink-0" />
              <span dir="auto" className="flex-1 text-sm truncate">{t.title}</span>
              {isTaskDoneStatus(t.status, statusOptions) && (
                <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
