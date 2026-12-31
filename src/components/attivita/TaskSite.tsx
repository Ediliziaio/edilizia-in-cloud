import { MaterialiInAttesa } from "./MaterialiInAttesa";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ListPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { supabase } from "@/integrations/supabase/client";
import { procedures } from "@/lib/attivita/procedure";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { getTaskStatusLabel } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { TaskCheck } from "./TaskCheck";
import { TaskPackage } from "./TaskPackage";
import { blocco, campoLibero, tendina, titoloBlocco } from "./taskViewStyles";

const models = {
  "Non conformità": [
    "Indicare il punto sulla planimetria e fotografare la difformità",
    "Assegnare la correzione e concordare la scadenza",
    "Verificare il ripristino e allegare la foto finale",
    "Far confermare la risoluzione al responsabile",
  ],
  "Materiale mancante": [
    "Verificare la disponibilità e indicare il materiale mancante",
    "Confermare la data di consegna con il fornitore",
    "Ripianificare la posa e registrare il costo del fermo",
    "Confermare la ricezione del materiale",
  ],
  Sopralluogo: [
    "Confermare accesso al cantiere",
    "Rilevare quote e ingombri",
    "Fotografare lo stato iniziale",
    "Condividere il rilievo",
  ],
  ...procedures,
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
const conferme = ["Difformità risolta", "Consegna materiali", "Pagamento ricevuto", "Documenti completi"];
const ore = (n: number | null) => n == null ? "—" : `${n} h`;

/** Quello che serve in cantiere: le voci pronte da mettere in checklist, i controlli prima di chiudere, il verbale. */
export default function TaskSite({ id, company, admin, completed = false, photo, toggle, review }: {
  id: string;
  company: string;
  admin: boolean;
  completed?: boolean;
  photo: boolean;
  toggle: () => void;
  review: (v: string) => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const { statuses } = useTaskStatuses(company);
  const client = useQueryClient();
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
        supabase.from("tasks")
          .select("id,title,status,estimated_hours,actual_hours,order_id,stock_item_id,due_date,order:orders!tasks_order_id_fkey(order_code,description)")
          .eq("company_id", company).eq("id", id).single(),
        supabase.from("task_checklist_items").select("id,title,is_completed,position").eq("task_id", id).order("position"),
        supabase.from("task_attachments").select("file_name").eq("task_id", id).eq("company_id", company),
      ]);
      const error = task.error ?? items.error ?? files.error;
      if (error || !task.data) throw error ?? Error();
      return { task: task.data, items: items.data ?? [], files: files.data ?? [] };
    },
  });
  const data = query.data;
  // Una voce già presente, anche scritta in un'altra lingua, non si aggiunge due volte.
  const missing = models[model].filter(v => !data?.items.some(i => i.title === v || i.title === t(v))).map(v => t(v));
  const add = useMutation({
    meta: { avvisoProprio: true },
    mutationFn: async () => {
      if (!admin || !data) throw Error();
      const first = Math.max(-1, ...data.items.map(i => i.position)) + 1;
      const { error } = await supabase.from("task_checklist_items")
        .insert(missing.map((title, i) => ({ task_id: id, title, position: first + i })));
      if (error) throw error;
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["task-checklist", id] });
      void client.invalidateQueries({ queryKey: ["task-mail"] });
      void invalidateOfficeWorkspace(client);
    },
    onSuccess: () => toast.success(t("Voci aggiunte alla checklist")),
    onError: () => toast.error(t("Modifica non salvata")),
  });
  if (query.isError) return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-sm">
    {t("Non riesco a leggere i dati del cantiere.")}
    <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
  </div>;
  if (!data) return <div role="status" aria-label={t("Caricamento…")} className="space-y-3 py-1">
    {[1, 2, 3, 4].map(n => <div key={n} className="h-4 animate-pulse rounded bg-muted" />)}
  </div>;
  const { task, items, files } = data;
  const orario = Number(cost);
  const euro = (n: number | null) => n == null ? "—"
    : new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" }).format(orario * n);
  const verbale = () => {
    const testo = [
      t("VERBALE DI INTERVENTO · BOZZA"),
      new Date().toLocaleString(intlCampo(), { dateStyle: "long", timeStyle: "short" }),
      "",
      `${t("Attività")}: ${task.title}`,
      ...(task.order ? [`${t("Commessa")}: ${[task.order.order_code, task.order.description].filter(Boolean).join(" · ")}`] : []),
      `${t("Stato")}: ${t(getTaskStatusLabel(task.status, statuses))}`,
      `${t("Ore previste")}: ${ore(task.estimated_hours)} · ${t("Ore effettive")}: ${ore(task.actual_hours)}`,
      ...(items.length ? ["", `${t("Checklist")}:`, ...items.map(i => (i.is_completed ? "[x] " : "[ ] ") + i.title)] : []),
      ...(files.length ? ["", `${t("Allegati")}:`, ...files.map(f => "- " + f.file_name)] : []),
      ...(notes.trim() ? ["", `${t("Note")}:`, notes.trim()] : []),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([testo], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${t("Verbale")} - ${task.title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="text-sm">
    {!completed && task.order_id && <MaterialiInAttesa key={id} company={company} order={task.order_id} stock={task.stock_item_id} due={task.due_date}
      verifica={admin ? ()=>review(t("Consegna materiali")) : undefined}/>}
    {admin && <>
      <TaskCheck company={company} id={id} />
      <section className={blocco}>
        <h4 className={titoloBlocco}>{t("Modello di checklist")}</h4>
        <select aria-label={t("Modello")} className={cn(campoLibero, tendina)} value={model} disabled={add.isPending} onChange={e => choose(e.target.value as keyof typeof models)}>
          {Object.keys(models).map(v => <option key={v} value={v}>{t(v)}</option>)}
        </select>
        {missing.length ? <>
          <ul className="list-disc space-y-0.5 ps-5 text-muted-foreground">{missing.map(x => <li key={x}>{x}</li>)}</ul>
          <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={add.isPending} onClick={() => add.mutate()}>
            <ListPlus size={15} aria-hidden />{t("Aggiungi {n} voci alla checklist", { n: missing.length })}
          </Button>
        </> : <p className="text-muted-foreground">{t("Le voci di questo modello sono già nella checklist.")}</p>}
        {!completed && <TaskPackage key={model} company={company} id={id} steps={models[model].map(v => t(v))} />}
      </section>
      <section className={blocco}>
        <h4 className={titoloBlocco}>{t("Controlli prima della chiusura")}</h4>
        <p className="text-muted-foreground">{t("Chiedi a una persona di confermare, oppure pretendi una foto.")}</p>
        <div className="flex flex-wrap gap-2">
          {conferme.map(x => <Button type="button" key={x} size="sm" variant="outline" disabled={completed} onClick={() => review(t(x))}>{t(x)}</Button>)}
          <Button type="button" size="sm" variant={photo ? "scelta" : "outline"} aria-pressed={photo} className="gap-1.5" onClick={toggle}>
            <Camera size={15} aria-hidden />{photo ? t("Foto richiesta per chiudere") : t("Richiedi foto per chiudere")}
          </Button>
        </div>
      </section>
    </>}
    {!admin && <p className="text-muted-foreground md:hidden">{t("Checklist e controlli li prepara l’amministratore.")}</p>}
    <section className={blocco + " max-md:hidden"}>
      <h4 className={titoloBlocco}>{t("Verbale di intervento")}</h4>
      <p className="text-muted-foreground">{t("Stato, ore, checklist e allegati si scrivono da soli: aggiungi le note e scarica la bozza.")}</p>
      <textarea aria-label={t("Note del verbale")} placeholder={t("Note del verbale")} rows={3} className={campoLibero + " h-auto py-2"} value={notes} onChange={e => setNotes(e.target.value)} />
      <Button type="button" size="sm" variant="outline" onClick={verbale}>{t("Scarica bozza del verbale")}</Button>
      {admin && (task.estimated_hours != null || task.actual_hours != null) && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
        <label className="flex items-center gap-2 text-muted-foreground">{t("Costo orario")}
          <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="€" value={cost} onChange={e => setCost(e.target.value)} className={campoLibero + " !w-24"} />
        </label>
        {cost && orario >= 0 && <p role="status" className="tabular-nums">{t("Previsto")} {euro(task.estimated_hours)} · {t("Effettivo")} {euro(task.actual_hours)}</p>}
      </div>}
    </section>
  </div>;
}
