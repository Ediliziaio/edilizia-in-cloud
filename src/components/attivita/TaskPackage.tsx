import { canReceiveTask } from "@/lib/attivita/recipients";
import { TaskPersonPicker } from "@/components/tasks/TaskPersonPicker";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { toast } from "sonner";
import {deadlineFor} from "@/lib/attivita/taskPlus";
import { format, parseISO } from "date-fns";
export function TaskPackage({
  company,
  id,
  steps,
}: {
  company: string;
  id: string;
  steps: string[];
}) {
  const t = useT(),
    qc = useQueryClient();
  const { user } = useAuth();
  const { data: staff = [] } = useCompanyStaffUsers(company);
  const [business,avoid]=useState(false);
  const [repeat,count]=useState(1);
  const [person, setPerson] = useState(""),
    [date, setDate] = useState("");
  const recipients = staff.filter(canReceiveTask).map((u) => ({
    value: u.id,
    label: [u.first_name, u.last_name].filter(Boolean).join(" ") || t("Utente"),
  }));
  const [overrides, customize] = useState<
    Record<number, { owner?: string; days?: number }>
  >({});
  const plan = Array.from({length:repeat},()=>steps).flat().map((subject, i) => ({
    subject,
    owner: overrides[i]?.owner || person,
    days: overrides[i]?.days ?? (i%steps.length + Math.floor(i/steps.length)*7),
  }));
  const validPlan =
    plan.length > 0 &&
    plan.every(
      (r) =>
        recipients.some((p) => p.value === r.owner) &&
        Number.isInteger(r.days) &&
        r.days >= 0 &&
        r.days <= 365,
    );
  const validPerson = recipients.some((o) => o.value === person);
  const request = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const create = useMutation({
    mutationFn: async () => {
      if (!user || !date || !validPerson || !validPlan) throw Error();
      const key = JSON.stringify([company, user.id, id, person, date,business, plan]);
      if (request.current.key !== key)
        request.current = { key, ids: plan.map(() => crypto.randomUUID()) };
      const rows = plan.map(({ subject, owner, days }, i) => ({
        company_id: company,
        task_id: id,
        id: request.current.ids[i],
        recipient: owner,
        kind: "delegate",
        subject,
        deadline: deadlineFor(date,days,business),
      }));
      const { error } = await supabase
        .from("task_actions" as never)
        .insert(rows as never);
      if (error) {
        if (error.code !== "23505") throw error;
        const { data, error: err } = await supabase
          .from("task_actions" as never)
          .select("id")
          .eq("company_id", company)
          .eq("task_id", id)
          .eq("actor", user.id)
          .in("id", request.current.ids);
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
  return (
    <details className="mt-3">
      <summary className="cursor-pointer py-2">
        {t("Crea incarichi dal modello")}
      </summary>
      <fieldset
        disabled={create.isPending || create.isSuccess}
        className="space-y-2"
      >
        <TaskPersonPicker
          label={t("Destinatario")}
          value={person}
          onValueChange={setPerson}
          options={recipients}
          disabled={create.isPending || create.isSuccess}
        />
        <label>
          {t("Prima scadenza")}
          <input
            className="block w-full rounded-md border bg-background p-2"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
<div className="flex flex-wrap gap-3 text-xs"><label>Ripeti ogni settimana <select value={repeat} onChange={e=>count(+e.target.value)}>{[1,2,3,4].map(n=><option key={n} value={n}>{n} ×</option>)}</select></label>
<label><input type="checkbox" checked={business} onChange={e=>avoid(e.target.checked)}/> Sposta sabato, domenica e festività italiane al primo giorno lavorativo</label></div>
        {date &&
          plan.map(({ subject, days }, i) => (
            <div key={i} className="space-y-1 rounded-lg border p-2">
              <p className="font-medium">{subject}</p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="min-w-0 max-w-full flex-1 rounded-md border bg-background p-2"
                  aria-label={t("Destinatario") + " · " + subject}
                  value={overrides[i]?.owner ?? ""}
                  onChange={(e) =>
                    customize({
                      ...overrides,
                      [i]: { ...overrides[i], owner: e.target.value },
                    })
                  }
                >
                  <option value="">
                    {recipients.find((p) => p.value === person)?.label ??
                      t("Destinatario")}
                  </option>
                  {recipients
                    .filter((p) => p.value !== person)
                    .map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                </select>
                <label>
                  +{" "}
                  <input
                    type="number"
                    min={0}
                    max={365}
                    className="w-16 rounded border bg-background p-1"
                    aria-label={"Giorni · " + subject}
                    value={days}
                    onChange={(e) =>
                      customize({
                        ...overrides,
                        [i]: { ...overrides[i], days: Number(e.target.value) },
                      })
                    }
                  />{" "}
                  gg
                </label>
                <span className="text-xs">
                  {Number.isInteger(days) &&
                    days >= 0 &&
                    days <= 365 &&
                    format(parseISO(deadlineFor(date,days,business)), "dd/MM/yyyy")}
                </span>
              </div>
            </div>
          ))}
        <Button
          type="button"
          disabled={!date || !validPerson || !validPlan}
          onClick={() => create.mutate()}
        >
          {create.isSuccess ? t("Incarichi creati") : t("Conferma")} ·{" "}
          {plan.length}
        </Button>
      </fieldset>
    </details>
  );
}
