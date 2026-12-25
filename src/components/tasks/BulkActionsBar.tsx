import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { CampoMultiplo, opzioniPriorita, opzioniStato } from "@/components/attivita/CampoRapido";
import { useRitornoFuoco } from "@/components/attivita/useRitornoFuoco";
import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { supabase } from "@/integrations/supabase/client";
import type { Field } from "@/lib/attivita/editSubtask";
import type { ScheduleRow } from "@/lib/attivita/piano";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { queryKeys } from "@/lib/queryKeys";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";
import { BulkSchedule } from "./BulkSchedule";

interface BulkActionsBarProps<Riga extends ScheduleRow> {
  canAssign: boolean;
  companyId?: string | null;
  /** Le righe scelte, come le vede la pagina. */
  scelte: Riga[];
  statusOptions: TaskStatusDefinition[];
  /** Lo stesso cambio su tutte: dice se è andata (useCambioRapido). */
  cambia: (scelte: Riga[], field: Field, value: string, nome?: string) => Promise<boolean>;
  busy?: boolean;
  onClear: () => void;
}

const NESSUNO = "none";

/** Le azioni su più righe del team, con gli stessi comandi e lo stesso «Annulla» dell'agenda personale. */
export function BulkActionsBar<Riga extends ScheduleRow>({ canAssign, companyId, scelte, statusOptions, cambia, busy = false, onClear }: BulkActionsBarProps<Riga>) {
  const tr = useT();
  const queryClient = useQueryClient();
  const { data: staff = [] } = useCompanyStaffUsers(canAssign ? companyId : null);
  const [elimina, setElimina] = useState(false);
  const conferma = useConfermaQuantita(scelte.length, elimina);
  const dopoElimina = useRitornoFuoco(elimina);
  if (!companyId || !scelte.length) return null;

  const quante = scelte.length, diArea = scelte.some(task => task.ufficio_id);
  const persone = [{ value: NESSUNO, label: tr("Nessuno (togli assegnatario)") }, ...staff.filter(canReceiveTask)
    .map(p => ({ value: p.id, label: [p.first_name, p.last_name].filter(Boolean).join(" ") || tr("Utente") }))];
  const applica = async (field: Field, value: string) => {
    const nome = value === NESSUNO ? tr("nessuno") : persone.find(p => p.value === value)?.label;
    if (await cambia(scelte, field, value === NESSUNO ? "" : value, nome)) onClear();
  };
  const eliminaTutte = async () => {
    const { error } = await supabase.from("tasks").delete().eq("company_id", companyId).in("id", scelte.map(task => task.id));
    if (error) { toast.error(tr("Errore"), { description: error.message }); return; }
    toast.success(tr("{n} attività eliminate", { n: quante }));
    void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    onClear();
  };

  return <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 p-2">
    <span role="status" className="me-auto px-1 text-xs font-medium">{tr(quante === 1 ? "{n} selezionata" : "{n} selezionate", { n: quante })}</span>
    <Button variant="outline" size="sm" className="h-8 gap-1 px-3 text-xs" disabled={busy}
      onClick={() => void applica("status", statusOptions.find(s => s.stage === "done")?.value ?? "completata")}>
      <CheckCircle aria-hidden className="size-3.5" />{tr("Fatte")}
    </Button>
    <CampoMultiplo field="status" quante={quante} attivo={!busy} opzioni={opzioniStato(statusOptions, tr)} salva={value => void applica("status", value)} />
    <CampoMultiplo field="due_date" quante={quante} attivo={!busy} salva={value => void applica("due_date", value)} />
    <CampoMultiplo field="priority" quante={quante} attivo={!busy} opzioni={opzioniPriorita(tr)} salva={value => void applica("priority", value)} />
    {canAssign && <CampoMultiplo field="assigned_to" quante={quante} attivo={!busy && !diArea} opzioni={persone}
      hint={diArea ? tr("Un’attività d’area la prende in carico chi ne fa parte.") : undefined} salva={value => void applica("assigned_to", value)} />}
    {canAssign && <BulkSchedule company={companyId} rows={scelte} clear={onClear} />}
    <Button variant="outline" size="sm" className="h-8 gap-1 px-3 text-xs text-destructive hover:text-destructive" disabled={busy} onClick={() => setElimina(true)}>
      <Trash2 aria-hidden className="size-3.5" />{tr("Elimina")}
    </Button>
    <button type="button" className="grid size-7 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={tr("Annulla selezione")} title={tr("Annulla selezione")} onClick={onClear}><X aria-hidden className="size-4" /></button>

    <AlertDialog open={elimina} onOpenChange={setElimina}>
      <AlertDialogContent {...dopoElimina}>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("Eliminare {n} attività?", { n: quante })}</AlertDialogTitle>
          <AlertDialogDescription>{tr("Questa azione non può essere annullata.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ConfermaQuantita stato={conferma} cosa="attività" />
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
          <AlertDialogAction disabled={!conferma.valida} className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={e => { if (!conferma.valida) { e.preventDefault(); return; } void eliminaTutte(); }}>{tr("Elimina")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
