import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { toast } from "sonner";
import { addDays, format, parseISO } from "date-fns";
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
  const [person, setPerson] = useState(""),
    [date, setDate] = useState("");
  const request = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const create = useMutation({
    mutationFn: async () => {
      if (!user || !date || !person || !steps.length) throw Error();
      const key = JSON.stringify([company, user.id, id, person, date, steps]);
      if (request.current.key !== key)
        request.current = { key, ids: steps.map(() => crypto.randomUUID()) };
      const rows = steps.map((subject, i) => ({
        company_id: company,
        task_id: id,
        id: request.current.ids[i],
        recipient: person,
        kind: "delegate",
        subject,
        deadline: format(addDays(parseISO(date), i), "yyyy-MM-dd"),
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
        qc.invalidateQueries({ queryKey: ["task-children","tree",company] }),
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
        <select
          aria-label={t("Destinatario")}
          className="w-full rounded-md border bg-background p-2"
          value={person}
          onChange={(e) => setPerson(e.target.value)}
        >
          <option value="">{t("Scegli una persona")}</option>
          {staff
            .filter(
              (u) =>
                !u.roles ||
                u.roles.some((r) =>
                  [
                    "company_admin",
                    "company_staff",
                    "employee",
                    "worker",
                    "salesperson",
                    "call_center",
                  ].includes(r),
                ),
            )
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.first_name} {u.last_name}
              </option>
            ))}
        </select>
        <label>
          {t("Prima scadenza")}
          <input
            className="block w-full rounded-md border bg-background p-2"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        {date &&
          steps.map((s, i) => (
            <p key={i}>
              {format(addDays(parseISO(date), i), "dd/MM/yyyy")} · {s}
            </p>
          ))}
        <Button
          type="button"
          disabled={!date || !person}
          onClick={() => create.mutate()}
        >
          {create.isSuccess ? t("Incarichi creati") : t("Conferma")} ·{" "}
          {steps.length}
        </Button>
      </fieldset>
    </details>
  );
}
