import { useTaskMailbox } from "@/hooks/useTaskMailbox";
import { officeStatus } from "@/lib/orders/officeWorkspace";
import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { useState } from "react";
import {
  useQueries,
  useQueryClient,
  useMutation,
} from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import {
  commitAction,
  inboxModes,
  mail,
} from "@/lib/attivita/collaboration";
import { CalendarDays, CheckCheck, ChevronDown, Inbox, ListChecks, MailOpen, MessageSquare, Paperclip, RefreshCw, Search } from "lucide-react";
import { giornoRoma } from "@/lib/attivita/squadra";
import { taskViewButton } from "./taskViewStyles";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TaskById } from "./TaskById";
export default function TaskInbox() {
  const tr = useTaskLanguage();
  const { user, effectiveCompany } = useAuth();
  const access = usePermissions();
  const company = effectiveCompany?.id;
  const [params, setParams] = useSearchParams();
  const id = params.get("scheda");
  const initialMode = params.get("posta") ?? "unread";
  const mode = Object.hasOwn(inboxModes, initialMode)
    ? (initialMode as keyof typeof inboxModes)
    : "unread";
  const [page, setPage] = useState(0);
  const { list, key, enabled } = useTaskMailbox(mode, page);
  const qc = useQueryClient();
  const read = useMutation({
    retry: false,
    mutationFn: (taskId: string) =>
      commitAction(company!, taskId, user!.id, crypto.randomUUID(), {
        kind: "read",
        recipient: user!.id,
      }),
    onSuccess: async (_, taskId) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["task-mail", company] }),
        qc.invalidateQueries({ queryKey: ["task-actions", company, taskId] }),
      ]);
    },
    onError: () => toast.error(tr("Modifica non salvata")),
  });
  const primary: (keyof typeof inboxModes)[] = ["unread", "mentions", "request", "review", "delegated"];
  const counters = useQueries({
    queries: primary.map((m) => ({
      queryKey: [...key, m, 0],
      queryFn: () => mail(company!, m, 0),
      enabled: enabled && (m !== mode || page !== 0),
      gcTime: 0,
      retry: false,
      refetchInterval: 60000,
    })),
  });
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("default");
  const [more, setMore] = useState(false);
  const modes = Object.keys(inboxModes) as (keyof typeof inboxModes)[];
  const expanded = more || !primary.includes(mode);
  const today = giornoRoma(new Date());
  const rows = list.data ?? [];
  const total = rows[0]?.total ?? 0;
  // Una lettura può svuotare l’ultima pagina.
  if (list.isSuccess && !rows.length && page > 0) setPage(0);
  const visible = rows.filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  if (sort === "date") visible.sort((a,b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
  if (sort === "unread") visible.sort((a,b) => b.unread - a.unread);
  if (sort === "priority") {
    const rank: Record<string, number> = { urgente: 4, alta: 3, normale: 2, bassa: 1 };
    visible.sort((a,b) => (rank[b.priority] ?? 0) - (rank[a.priority] ?? 0));
  }
  function changePage(next: number) {
    setQuery("");
    setPage(next);
  }
  function open(task?: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (task) next.set("scheda", task);
        else next.delete("scheda");
        return next;
      },
      { replace: !task },
    );
  }
  if (!enabled) return null;
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Inbox className="size-5 text-primary"/>{tr("Posta attività")}
        </h2>
        <Button type="button" variant="ghost" size="sm" disabled={list.isFetching}
          onClick={() => qc.invalidateQueries({queryKey:key})}>
          <RefreshCw className="me-2 size-4"/>{tr("Aggiorna")}
        </Button>
      </header>
      <nav className="flex flex-wrap items-center gap-1 border-b px-2" aria-label={tr("Posta attività")}>
        {[...primary, ...modes.filter(m => !primary.includes(m) && expanded)].map(m => {
          const counter = counters[primary.indexOf(m)];
          return <button type="button" className={taskViewButton} aria-pressed={mode === m} key={m}
            onClick={() => {
              setParams(prev => {
                const next = new URLSearchParams(prev);
                next.delete("scheda");
                next.set("posta",m);
                return next;
              }, { replace: true });
              changePage(0);
            }}>
            <span>{tr(inboxModes[m])}</span>
            {counter?.isSuccess && <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{counter.data[0]?.total ?? 0}</span>}
          </button>;
        })}
        {primary.includes(mode) && <button type="button" aria-expanded={expanded} className="flex min-h-10 items-center gap-1 px-2 text-sm text-muted-foreground hover:text-primary" onClick={()=>setMore(!expanded)}>
          {tr(expanded ? "Nascondi" : "Altre viste")}<ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"}/>
        </button>}
      </nav>
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 p-3">
        <label className="relative min-w-40 flex-1">
          <Search className="absolute start-3 top-2.5 size-4 text-muted-foreground"/>
          <input type="search" className="h-9 w-full rounded-md border bg-background ps-9 pe-2 text-sm"
            placeholder={tr("Cerca attività")} aria-label={tr("Cerca attività")} value={query} onChange={e=>setQuery(e.target.value)}/>
        </label>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" aria-label={tr("Ordina per")} value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="default">{tr("Ordina per")}</option>
          <option value="date">{tr("Scadenza")}</option>
          <option value="unread">{tr("Da leggere")}</option>
          <option value="priority">{tr("Priorità")}</option>
        </select>
        {(query || sort !== "default") && <Button variant="ghost" size="sm" onClick={()=>{setSort("default");setQuery("");}}>{tr("Azzera")}</Button>}
        {total > 50 && <p className="w-full text-xs text-muted-foreground">{tr("Ricerca e ordine nella pagina corrente")}</p>}
      </div>
      {list.isError ? <Button className="m-4" variant="outline" onClick={()=>list.refetch()}>{tr("Posta non disponibile · Riprova")}</Button>
        : list.isPending ? <p role="status" className="p-5">{tr("Caricamento…")}</p> :
        <div className="divide-y">
          {!visible.length && <div role="status" className="flex flex-col items-center gap-2 p-8 text-sm text-muted-foreground">
            <MailOpen className="size-7 text-primary"/>
            {query ? tr("Nessun risultato") : tr("Nessuna attività in questa vista.")}
            {query && <Button size="sm" variant="link" onClick={()=>setQuery("")}>{tr("Azzera filtri")}</Button>}
          </div>}
          {visible.map(row=>{
            const unread = row.unread > 0 || row.new_assignment || row.new_request;
            const day = row.due_date?.slice(0,10);
            const late = day && day < today && row.stage !== "done" && row.stage !== "blocked" && row.status !== "completata";
            return <div key={row.id} className="flex items-center gap-1 px-2 hover:bg-muted/40">
              <button type="button" aria-current={id===row.id ? "true":undefined}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2 text-start text-sm aria-current:bg-primary/10"
                onClick={()=>open(row.id)}>
                <span className={unread ? "size-2 rounded-full bg-primary" : "size-2"}/>
                <span className="min-w-36 flex-1">
                  <span className={unread ? "break-words font-semibold" : "break-words"}>{row.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    {row.new_assignment && <strong className="text-primary">{tr("Nuova assegnazione")}</strong>}
                    {row.new_request && <strong className="text-primary">{tr("Nuova richiesta")}</strong>}
                    {tr(officeStatus(row.status))}
                    {(row.priority==="urgente" || row.priority==="alta") && <span className="font-medium text-orange-700">{tr(row.priority==="urgente"?"Urgente":"Alta")}</span>}
                    {row.children>0 && <span>{tr("Incarichi")} · {row.children}</span>}
                    {row.messages>0 && <span className="flex items-center gap-1" title={tr("Messaggi")}><MessageSquare className="size-3"/>{row.messages}</span>}
                    {row.files>0 && <span className="flex items-center gap-1" title={tr("Allegati")}><Paperclip className="size-3"/>{row.files}</span>}
                    {row.checks>0 && <span className="flex items-center gap-1" title={tr("Checklist")}><ListChecks className="size-3"/>{row.checked}/{row.checks}</span>}
                  </span>
                </span>
                {row.unread>0 && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{row.unread} {tr("da leggere")}</span>}
                <span className={"flex items-center gap-1 text-xs tabular-nums sm:w-28 "+(late?"font-medium text-destructive":"text-muted-foreground")}>
                  <CalendarDays className="size-3.5"/>{late && <span className="sr-only">{tr("In ritardo")}</span>}
                  {day===today ? tr("Oggi") : day?.split("-").reverse().join("/") ?? tr("Senza data")}
                </span>
              </button>
              <span className="w-10">
                {unread && !access.solaLettura && <Button type="button" variant="ghost" size="icon" disabled={read.isPending}
                  title={tr("Segna come letto")} aria-label={tr("Segna come letto")+" · "+row.title}
                  onClick={()=>read.mutate(row.id)}><CheckCheck className="size-4 text-primary"/></Button>}
              </span>
            </div>;
          })}
        </div>}
      {!list.isError && total>50 && <div className="flex items-center justify-between border-t p-3 text-xs">
        <Button size="sm" variant="outline" disabled={!page} onClick={()=>changePage(page-1)}>{tr("Precedente")}</Button>
        <span>{page*50+1}–{page*50+rows.length} {tr("di")} {total}</span>
        <Button size="sm" variant="outline" disabled={(page+1)*50>=total} onClick={()=>changePage(page+1)}>{tr("Successiva")}</Button>
      </div>}
      {id && <TaskById key={id} id={id} company={company!} close={()=>open()}/>}
    </section>
  );
}
