import { useTaskDraft } from "@/lib/attivita/useTaskDraft";
import { usePermissions } from "@/hooks/usePermissions";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { taskToday } from "@/lib/attivita/workspace";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskQuickAddProps {
  defaultAssignedTo?: string | null;
  onAdvancedCreate?: () => void;
}

export function TaskQuickAdd({ defaultAssignedTo, onAdvancedCreate }: TaskQuickAddProps) {
  const {user,effectiveCompany}=useAuth();
  return <QuickForm key={JSON.stringify([effectiveCompany?.id,user?.id,defaultAssignedTo])} defaultAssignedTo={defaultAssignedTo} onAdvancedCreate={onAdvancedCreate}/>;
}
function QuickForm({defaultAssignedTo,onAdvancedCreate}:TaskQuickAddProps){
  const t = useT();
  const { user, effectiveCompany, role, isImpersonating } = useAuth();
  const {solaLettura,isLoading} = usePermissions();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();


  const resolveAssignedTo = () => (
    defaultAssignedTo === null ? "none" : (defaultAssignedTo || user?.id || "none")
  );

  const draft=useTaskDraft(JSON.stringify(["regia",companyId,user?.id,role,isImpersonating,defaultAssignedTo,solaLettura]));
  const {text:value,edit:setValue,literal,setLiteral,assign:setAssignedTo}=draft;
  const assignedTo=draft.assignee??resolveAssignedTo();
  const intent=quickIntent(value,taskToday(),literal);
  const { data: teamMembers = [] } = useCompanyStaffUsers(companyId);

  const assignableUsers = (() => {
    const map = new Map<string, { id: string; name: string }>();
    if (user?.id) map.set(user.id, { id: user.id, name: t("Me stesso") });
    teamMembers.forEach((member) => {
      map.set(member.id, {
        id: member.id,
        name: `${member.first_name} ${member.last_name}`.trim() || t("Utente"),
      });
    });
    return Array.from(map.values());
  })();

  const createMutation = useMutation({
    mutationFn: async (title: string) => {
      if (!companyId || !user || solaLettura || isLoading || (assignedTo!=="none" && !assignableUsers.some(u=>u.id===assignedTo))) throw new Error("Missing context");
      const payload = {
        company_id: companyId,
        title: title.trim(),
        status: "da_fare",
        priority: intent.priority, due_date:intent.due||null,
        category: "generale",
        created_by: user.id,
        assigned_to: assignedTo === "none" ? null : assignedTo,
      };
      const id=draft.request(JSON.stringify(payload));
      const { data: createdTask, error } = await supabase
        .from("tasks")
        .insert({...payload,id})
        .select("id, title")
        .single();
      if (error?.code==="23505") {
        const existing=await supabase.from("tasks").select("id").eq("company_id",companyId).eq("created_by",user.id).eq("id",id).maybeSingle();
        if(existing.data?.id===id) return {id,draft};
      }
      if (error) throw error;
      await logTaskActivity({
        companyId,
        userId: user.id,
        taskId: createdTask?.id,
        taskTitle: createdTask?.title || title.trim(),
        eventType: "task_created",
        description: "ha creato l'attività con aggiunta rapida",
        afterSnapshot: payload,
      });
      return {id,draft};
    },
    onSuccess: ({id,draft}) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      queryClient.invalidateQueries({ queryKey: ["my-task-count"] });
      draft.clear(id);
      toast.success(t("Attività creata"));
    },
    onError: (e: any) => toast.error(t("Errore"), { description: e.message }),
  });

  const handleSubmit = () => {
    if (solaLettura || isLoading || !value.trim()) return;
    if(!createMutation.isPending) createMutation.mutate(intent.title);
  };

  if (solaLettura || isLoading) return null;
  // Una riga sola, senza riquadro né titolo: sta nella barra dei filtri della
  // pagina Attività (prima era una scheda a sé, con intestazione, e spingeva
  // la tabella sotto la piega).
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="relative min-w-[200px] flex-1">
        <Plus className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={value}
          onChange={(e) => {setValue(e.target.value);}}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit();
          }}
          placeholder={t("Nuova attività: scrivi il titolo e premi Invio...")}
          className="h-9 pl-9"
          disabled={createMutation.isPending}
          maxLength={200}
          aria-label={t("Aggiunta rapida attività")}
        />
      </div>
      {intent.parsed && <button type="button" onClick={()=>setLiteral(true)} className="rounded-md bg-primary/10 px-2 py-1 text-xs text-primary">{intent.due} · {intent.priority} ×</button>}
      <Select disabled={createMutation.isPending} value={assignedTo} onValueChange={next=>{
        if(next===assignedTo) return;
        setAssignedTo(next);
      }}>
        <SelectTrigger className="h-9 w-full sm:w-[190px]" aria-label={t("Assegna a")}>
          <UserPlus className="mr-2 h-4 w-4 text-muted-foreground" />
          <SelectValue placeholder={t("Assegna a")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t("Da assegnare")}</SelectItem>
          {assignableUsers.map((member) => (
            <SelectItem key={member.id} value={member.id}>
              {member.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        {/* Contorno, non pieno: l'azione in evidenza della pagina è «Nuova attività». */}
        <Button variant="outline" className="h-9 gap-2" onClick={handleSubmit} disabled={!value.trim() || createMutation.isPending}>
          <Plus className="h-4 w-4" />
          {t("Aggiungi")}
        </Button>
        {onAdvancedCreate && (
          <Button variant="ghost" size="sm" className="h-9 px-2 text-xs whitespace-nowrap" onClick={onAdvancedCreate}>
            {t("Scheda completa")}
          </Button>
        )}
      </div>
    </div>
  );
}
