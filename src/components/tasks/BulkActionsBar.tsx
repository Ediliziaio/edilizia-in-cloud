import type { ScheduleRow } from "@/lib/attivita/piano";
import { BulkSchedule } from "./BulkSchedule";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CheckCircle2, Trash2, X, ArrowUpDown, UserPlus } from "lucide-react";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { type TaskStatusDefinition, buildTaskStatusUpdate } from "@/lib/taskStatuses";
import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface BulkActionsBarProps {
  canAssign: boolean;
  selectedIds: Set<string>;
  onClear: () => void;
  statusOptions?: TaskStatusDefinition[];
  /** Le attività caricate: servono per ricordare gli stati precedenti e offrire "Annulla". */
  tasks?: Array<ScheduleRow & { status?: string | null; completed_at?: string | null }>;
  /** Serve per popolare "Assegna a" con lo staff dell'azienda. */
  companyId?: string | null;
}

export function BulkActionsBar({ canAssign, selectedIds, onClear, statusOptions = [], tasks = [], companyId = null }: BulkActionsBarProps) {
  const tr = useT();
  const { data: staff = [] } = useCompanyStaffUsers(canAssign ? companyId : null);
  const queryClient = useQueryClient();
  const count = selectedIds.size;
  const selection = tasks.filter(task => selectedIds.has(task.id));
  const [assigning, setAssigning] = useState(false);
  const eligible = canAssign && selection.length === count && selection.every(t => !t.ufficio_id && t.updated_at);
  const [dialogoAperto, setDialogoAperto] = useState(false);
  const conferma = useConfermaQuantita(count, dialogoAperto);

  /** Riporta ogni attività al suo stato di prima (raggruppando per stato: poche query). */
  const ripristinaStati = async (prima: Array<{ id: string; status: string | null; completed_at: string | null }>) => {
    const gruppi = new Map<string, { ids: string[]; status: string | null; completed_at: string | null }>();
    for (const p of prima) {
      const k = `${p.status ?? ""}|${p.completed_at ?? ""}`;
      if (!gruppi.has(k)) gruppi.set(k, { ids: [], status: p.status, completed_at: p.completed_at });
      gruppi.get(k)!.ids.push(p.id);
    }
    for (const g of gruppi.values()) {
      const { error } = await supabase.from("tasks").update({ status: g.status ?? "da_fare", completed_at: g.completed_at } as any).eq("company_id", companyId!).in("id", g.ids);
      if (error) { toast.error(tr("Annullamento non riuscito"), { description: error.message }); return; }
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    toast.success(prima.length === 1 ? tr("1 attività ripristinata") : tr("{n} attività ripristinate", { n: prima.length }));
  };

  const handleBulkComplete = async () => {
    const ids = Array.from(selectedIds);
    const prima = ids.map((id) => {
      const t = tasks.find((x) => x.id === id);
      return { id, status: t?.status ?? null, completed_at: t?.completed_at ?? null };
    });
    const doneStatus = statusOptions.find((status) => status.stage === "done")?.value || "completata";
    const { error } = await supabase
      .from("tasks")
      .update(buildTaskStatusUpdate(doneStatus, statusOptions) as any)
      .eq("company_id", companyId!).in("id", ids);
    if (error) {
      toast.error(tr("Errore"), { description: error.message });
    } else {
      toast.success(ids.length === 1 ? tr("1 attività completata") : tr("{n} attività completate", { n: ids.length }), {
        duration: 8000,
        action: { label: tr("Annulla"), onClick: () => { void ripristinaStati(prima); } },
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      onClear();
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    const { error } = await supabase.from("tasks").delete().eq("company_id", companyId!).in("id", ids);
    if (error) {
      toast.error(tr("Errore"), { description: error.message });
    } else {
      toast.success(tr("{n} attività eliminate", { n: ids.length }));
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      onClear();
    }
  };

  const handleBulkPriority = async (priority: string) => {
    const ids = Array.from(selectedIds);
    const { error } = await supabase.from("tasks").update({ priority }).eq("company_id", companyId!).in("id", ids);
    if (error) {
      toast.error(tr("Errore"), { description: error.message });
    } else {
      toast.success(tr("Priorità aggiornata per {n} attività", { n: ids.length }));
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      onClear();
    }
  };

  const handleBulkStatus = async (status: string) => {
    const ids = Array.from(selectedIds);
    const { error } = await supabase.from("tasks").update(buildTaskStatusUpdate(status, statusOptions) as any).eq("company_id", companyId!).in("id", ids);
    if (error) {
      toast.error(tr("Errore"), { description: error.message });
    } else {
      toast.success(tr("Stato aggiornato per {n} attività", { n: ids.length }));
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      onClear();
    }
  };

  // Riassegnare venti attività prima voleva dire aprirle una per una.
  const handleBulkAssign = async (userId: string) => {
    const ids = Array.from(selectedIds);
    const assegnatario = userId === "none" ? null : userId;
    if (!eligible || assigning || (assegnatario && !staff.some(p => p.id === assegnatario && canReceiveTask(p)))) return;
    setAssigning(true);
    const versions = selection.map(row => `and(id.eq.${row.id},updated_at.eq.${row.updated_at})`).join(",");
    const { data, error } = await supabase.from("tasks").update({ assigned_to: assegnatario })
      .eq("company_id", companyId!).is("ufficio_id", null).in("id", ids).or(versions).select("id");
    setAssigning(false);
    void queryClient.invalidateQueries({queryKey:["task-mail",companyId]});
    void queryClient.invalidateQueries({queryKey:["task-children"]});
    if (error || data?.length !== count) {
      toast.error(tr("Assegnazione non riuscita"), { description: error?.message ?? `${data?.length ?? 0} di ${count} aggiornate. Ricontrolla le attività cambiate.` });
      void queryClient.invalidateQueries({queryKey:queryKeys.tasks.all});
      onClear();
      return;
    }
    const chi = staff.find((u) => u.id === assegnatario);
    const nome = chi ? `${chi.first_name ?? ""} ${chi.last_name ?? ""}`.trim() : tr("nessuno");
    toast.success(ids.length === 1 ? tr("Attività assegnata a {nome}", { nome }) : tr("{n} attività assegnate a {nome}", { n: ids.length, nome }));
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    queryClient.invalidateQueries({ queryKey: ["my-task-count"] });
    onClear();
  };

  if (!companyId || count === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5">
      <span className="text-sm font-medium">{tr(count === 1 ? "{n} selezionata" : "{n} selezionate", { n: count })}</span>

      <Button variant="outline" size="sm" onClick={handleBulkComplete}>
        <CheckCircle2 className="h-4 w-4 mr-1.5" />
        {tr("Completa")}
      </Button>

      <Select onValueChange={handleBulkPriority}>
        <SelectTrigger className="w-[150px] h-8 text-sm">
          <ArrowUpDown className="h-3.5 w-3.5 mr-1.5" />
          <SelectValue placeholder={tr("Priorità")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
          <SelectItem value="normale">{tr("Normale")}</SelectItem>
          <SelectItem value="alta">{tr("Alta")}</SelectItem>
          <SelectItem value="urgente">{tr("Urgente")}</SelectItem>
        </SelectContent>
      </Select>

      <Select onValueChange={handleBulkStatus}>
        <SelectTrigger className="w-[160px] h-8 text-sm">
          <ArrowUpDown className="h-3.5 w-3.5 mr-1.5" />
          <SelectValue placeholder={tr("Stato")} />
        </SelectTrigger>
        <SelectContent>
          {statusOptions.filter(s => s.stage !== "blocked").map((status) => (
            <SelectItem key={status.value} value={status.value}>{tr(status.label)}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {canAssign && selection.length === count && <BulkSchedule company={companyId} rows={selection} clear={onClear}/>}
      {canAssign && <Select disabled={!eligible || assigning} onValueChange={handleBulkAssign}>
        <SelectTrigger className="w-[190px] h-8 text-sm" aria-label={tr("Assegna le attività selezionate")}>
          <UserPlus className="h-3.5 w-3.5 mr-1.5" />
          <SelectValue placeholder={tr("Assegna a")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{tr("Nessuno (togli assegnatario)")}</SelectItem>
          {staff.filter(canReceiveTask).map((u) => (
            <SelectItem key={u.id} value={u.id}>{`${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || tr("Utente")}</SelectItem>
          ))}
        </SelectContent>
      </Select>}

      {canAssign && !eligible && <span className="text-xs text-muted-foreground">Per riassegnare seleziona attività individuali aggiornate.</span>}
      <AlertDialog open={dialogoAperto} onOpenChange={setDialogoAperto}>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" className="text-destructive hover:text-destructive">
            <Trash2 className="h-4 w-4 mr-1.5" />
            {tr("Elimina")}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare {n} attività?", { n: count })}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Questa azione non può essere annullata.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <ConfermaQuantita stato={conferma} cosa="attività" />
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                if (!conferma.valida) { e.preventDefault(); return; }
                handleBulkDelete();
              }}
              disabled={!conferma.valida}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Button variant="ghost" size="sm" onClick={onClear} className="ml-auto" aria-label={tr("Annulla selezione")}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
