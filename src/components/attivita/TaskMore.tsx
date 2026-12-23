import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Workflow } from "lucide-react";
import { TaskSection } from "./TaskSection";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { TaskTagPicker } from "./TaskTagPicker";
import { TaskTagBadge } from "./TaskTagBadge";
import { TaskDependencySection } from "./TaskDependencySection";

export default function TaskMore({ task, companyId }: {task: any; companyId: string}) {
  const tr = useT();
  const [expanded,setExpanded] = useState(false);
  return <TaskSection icon={Workflow} title={tr("Dipendenze")} onToggle={e=>setExpanded(e.currentTarget.open)}>
    {expanded && <TaskDependencySection taskId={task.id} companyId={companyId}/>}
  </TaskSection>;
}
export function TaskTags({ task, companyId }: {task: any; companyId: string}) {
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

  const removeTagMutation = useMutation({ meta: { avvisoProprio: true },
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


  return <div className="flex flex-wrap items-center gap-1.5">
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
  </div>;
}
