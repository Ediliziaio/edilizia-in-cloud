import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { TaskPersonPicker } from "@/components/tasks/TaskPersonPicker";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { supabase } from "@/integrations/supabase/client";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { deadlineFor } from "@/lib/attivita/taskPlus";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { campoLibero, tendina } from "./taskViewStyles";
import { cn } from "@/lib/utils";

const giornoValido = (n: number) => Number.isInteger(n) && n >= 0 && n <= 365;

/** Dalle voci del modello nascono incarichi veri, uno per voce, con persona e scadenza già messe. */
export function TaskPackage({ company, id, steps }: { company: string; id: string; steps: string[] }) {
  const t = useT(), qc = useQueryClient();
  const { user } = useAuth();
  const { data: staff = [] } = useCompanyStaffUsers(company);
  const [business, avoid] = useState(false);
  const [repeat, count] = useState(1);
  const [person, setPerson] = useState("");
  const [date, setDate] = useState("");
  const recipients = staff.filter(canReceiveTask).map(u => ({
    value: u.id,
    label: [u.first_name, u.last_name].filter(Boolean).join(" ") || t("Utente"),
  }));
  const [overrides, customize] = useState<Record<number, { owner?: string; days?: number }>>({});
  const plan = Array.from({ length: repeat }, () => steps).flat().map((subject, i) => ({
    subject,
    owner: overrides[i]?.owner || person,
    days: overrides[i]?.days ?? (i % steps.length + Math.floor(i / steps.length) * 7),
  }));
  const validPerson = recipients.some(o => o.value === person);
  const validPlan = plan.length > 0 && plan.every(r => recipients.some(p => p.value === r.owner) && giornoValido(r.days));
  const request = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const create = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: async () => {
      if (!user || !date || !validPerson || !validPlan) throw Error();
      const key = JSON.stringify([company, user.id, id, person, date, business, plan]);
      if (request.current.key !== key) request.current = { key, ids: plan.map(() => crypto.randomUUID()) };
      const rows = plan.map(({ subject, owner, days }, i) => ({
        company_id: company,
        task_id: id,
        id: request.current.ids[i],
        recipient: owner,
        kind: "delegate",
        subject,
        deadline: deadlineFor(date, days, business),
      }));
      const { error } = await supabase.from("task_actions" as never).insert(rows as never);
      if (error) {
        if (error.code !== "23505") throw error;
        // Già arrivati con un tentativo precedente: si controlla che ci siano tutti.
        const { data, error: err } = await supabase.from("task_actions" as never).select("id")
          .eq("company_id", company).eq("task_id", id).eq("actor", user.id).in("id", request.current.ids);
        if (err || data?.length !== rows.length) throw error;
      }
    },
    onSuccess: async () => {
      toast.success(t("Incarichi creati"));
      await Promise.all([
        invalidateOfficeWorkspace(qc),
        qc.invalidateQueries({ queryKey: ["task-actions", company, id] }),
        qc.invalidateQueries({ queryKey: ["task-mail"] }),
        qc.invalidateQueries({ queryKey: ["task-children", "tree", company] }),
      ]);
    },
    onError: () => toast.error(t("Creazione non riuscita")),
  });
  const fermo = create.isPending || create.isSuccess;
  return <details className="group/incarichi">
    <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 font-medium text-primary [&::-webkit-details-marker]:hidden">
      {t("Crea incarichi dal modello")}
      <ChevronRight size={15} aria-hidden className="shrink-0 transition-transform group-open/incarichi:rotate-90 rtl:rotate-180" />
    </summary>
    <fieldset disabled={fermo} className="space-y-3 pt-2">
      <div className="grid gap-3 sm:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-1">
          <span className="text-xs text-muted-foreground" aria-hidden>{t("Destinatario")}</span>
          <TaskPersonPicker label={t("Destinatario")} value={person} onValueChange={setPerson} options={recipients} disabled={fermo} />
        </div>
        <label className="min-w-0 space-y-1"><span className="text-xs text-muted-foreground">{t("Prima scadenza")}</span>
          <input className={campoLibero} type="date" value={date} onChange={e => setDate(e.target.value)} />
        </label>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-muted-foreground">{t("Ripeti ogni settimana")}
        <select className={cn(campoLibero, tendina, "!w-auto")} value={repeat} onChange={e => count(+e.target.value)}>
          {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n === 1 ? t("Una volta") : t("{n} volte", { n })}</option>)}
        </select>
      </label>
      <label className="flex items-start gap-2 text-muted-foreground">
        <input type="checkbox" className="mt-0.5" checked={business} onChange={e => avoid(e.target.checked)} />
        {t("Se cade di sabato, domenica o festivo, sposta al primo giorno lavorativo")}
      </label>
      {date && <ul className="divide-y border-y">
        {plan.map(({ subject, days }, i) => <li key={i} className="space-y-1.5 py-2">
          <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{subject}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{giornoValido(days) && dataBreve(deadlineFor(date, days, business))}</span></p>
          <div className="flex items-center gap-2">
            <select className={cn(campoLibero, tendina, "min-w-0 flex-1")} aria-label={t("Destinatario") + " · " + subject} value={overrides[i]?.owner ?? ""}
              onChange={e => customize({ ...overrides, [i]: { ...overrides[i], owner: e.target.value } })}>
              <option value="">{recipients.find(p => p.value === person)?.label ?? t("Destinatario")}</option>
              {recipients.filter(p => p.value !== person).map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">+
              <input type="number" min={0} max={365} className={campoLibero + " !w-16"} aria-label={t("Giorni") + " · " + subject} value={days}
                onChange={e => customize({ ...overrides, [i]: { ...overrides[i], days: Number(e.target.value) } })} />
              {t("giorni")}
            </label>
          </div>
        </li>)}
      </ul>}
      <Button type="button" size="sm" disabled={!date || !validPerson || !validPlan} onClick={() => create.mutate()}>
        {create.isSuccess ? t("Incarichi creati") : t("Conferma")} · {plan.length}
      </Button>
    </fieldset>
  </details>;
}
