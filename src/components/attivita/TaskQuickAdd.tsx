import { useTaskDraft } from "@/lib/attivita/useTaskDraft";
import { usePermissions } from "@/hooks/usePermissions";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { taskToday } from "@/lib/attivita/workspace";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskQuickAddProps {
  defaultAssignedTo?: string | null;
}

export function TaskQuickAdd({ defaultAssignedTo }: TaskQuickAddProps) {
  const {user,effectiveCompany}=useAuth();
  return <QuickForm key={JSON.stringify([effectiveCompany?.id,user?.id,defaultAssignedTo])} defaultAssignedTo={defaultAssignedTo}/>;
}
function QuickForm({defaultAssignedTo}:TaskQuickAddProps){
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
  const creando = createMutation.isPending, scritto = !!value.trim();
  // La prima riga dell'elenco, con lo stesso aspetto di quella dell'agenda personale.
  // Mentre salva il campo resta attivo (sola lettura): così si scrive subito la prossima.
  return (
    <div className="flex items-center gap-2.5">
      <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) handleSubmit();
          if (e.key === "Escape") { setValue(""); e.currentTarget.blur(); }
        }}
        placeholder={t("Aggiungi attività…")}
        readOnly={creando}
        maxLength={200}
        aria-label={t("Aggiunta rapida attività")}
        className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      {/* Quello che si è capito dal testo («domani», «urgente»), prima di salvare. */}
      {intent.parsed && <p role="status" className="shrink-0 text-xs text-muted-foreground">
        {intent.due ? dataBreve(intent.due) : t("Senza data")} · {t(PRIORITY_CONFIG[intent.priority].label)}
        <button type="button" className="ms-2 text-primary underline" onClick={() => setLiteral(true)}>{t("Annulla")}</button>
      </p>}
      {/* Persona e conferma servono solo quando c'è un titolo. */}
      {scritto && <>
        <Select disabled={creando} value={assignedTo} onValueChange={(next) => { if (next !== assignedTo) setAssignedTo(next); }}>
          <SelectTrigger className="h-7 w-auto max-w-52 shrink-0 gap-1.5 px-2.5 text-xs" aria-label={t("Assegna a")}>
            <UserPlus aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate"><SelectValue placeholder={t("Assegna a")} /></span>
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
        {/* Contorno, non pieno: l'azione in evidenza della pagina è «Nuova». */}
        <Button variant="outline" size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={handleSubmit} disabled={creando}>
          {creando ? <Loader2 aria-label={t("Salvataggio…")} className="size-3.5 animate-spin" /> : t("Aggiungi")}
        </Button>
      </>}
    </div>
  );
}
