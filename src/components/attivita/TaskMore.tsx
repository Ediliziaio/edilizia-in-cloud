import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ChipIcona } from "./SezioneCard";
import { TASK_FIELD_LABELS } from "@/lib/taskActivityLog";
import { TaskStatusBadge } from "@/components/tasks/TaskStatusBadge";
import { getTaskStatusDefinition, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";


import { TaskTagPicker } from "./TaskTagPicker";
import { TaskTagBadge } from "./TaskTagBadge";
import { TaskDependencySection } from "./TaskDependencySection";
const TASK_EVENT_LABELS: Record<string, string> = {
  task_created: "ha creato l'attività",
  task_updated: "ha modificato l'attività",
  task_completed: "ha completato l'attività",
  task_reopened: "ha riaperto l'attività",
  task_review_requested: "ha mandato l'attività in revisione",
  task_status_changed: "ha cambiato stato",
  task_deleted: "ha eliminato l'attività",
};

/** «12 mar 2026 alle 09:30» nella lingua di chi guarda (prima «alle» stava dentro il formato). */
function dataOra(iso: string, tr: ReturnType<typeof useT>) {
  const d = new Date(iso);
  return tr("{data} alle {ora}", {
    data: format(d, "d MMM yyyy", { locale: dateFnsCampo() }),
    ora: format(d, "HH:mm"),
  });
}
function formatProfileName(profile: any, fallback = "Utente") {
  const name =
    `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim();
  return name || fallback;
}

function TaskActivityLog({
  task,
  companyId,
  creatorName,
  statusOptions,
}: {
  task: any;
  companyId: string;
  creatorName: string;
  statusOptions: TaskStatusDefinition[];
}) {
  const tr = useT();
  const { user } = useAuth();
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["task-activity-log", companyId, task?.id, user?.id],
    queryFn: async () => {
      if (!companyId || !task?.id) return [];
      const { data, error } = await supabase
        .from("company_activity_log")
        .select(
          "id, created_at, actor_name, user_id, action, event_type, description, changes, before_snapshot, after_snapshot, details",
        )
        .eq("company_id", companyId)
        .eq("target_id", task.id)
        .or("target_table.eq.tasks,target_type.eq.tasks,target_type.eq.task")
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) return [];
      return (data || []) as any[];
    },
    enabled: !!companyId && !!task?.id,
    staleTime: 15_000,
  });

  const renderStatusTransition = (log: any) => {
    const beforeStatus = log.before_snapshot?.status;
    const afterStatus = log.after_snapshot?.status || log.changes?.status;
    if (!afterStatus || beforeStatus === afterStatus) return null;
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {beforeStatus && (
          <TaskStatusBadge
            status={beforeStatus}
            statuses={statusOptions}
            compact
          />
        )}
        {beforeStatus && (
          <span className="text-[10px] text-muted-foreground">{tr("verso")}</span>
        )}
        <TaskStatusBadge
          status={afterStatus}
          statuses={statusOptions}
          compact
        />
      </div>
    );
  };

  const renderChangeBadges = (changes: unknown) => {
    if (!changes || typeof changes !== "object" || Array.isArray(changes))
      return null;
    const fields = Object.keys(changes as Record<string, unknown>).filter(
      (field) => field !== "updated_at",
    );
    if (fields.length === 0) return null;
    return (
      <div className="mt-1 flex flex-wrap gap-1">
        {fields.slice(0, 4).map((field) => (
          <Badge
            key={field}
            variant="outline"
            className="h-5 px-1.5 text-[10px]"
          >
            {TASK_FIELD_LABELS[field] ? tr(TASK_FIELD_LABELS[field]) : field}
          </Badge>
        ))}
        {fields.length > 4 && (
          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
            +{fields.length - 4}
          </Badge>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <ChipIcona icon={History} tono="neutro" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          {tr("Cronologia")}
        </span>
        {logs.length > 0 && (
          <span className="ml-auto text-[10px] text-muted-foreground">
            {logs.length}
          </span>
        )}
      </div>

      <div className="rounded-lg border bg-muted/20">
        {isLoading ? (
          <div className="space-y-2 p-3">
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
          </div>
        ) : logs.length > 0 ? (
          <div className="divide-y">
            {logs.map((log: any) => {
              const eventType = log.event_type || log.action;
              const actor =
                log.actor_name ||
                (log.user_id === task.created_by ? creatorName : tr("Utente"));
              const description =
                log.description ||
                (TASK_EVENT_LABELS[eventType] ? tr(TASK_EVENT_LABELS[eventType]) : tr("ha aggiornato l'attività"));
              const afterStatus =
                log.after_snapshot?.status || log.changes?.status;
              const statusTone = afterStatus
                ? getTaskStatusDefinition(afterStatus, statusOptions)
                : null;
              return (
                <div key={log.id} className="flex gap-3 p-3">
                  <div
                    className={`mt-1 h-2 w-2 shrink-0 rounded-full ${statusTone?.tone === "amber" ? "bg-amber-500" : statusTone?.tone === "emerald" ? "bg-emerald-500" : statusTone?.tone === "blue" ? "bg-blue-500" : "bg-primary/70"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <span className="font-medium">{actor}</span>{" "}
                      <span className="text-muted-foreground">
                        {description}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {dataOra(log.created_at, tr)}
                    </p>
                    {renderStatusTransition(log)}
                    {renderChangeBadges(log.changes)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2 p-3">
            <div className="flex gap-3">
              <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary/70" />
              <div>
                <p className="text-sm">
                  <span className="font-medium">{creatorName}</span>{" "}
                  <span className="text-muted-foreground">
                    {tr("ha creato l'attività")}
                  </span>
                </p>
                {task.created_at && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {dataOra(task.created_at, tr)}
                  </p>
                )}
              </div>
            </div>
            {task.updated_at && task.updated_at !== task.created_at && (
              <div className="flex gap-3">
                <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-muted-foreground/40" />
                <div>
                  <p className="text-sm text-muted-foreground">
                    {tr("Ultima modifica registrata")}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {dataOra(task.updated_at, tr)}
                  </p>
                </div>
              </div>
            )}
            <p className="pl-5 text-[11px] text-muted-foreground">
              {tr("Le nuove modifiche compariranno qui con nome, data e campi cambiati.")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TaskMore({ task, companyId }: {task: any; companyId: string}) {
  const tr = useT();
  const [expanded,setExpanded] = useState(false);
  return <details className="rounded-xl border p-3" onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">{tr("Etichette")} · {tr("Dipendenze")}</summary>
    {expanded && <TaskMoreContent {...{task,companyId}}/>}
  </details>;
}
function TaskMoreContent({ task, companyId }: {task: any; companyId: string}) {
  const tr = useT();
  const { user } = useAuth();
  const { data: assignedTags = [], refetch: refetchTags } = useQuery({
    queryKey: ["task-tags-assigned", task?.id,companyId,user?.id],
    queryFn: async () => {
      if (!task?.id) return [];
      const { data, error } = await supabase
        .from("task_tag_assignments")
        .select("tag:task_tags(id, name, color)")
        .eq("task_id", task.id);
      if (error) return [];
      return (data ?? []).map((r: any) => r.tag).filter(Boolean) as {
        id: string;
        name: string;
        color: string;
      }[];
    },
    enabled: !!task?.id,
  });

  const removeTagMutation = useMutation({
    mutationFn: async (tagId: string) => {
      const { error } = await supabase
        .from("task_tag_assignments")
        .delete()
        .eq("task_id", task.id)
        .eq("tag_id", tagId);
      if (error) throw error;
    },
    onSuccess: () => refetchTags(),
    onError: () => toast.error(tr("Errore rimozione tag")),
  });


  return <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {assignedTags.map((tag) => (
                  <TaskTagBadge
                    key={tag.id}
                    name={tag.name}
                    color={tag.color}
                    onRemove={() => removeTagMutation.mutate(tag.id)}
                  />
                ))}
                <TaskTagPicker
                  taskId={task.id}
                  assignedTags={assignedTags}
                  onChanged={() => refetchTags()}
                />
              </div>

    <TaskDependencySection taskId={task.id} companyId={companyId}/>

  </div>;
}

export function TaskChangeLog({task,companyId,statusOptions}: {task:any;companyId:string;statusOptions:TaskStatusDefinition[]}) {
  const tr = useT();
  const { user } = useAuth();
  const { data: creatorProfile } = useQuery({
    queryKey: ["task-creator-profile", companyId, user?.id, task?.created_by],
    queryFn: async () => {
      if (!task?.created_by) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name")
        .eq("id", task.created_by)
        .maybeSingle();
      if (error) return null;
      return data;
    },
    enabled: !!task?.created_by && !task?.creator_profile,
    staleTime: 5 * 60_000,
  });


  const creatorName = formatProfileName(task.creator_profile || creatorProfile, tr("Utente"));
  return <TaskActivityLog {...{task,companyId,creatorName,statusOptions}}/>;
}
