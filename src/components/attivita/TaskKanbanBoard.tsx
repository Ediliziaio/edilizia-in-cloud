import { useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import {isTaskBlockedStatus} from "@/lib/taskStatuses";
import { TaskCard } from "./TaskCard";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { logTaskActivity } from "@/lib/taskActivityLog";
import {
  TASK_STATUS_TONE_CLASSES,
  type TaskStatusDefinition,
  buildTaskStatusUpdate,
  getTaskStatusEventType,
  getTaskStatusTransitionDescription,
  mergeTaskStatusDefinitions,
} from "@/lib/taskStatuses";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskKanbanBoardProps {
  tasks: any[];
  admin: boolean;
  totals?: Record<string, number> | null;
  onColumn?: (status: string) => void;
  readOnly:boolean;
  statusOptions?: TaskStatusDefinition[];
  onTaskSelect: (task: any) => void;
  onAddTaskToColumn?: (status: string) => void;
}

export function TaskKanbanBoard({ totals,onColumn,admin,readOnly,tasks, statusOptions, onTaskSelect, onAddTaskToColumn }: TaskKanbanBoardProps) {
  const tr = useT();
  const queryClient = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const columns = statusOptions?.length
    ? statusOptions
    : mergeTaskStatusDefinitions({ observedStatuses: tasks.map((task) => task.status).filter(Boolean) });

  const allowed=(task:any)=>!!companyId && !!user?.id && !readOnly && (admin||task.assigned_to===user.id)&&!isTaskBlockedStatus(task.status,columns);
  const moveMutation = useMutation({
    mutationFn: async ({ task, newStatus }: { task: any; newStatus: string }) => {
      const updates = buildTaskStatusUpdate(newStatus, columns);
      if(!allowed(task)||!columns.some(c=>c.value===newStatus&&c.stage!=="blocked"))throw Error(tr("Stato"));
      let write=supabase.from("tasks").update(updates).eq("id",task.id).eq("company_id",companyId!);
      if(!admin)write=write.eq("assigned_to",user!.id);
      if(task.updated_at)write=write.eq("updated_at",task.updated_at);
      const {data,error}=await write.select("id").single();
      if(error||!data?.id)throw Error(tr("Attività modificata da un altro utente o non più accessibile. Ricarica."));
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId: task.id,
        taskTitle: task.title,
        eventType: getTaskStatusEventType(task.status, newStatus, columns),
        description: getTaskStatusTransitionDescription(task.status, newStatus, columns),
        changes: updates,
        beforeSnapshot: task,
        afterSnapshot: { ...task, ...updates },
      });
    },
    onSettled:(_,__,v)=>invalidateOfficeWorkspace(queryClient,v.task.order_id),
    onError:(err)=>toast.error(err.message),
    onSuccess: () => {
      toast.success(tr("Stato aggiornato"));
    },
  });

  const grouped = useMemo(() => {
    const map: Record<string, typeof tasks> = Object.fromEntries(columns.map((column): [string, typeof tasks] => [column.value, []]));
    tasks.forEach((t) => {
      if (map[t.status]) map[t.status].push(t);
    });
    return map;
  }, [tasks, columns]);

  const onDragOver = (e: React.DragEvent) => e.preventDefault();

  const onDrop = (e: React.DragEvent, targetStatus: string) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData("taskId");
    const fromStatus = e.dataTransfer.getData("fromStatus");
    if (taskId && fromStatus !== targetStatus) {
      const task = tasks.find((item) => item.id === taskId);
      if (task && allowed(task) && !moveMutation.isPending && fromStatus===task.status && !isTaskBlockedStatus(targetStatus,columns)) moveMutation.mutate({ task, newStatus: targetStatus });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {columns.map((col) => {
        const items = grouped[col.value] || [];
        const tone = TASK_STATUS_TONE_CLASSES[col.tone] || TASK_STATUS_TONE_CLASSES.slate;
        return (
          <div
            key={col.value}
            className={cn(
              "flex flex-col rounded-lg border border-t-4 bg-muted/30",
              tone.column
            )}
            onDragOver={onDragOver}
            onDrop={(e) => onDrop(e, col.value)}
          >
            <div className={cn("flex items-center justify-between px-3 py-2 border-b", tone.panel)}>
              <div className="min-w-0">
                <span className="block truncate text-sm font-medium">{tr(col.label)}</span>
                {col.description && (
                  <span className="block truncate text-[10px] text-muted-foreground">{tr(col.description)}</span>
                )}
              </div>
              {totals && onColumn && (totals[col.value] ?? 0) > items.length
                ? <button className="text-xs underline" onClick={() => onColumn(col.value)}>{tr("Vedi {n}", {n: totals[col.value]})}</button>
                : <Badge variant="secondary" className="text-xs">{items.length}</Badge>}
            </div>
            <ScrollArea className="flex-1 max-h-[calc(100vh-420px)] min-h-[200px]">
              <div className="p-2 space-y-2">
                {items.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    {totals?.[col.value] ? tr("Attività nelle altre pagine") : tr("Nessuna attività")}
                  </div>
                ) : (
                  items.map((task) => (
                    <div
                      key={task.id}
                      draggable={allowed(task)&&!moveMutation.isPending}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("taskId", task.id);
                        e.dataTransfer.setData("fromStatus", task.status);
                      }}
                      className={allowed(task)?"cursor-grab active:cursor-grabbing":""}
                    >
                      <TaskCard task={task} statusOptions={columns} onSelect={() => onTaskSelect(task)} />
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
            {onAddTaskToColumn && !readOnly && col.stage!=="blocked" && (
              <div className="p-2 border-t bg-background/30">
                <button
                  onClick={() => onAddTaskToColumn(col.value)}
                  className="w-full text-left text-sm text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-2 py-1.5 rounded hover:bg-muted transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tr("Aggiungi attività")}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
