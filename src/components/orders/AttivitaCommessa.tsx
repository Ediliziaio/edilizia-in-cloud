import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ListTodo } from "lucide-react";
import { TaskById } from "@/components/attivita/TaskById";
import { useCambioRapido } from "@/components/attivita/useCambioRapido";
import { TesseraVoce } from "@/components/orders/AvvisoCommessa";
import { chiaveFasiUfficio } from "@/components/orders/FasiUfficio";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { supabase } from "@/integrations/supabase/client";
import { campoWorkDay } from "@/lib/campo/workDay";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { getTaskStatusLabel, isTaskBlockedStatus, isTaskDoneStatus } from "@/lib/taskStatuses";
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";

const IN_VISTA = 3;

/**
 * Le attività aperte della commessa dentro «Da fare»: tutte, non solo quelle d'ufficio, così una appena creata
 * da «Nuova attività» compare subito. Prima quelle che scadono, in fondo quelle che aspettano il loro turno.
 */
export function AttivitaCommessa({ orderId, editable }: { orderId: string; editable: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const { statuses } = useTaskStatuses(companyId);
  const [tutte, setTutte] = useState(false);
  const [aperta, setAperta] = useState<string | null>(null);
  const oggi = campoWorkDay();
  const q = useQuery({
    // Sotto la chiave delle fasi d'ufficio: chi crea o cambia un'attività la rinfresca già.
    queryKey: [...chiaveFasiUfficio(orderId), "da-fare", companyId],
    enabled: !!orderId && !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, status, priority, due_date, completed_at, updated_at, assigned_to, ufficio_id, sort_order, assegnata:profiles!tasks_assigned_to_fkey(first_name, last_name), ufficio:company_uffici!tasks_ufficio_id_fkey(nome)")
        .eq("company_id", companyId!)
        .eq("order_id", orderId)
        .neq("status", "completata")
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("sort_order", { ascending: true, nullsFirst: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
  const aggiorna = () => Promise.all([
    invalidateOfficeWorkspace(qc, orderId),
    qc.invalidateQueries({ queryKey: ["task-mail", companyId] }),
    qc.invalidateQueries({ queryKey: ["task-children"] }),
  ]);
  const { applicaStato, inCorso } = useCambioRapido({
    companyId, userId: user?.id, statuses, aggiorna,
    // Come in Cantiere → Ufficio: chi modifica la commessa chiude anche le attività degli altri, il database ha l'ultima parola.
    admin: true,
    puo: (riga) => editable && !!riga.updated_at && !isTaskBlockedStatus(riga.status, statuses),
  });

  if (q.isError) return (
    <div role="alert" className="flex items-center gap-2 px-4 py-2 text-sm">
      <p className="min-w-0 flex-1">{t("Attività non caricate.")}</p>
      <Button variant="outline" size="sm" onClick={() => void q.refetch()}>{t("Riprova")}</Button>
    </div>
  );
  const ferma = (stato: string) => isTaskBlockedStatus(stato, statuses);
  const aperte = (q.data ?? []).filter((a) => !isTaskDoneStatus(a.status, statuses))
    .sort((a, b) => Number(ferma(a.status)) - Number(ferma(b.status)));
  if (!aperte.length) return null;
  const fatto = statuses.find((s) => s.value === "completata")?.value ?? statuses.find((s) => s.stage === "done")?.value;

  return (
    <section aria-label={t("Attività")} className="divide-y">
      {(tutte ? aperte : aperte.slice(0, IN_VISTA)).map((a) => {
        const giorno = a.due_date?.slice(0, 10);
        const attende = ferma(a.status);
        const ritardo = !attende && !!giorno && giorno < oggi;
        const persona = [a.assegnata?.first_name, a.assegnata?.last_name].filter(Boolean).join(" ");
        const chi = [a.ufficio?.nome, persona || t(a.ufficio_id ? "Da prendere in carico" : "Da assegnare")].filter(Boolean).join(" · ");
        return (
          <div key={a.id} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2">
            <TesseraVoce urgente={ritardo} className={giorno ? "content-center text-[color:var(--blu)]" : undefined}>
              {giorno
                ? <><span className="text-sm font-bold leading-4">{format(parseISO(giorno), "d")}</span><span className="text-[10px] font-medium leading-3">{format(parseISO(giorno), "MMM", { locale: dateFnsCampo() })}</span></>
                : <ListTodo className="h-4 w-4" />}
            </TesseraVoce>
            <div className="min-w-0 flex-1">
              <button type="button" className="tap-compact block max-w-full break-words text-left text-sm font-semibold leading-5 hover:underline"
                onClick={() => setAperta(a.id)}>{a.title}</button>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>{t("Attività")}</span>
                <span>{chi}</span>
                {attende && <span>{t(getTaskStatusLabel(a.status, statuses))}</span>}
                {(a.priority === "alta" || a.priority === "urgente") && <span className="font-semibold text-foreground">{t(PRIORITY_CONFIG[a.priority]?.label ?? a.priority)}</span>}
                {ritardo && <span className="font-semibold text-red-700 dark:text-red-300">{t("In ritardo")}</span>}
              </p>
            </div>
            <Checkbox checked={false} title={t("Fatto")} aria-label={`${t("Completa")} ${a.title}`}
              disabled={!editable || attende || inCorso || !fatto}
              onCheckedChange={(valore) => { if (valore === true && fatto) void applicaStato(a, fatto); }} />
          </div>
        );
      })}
      {aperte.length > IN_VISTA && (
        <Button variant="ghost" size="sm" className="w-full rounded-none text-xs font-semibold text-[color:var(--blu)]" aria-expanded={tutte} onClick={() => setTutte((v) => !v)}>
          {tutte ? t("Mostra meno") : t("Mostra tutte ({n})", { n: aperte.length })}
        </Button>
      )}
      {aperta && companyId && <TaskById id={aperta} company={companyId} close={() => setAperta(null)} onSaved={() => void aggiorna()} />}
    </section>
  );
}
