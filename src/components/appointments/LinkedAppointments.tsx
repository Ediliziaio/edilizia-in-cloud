import { campiAppuntamentoCommessa } from "@/lib/campiAppuntamentoCommessa";
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Plus, CalendarClock, Clock, ListTodo } from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { TesseraVoce } from "@/components/orders/AvvisoCommessa";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AppointmentDialog, type AppointmentData } from "./AppointmentDialog";
import { APPOINTMENT_LABELS, comparePlanningAppointments, isArchivedAppointment, isLegacyPlanningMarker, planningDay, planningTime } from "@/lib/orders/planning";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useFinestraPigra } from "@/hooks/useFinestraPigra";

interface LinkedAppointmentsProps {
  orderId: string;
  editable?: boolean;
  defaultAddress?: string | null;
  /** Le altre cose da fare della commessa: stanno sopra gli appuntamenti, nello stesso riquadro. */
  prima?: ReactNode;
  /** In fondo al riquadro, dopo gli appuntamenti. */
  dopo?: ReactNode;
  /** Apre «Nuova attività»: senza, il pulsante non c'è. */
  onNuovaAttivita?: () => void;
}
/** Il riquadro «Da fare» della Panoramica: gli avvisi della commessa e gli appuntamenti sono la stessa domanda,
 * «chi deve fare cosa», e stanno in un elenco solo (23/12/2026: erano sei riquadri separati). */
export function LinkedAppointments({ orderId, editable = true, defaultAddress, prima, dopo, onNuovaAttivita }: LinkedAppointmentsProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const readonly = !editable || !companyId;
  const [dialogOpen, setDialogOpen] = useState(false);
  const finestra = useFinestraPigra(dialogOpen);
  const [editing, setEditing] = useState<AppointmentData | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { data: appointments = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["order-appointments", orderId, companyId],
    staleTime: 60_000, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from("appointments").select(campiAppuntamentoCommessa)
        .eq("company_id", companyId!).eq("order_id", orderId)
        .order("appointment_date", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && !!orderId,
  });
  const refresh = () => {
    for (const key of [["order-appointments", orderId], ["appointments"], ["calendar-orders"],
      ["orders", "detail", orderId], ["order", orderId], ["order-next-task", orderId]])
      void qc.invalidateQueries({queryKey: key});
  };
  const toggle = useMutation({
    mutationFn: async ({ id, completed }: { id: string; completed: boolean }) => {
      if (readonly) throw new Error("Appuntamento in sola lettura");
      const {data, error} = await supabase.from("appointments").update({is_completed: completed})
        .eq("id", id).eq("order_id", orderId).eq("company_id", companyId!)
        .select("id, is_completed").maybeSingle();
      if (error) throw error;
      if (!data || data.is_completed !== completed) throw new Error("Appuntamento non aggiornato");
    },
    onSuccess: refresh,
    onError: () => toast.error(t("Appuntamento non aggiornato. Riprova.")),
  });
  const active = appointments.filter(a => !isArchivedAppointment(a)).sort(comparePlanningAppointments);
  const history = appointments.filter(isArchivedAppointment).sort((a, b) => comparePlanningAppointments(b, a));
  const today = format(new Date(), "yyyy-MM-dd");
  const edit = (apt: typeof appointments[number]) => {
    if (readonly) return;
    // Keep the full address, reminders and calendar references when editing.
    setEditing({...apt} as AppointmentData);
    setDialogOpen(true);
  };
  const row = (apt: typeof appointments[number]) => {
    const day = planningDay(apt.appointment_date);
    const time = planningTime(apt.appointment_time);
    const cancelled = apt.status === "annullato";
    const legacy = isLegacyPlanningMarker(apt);
    const overdue = !!day && day < today && !isArchivedAppointment(apt);
    return <div key={apt.id} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2">
      <TesseraVoce urgente={overdue} className={day ? "content-center text-[color:var(--blu)]" : undefined}>
        {day ? <><span className="text-sm font-bold leading-4">{format(parseISO(day), "d")}</span><span className="text-[10px] font-medium leading-3">{format(parseISO(day), "MMM", {locale: dateFnsCampo()})}</span></>
          : <CalendarClock className="h-4 w-4" />}
      </TesseraVoce>
      <div className="min-w-0 flex-1">
        <button type="button" className={"tap-compact block max-w-full break-words text-left text-sm font-semibold leading-5 enabled:hover:underline " + (apt.is_completed || cancelled ? "text-muted-foreground" : "")}
          disabled={readonly} onPointerEnter={readonly ? undefined : finestra.prepara} onFocus={finestra.prepara} onClick={() => edit(apt)}>{apt.title}</button>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{APPOINTMENT_LABELS[apt.appointment_type] ?? apt.appointment_type}</span>
          <span>{day ? format(parseISO(day), "d MMM yyyy", {locale: dateFnsCampo()}) : t("Data da verificare")}</span>
          {time && <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{time}{planningTime(apt.appointment_end_time) ? "–" + planningTime(apt.appointment_end_time) : ""}</span>}
          {cancelled ? <span>{t("Annullato")}</span> : legacy ? <span>{t("Tappa automatica precedente")}</span> : apt.is_completed ? <span>{t("Completato")}</span> : overdue ? <span className="font-semibold text-red-700 dark:text-red-300">{t("Da verificare")}</span> : null}
        </div>
      </div>
      <Checkbox checked={!!apt.is_completed} title={t("Fatto")}
        disabled={readonly || cancelled || legacy || toggle.isPending}
        aria-label={"Completa appuntamento " + apt.title}
        onCheckedChange={value => {if (typeof value === "boolean") toggle.mutate({id: apt.id, completed: value});}} />
    </div>;
  };
  return <>
    <section aria-label={t("Da fare")} className="riquadro-commessa da-fare rounded-xl border bg-card">
      <div className="riquadro-commessa-testa flex items-center justify-between gap-2 px-4 pb-1 pt-2.5">
        <h2 className="riquadro-commessa-titolo flex items-center"><ListTodo className="h-4 w-4 text-orange-500" aria-hidden="true" />{t("Da fare")}</h2>
        <div className="flex shrink-0 items-center gap-1.5">
          {onNuovaAttivita && <Button aria-label={t("Nuova attività")} variant="outline" size="sm" className="max-md:min-h-11 max-sm:px-2" onClick={onNuovaAttivita}><Plus aria-hidden="true" /><span className="max-xl:hidden">{t("Nuova attività")}</span><span className="xl:hidden">{t("Attività")}</span></Button>}
          {!readonly && <Button aria-label={t("Nuovo appuntamento")} variant="outline" size="sm" className="max-md:min-h-11 max-sm:px-2" onPointerEnter={finestra.prepara} onFocus={finestra.prepara} onClick={() => {setEditing(null); setDialogOpen(true);}}><Plus aria-hidden="true" /><span className="max-xl:hidden">{t("Nuovo appuntamento")}</span><span className="xl:hidden">{t("Appuntamento")}</span></Button>}
        </div>
      </div>
      <div className="divide-y">
        {prima}
        {isLoading ? <p role="status" className="px-4 py-3 text-sm text-muted-foreground">{t("Caricamento appuntamenti…")}</p>
          : isError ? <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm"><p className="min-w-0 flex-1">{t("Non riesco a caricare gli appuntamenti. Non significa che siano assenti.")}</p><Button variant="outline" size="sm" onClick={() => refetch()}>{t("Riprova appuntamenti")}</Button></div>
          : <>
            {active.length === 0 ? <p className="da-fare-vuoto px-4 py-3 text-sm text-muted-foreground">{t("Nessun appuntamento aperto.")}</p> : (showAll ? active : active.slice(0, 3)).map(row)}
            {active.length > 3 && <Button variant="ghost" size="sm" className="w-full rounded-none text-xs font-semibold text-[color:var(--blu)]" aria-expanded={showAll} onClick={() => setShowAll(value => !value)}>{showAll ? t("Mostra meno") : t("Mostra altri ({n})", { n: active.length - 3 })}</Button>}
          </>}
        {dopo}
        {!isLoading && !isError && history.length > 0 && <details><summary className="cursor-pointer px-4 py-2 text-xs text-muted-foreground">{t("Storico appuntamenti ({n})", { n: history.length })}</summary><div className="divide-y border-t">{history.map(row)}</div></details>}
      </div>
    </section>
    {finestra.montata && <AppointmentDialog open={dialogOpen} onOpenChange={setDialogOpen} appointment={editing}
      onSaved={refresh} onDeleted={refresh} defaultOrderId={orderId} defaultAddress={defaultAddress}
      defaultAppointmentType="sopralluogo_preventivo" showOrderSelect={false} hideMarketingFields requireTime />}
  </>;
}
