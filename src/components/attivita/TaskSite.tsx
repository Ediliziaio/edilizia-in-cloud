import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { useAuth } from "@/contexts/AuthContext";
const models = {
  Sopralluogo: [
    "Confermare accesso al cantiere",
    "Rilevare quote e ingombri",
    "Fotografare lo stato iniziale",
    "Condividere il rilievo",
  ],
  Posa: [
    "Controllare la consegna",
    "Verificare il supporto",
    "Eseguire la posa",
    "Documentare il risultato",
  ],
  Consegna: [
    "Registrare le difformità",
    "Raccogliere i documenti",
    "Effettuare il controllo finale",
    "Compilare il verbale",
  ],
};
const frequencies = {
  none: "Nessuna ripetizione",
  daily: "Ogni giorno",
  weekly: "Ogni settimana",
  biweekly: "Ogni due settimane",
  monthly: "Ogni mese",
};
export default function TaskSite({
  id,
  company,
  admin,
  photo,
  toggle,
  review,
}: {
  id: string;
  company: string;
  admin: boolean;
  photo: boolean;
  toggle: () => void;
  review: (v: string) => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [model, choose] = useState<keyof typeof models>("Sopralluogo");
  const [cost, setCost] = useState("");
  const [notes, setNotes] = useState("");
  const key = ["task-site", company, user?.id, id];
  const query = useQuery({
    queryKey: key,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const [task, items, files] = await Promise.all([
        supabase
          .from("tasks")
          .select(
            "id,title,status,due_date,estimated_hours,actual_hours,order_id,updated_at,recurrence_rule,recurrence_end_date,is_recurring",
          )
          .eq("company_id", company)
          .eq("id", id)
          .single(),
        supabase
          .from("task_checklist_items")
          .select("id,title,is_completed,position")
          .eq("task_id", id)
          .order("position"),
        supabase
          .from("task_attachments")
          .select("file_name,mime_type")
          .eq("task_id", id)
          .eq("company_id", company),
      ]);
      if (!task.data || items.error || files.error) throw Error();
      return { task: task.data, items: items.data, files: files.data };
    },
  });
  const data = query.data;
  const missing = models[model].filter(
    (s) => !data?.items.some((i) => i.title === s),
  );
  const change = useMutation({
    mutationFn: async (params: { rule: string; end: string } | null) => {
      if (!admin || !data) throw Error();
      if (params) {
        const active = params.rule !== "none";
        if (
          active &&
          (!data.task.due_date ||
            !params.end ||
            params.end < data.task.due_date.slice(0, 10))
        )
          throw Error();
        let q = supabase
          .from("tasks")
          .update({
            is_recurring: active,
            recurrence_rule: active ? params.rule : null,
            recurrence_end_date: active ? params.end : null,
          })
          .eq("company_id", company)
          .eq("id", id);
        if (data.task.updated_at) q = q.eq("updated_at", data.task.updated_at);
        const res = await q.select("id").single();
        if (res.error) throw res.error;
      } else {
        const first = Math.max(-1, ...data.items.map((i) => i.position)) + 1;
        const { error } = await supabase
          .from("task_checklist_items")
          .insert(
            missing.map((title, i) => ({
              task_id: id,
              title,
              position: first + i,
            })),
          );
        if (error) throw error;
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["task-checklist", id] });
      void qc.invalidateQueries({ queryKey: ["task-mail"] });
      void invalidateOfficeWorkspace(qc);
    },
    onSuccess: () => toast.success("Modifiche salvate"),
    onError: () =>
      toast.error("Verifica scadenza, permessi e versione della scheda."),
  });
  if (!data || query.isError)
    return (
      <button type="button" onClick={() => query.refetch()}>
        {query.isError ? "Riprova" : "Caricamento…"}
      </button>
    );
  const { task, items, files } = data;
  const euro = (n: number | null) =>
    n == null
      ? "—"
      : new Intl.NumberFormat("it-IT", {
          style: "currency",
          currency: "EUR",
        }).format(Number(cost) * n);
  function report() {
    const text = [
      "VERBALE DI INTERVENTO · BOZZA",
      new Date().toLocaleString("it-IT"),
      task.title,
      "Attività " + id,
      task.order_id ? "Commessa " + task.order_id : "",
      task.status,
      "Ore previste / effettive  " +
        (task.estimated_hours ?? "—") +
        " / " +
        (task.actual_hours ?? "—"),
      "",
      ...items.map((i) => (i.is_completed ? "[x] " : "[ ] ") + i.title),
      "",
      "Allegati",
      ...files.map((f) => f.file_name),
      "",
      notes,
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "Verbale-" + id + ".txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="space-y-3">
      {admin && (
        <>
          <fieldset
            disabled={change.isPending}
            className="space-y-2 rounded-xl border bg-background p-3"
          >
            <b>Modello di checklist</b>
            <select
              aria-label="Modello"
              className="block w-full rounded-md border bg-background p-2"
              value={model}
              onChange={(e) => choose(e.target.value as keyof typeof models)}
            >
              {Object.keys(models).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <ul className="list-inside list-disc">
              {missing.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <Button
              type="button"
              disabled={!missing.length}
              onClick={() => change.mutate(null)}
            >
              Aggiungi {missing.length} voci
            </Button>
          </fieldset>
          <div className="space-y-2 rounded-xl border bg-background p-3">
            <b>Controlli prima della chiusura</b>
            <p className="text-xs">
              Richiedi conferma a una persona. La verifica di pagamenti,
              consegne e documenti è manuale.
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                "Consegna materiali",
                "Pagamento ricevuto",
                "Documenti completi",
              ].map((x) => (
                <Button
                  type="button"
                  key={x}
                  size="sm"
                  variant="outline"
                  onClick={() => review(x)}
                >
                  {x}
                </Button>
              ))}
            </div>
            <Button type="button" variant="outline" onClick={toggle}>
              {photo ? "Revoca richiesta foto" : "Richiedi foto per chiudere"}
            </Button>
          </div>
          <form
            key={task.updated_at}
            className="space-y-2 rounded-xl border bg-background p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              change.mutate({
                rule: String(f.get("rule")),
                end: String(f.get("end")),
              });
            }}
          >
            <b>Ripetizione dopo la chiusura</b>
            <select
              name="rule"
              aria-label="Frequenza"
              className="block w-full rounded-md border bg-background p-2"
              defaultValue={task.recurrence_rule ?? "none"}
            >
              {Object.entries(frequencies).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label>
              Ripeti fino al
              <input
                type="date"
                name="end"
                min={task.due_date?.slice(0, 10)}
                defaultValue={task.recurrence_end_date ?? ""}
                className="block w-full rounded-md border bg-background p-2"
              />
            </label>
            <p className="text-xs">
              Per attivare la ripetizione servono scadenza e data finale. Salva
              prima eventuali modifiche alla scheda.
            </p>
            <Button type="submit" disabled={change.isPending}>
              Salva ripetizione
            </Button>
          </form>
          <label className="block">
            Costo orario per simulazione (€)
            <input
              type="number"
              min="0"
              step="0.01"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              className="block w-full rounded-md border bg-background p-2"
            />
          </label>
          {cost && Number(cost) >= 0 && (
            <p>
              Previsto {euro(task.estimated_hours)} · Effettivo{" "}
              {euro(task.actual_hours)}
            </p>
          )}
        </>
      )}
      <label className="block">
        Note per il verbale locale
        <textarea
          className="block w-full rounded-lg border bg-background p-2"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <Button type="button" variant="outline" onClick={report}>
        Scarica bozza del verbale
      </Button>
    </div>
  );
}
