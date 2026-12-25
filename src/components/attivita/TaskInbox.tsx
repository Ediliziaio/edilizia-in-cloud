import { useTaskMailbox } from "@/hooks/useTaskMailbox";
import { dateFnsCampo, useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import "./TaskInbox.css";
import { format, parseISO } from "date-fns";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { TASK_STATUS_TONE_CLASSES } from "@/lib/taskStatuses";
import { postaNovita } from "@/lib/attivita/postaNovita";
import { useEffect, useRef, useState } from "react";
import {
  useQueries,
  useQuery,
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
  markAllRead,
} from "@/lib/attivita/collaboration";
import { CheckCheck, ChevronDown, ListChecks, ListTree, MailOpen, Paperclip, RefreshCw, Search } from "lucide-react";
import { giornoRoma } from "@/lib/attivita/squadra";
import { primaRiga } from "./primaRiga";
import { ElencoInArrivo } from "./StatiElenco";
import { campoBarra, filtroScelto, taskViewButton, tendina } from "./taskViewStyles";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TaskById } from "./TaskById";
import { PRIORITY_DOT } from "./CampoRapido";
import { PRIORITY_CONFIG, PRIORITY_ORDER, prioritaNota } from "@/lib/taskPriorities";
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
  const posta = useRef<HTMLElement>(null);
  const { list, key, enabled } = useTaskMailbox(mode, page);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const readAll = useMutation({
    retry: false,
    meta: { avvisoProprio: true },
    mutationFn: (ids: string[]) => markAllRead(company!, ids, user!.id),
    onSuccess: async (_, ids) => {
      toast.success(tr("{n} attività segnate come lette", { n: ids.length }));
      await qc.invalidateQueries({ queryKey: ["task-mail", company] });
    },
    onError: () => toast.error(tr("Modifica non salvata")),
  });
  const read = useMutation({
    retry: false,
    meta: { avvisoProprio: true },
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
  const counted = counters.filter(c => c.isSuccess).length;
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
    visible.sort((a,b) => PRIORITY_ORDER.indexOf(prioritaNota(b.priority)) - PRIORITY_ORDER.indexOf(prioritaNota(a.priority)));
  }
  const isNew = (row: (typeof rows)[number]) => row.unread > 0 || !!row.new_assignment || !!row.new_request;
  const toRead = visible.filter(isNew);
  const segnabili = toRead.length > 0 && !access.solaLettura;
  const { statuses } = useTaskStatuses(company, rows.map(row => row.status));
  // Se non arriva, l'elenco resta com'è: mancano solo l'anteprima e i nomi.
  const extra = useQuery({
    queryKey: [...key, "news", mode, rows.map(row => [row.id, row.messages, row.unread, row.assigned_to])],
    queryFn: () => postaNovita(mode, user!.id, rows),
    enabled: enabled && rows.length > 0,
    placeholderData: old => old,
    gcTime: 0,
    retry: false,
  });
  const moment = (at: string) => {
    const day = giornoRoma(new Date(at));
    if (day === today) return new Date(at).toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
    return format(parseISO(day), "d MMM", { locale: dateFnsCampo() });
  };
  const deadline = (day: string) => day === today ? tr("Oggi") : dataBreve(day, today);
  async function markAll() {
    const ids = toRead.map(row => row.id);
    if (await confirm({ title: tr("Segnare come lette {n} attività?", { n: ids.length }), description: tr("Messaggi e richieste restano nelle schede."), confirmLabel: tr("Segna come lette") }))
      readAll.mutate(ids);
  }
  function changePage(next: number) {
    setQuery("");
    setPage(next);
    primaRiga(posta.current);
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
  // Da telefono la vista scelta può stare fuori dalla riga che scorre.
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [mode, enabled, counted]);
  if (!enabled) return null;
  return (
    <section ref={posta} className="scroll-mt-20 overflow-hidden rounded-xl border bg-card">
      <h2 className="sr-only">{tr("Posta attività")}</h2>
      <div className="flex items-center border-b pe-2">
      <nav ref={tabs} className="scrollbar-hide flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-2 py-1.5" aria-label={tr("Posta attività")}>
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
            {counter?.isSuccess && <span className="tabular-nums opacity-70">{counter.data[0]?.total ?? 0}</span>}
          </button>;
        })}
        {primary.includes(mode) && <button type="button" aria-expanded={expanded} className="tap-compact flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-primary max-sm:h-8" onClick={()=>setMore(!expanded)}>
          {tr(expanded ? "Nascondi" : "Altre viste")}<ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"}/>
        </button>}
      </nav>
      <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" disabled={list.isFetching}
        title={tr("Aggiorna")} aria-label={tr("Aggiorna")} onClick={() => qc.invalidateQueries({queryKey:key})}>
        <RefreshCw aria-hidden className={cn("size-4", list.isFetching && "motion-safe:animate-spin")}/>
      </Button>
      </div>
      {/* Senza attività non c'è niente da cercare o da ordinare. */}
      {!(list.isSuccess && !rows.length) && <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <label className="relative min-w-32 flex-1 sm:max-w-xs">
          <Search aria-hidden className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
          <input type="search" className={cn(campoBarra, "w-full pe-2 ps-9")}
            placeholder={tr("Cerca attività")} aria-label={tr("Cerca attività")} value={query} onChange={e=>setQuery(e.target.value)}/>
        </label>
        <select className={cn(tendina, campoBarra, "px-2", sort !== "default" && filtroScelto)} aria-label={tr("Ordina per")} value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="default">{tr("Più recenti")}</option>
          <option value="date">{tr("Scadenza")}</option>
          <option value="unread">{tr("Da leggere")}</option>
          <option value="priority">{tr("Priorità")}</option>
        </select>
        {(query || sort !== "default") && <Button variant="ghost" size="sm" className="h-9 text-xs sm:h-8" onClick={()=>{setSort("default");setQuery("");}}>{tr("Azzera")}</Button>}
        {segnabili && toRead.length > 1 && <Button type="button" variant="outline" size="sm" className="ms-auto h-9 gap-1.5 text-xs max-sm:w-9 max-sm:px-0 sm:h-8" disabled={readAll.isPending || read.isPending}
          title={tr("Segna tutte come lette")} aria-label={tr("Segna tutte come lette")} onClick={() => void markAll()}>
          <CheckCheck aria-hidden className="size-4"/><span className="max-sm:hidden">{tr("Segna tutte come lette")}</span>
        </Button>}
        {total > 50 && <p className="w-full text-xs text-muted-foreground">{tr("Ricerca e ordine nella pagina corrente")}</p>}
      </div>}
      {list.isError ? <Button className="m-4" variant="outline" onClick={()=>list.refetch()}>{tr("Posta non disponibile · Riprova")}</Button>
        : list.isPending ? <ElencoInArrivo nudo/> :
        <div className="posta-lista divide-y" data-novita={visible.some(row => row.unread > 0 || row.new_assignment || row.new_request || extra.data?.news.get(row.id)) || undefined}>
          {!!visible.length && <div aria-hidden className="posta-testa items-center gap-1 bg-muted px-1 text-xs font-medium text-muted-foreground">
            <div className="posta-riga min-h-8 flex-1 pe-2">
              <span className="posta-titolo">{tr("Attività")}</span>
              <span className="posta-novita">{tr("Ultima novità")}</span>
              <span className="posta-persona">{tr("Responsabile")}</span>
              <span className="posta-stato">{tr("Stato")}</span>
              <span className="posta-priorita">{tr("Priorità")}</span>
              <span className="posta-scadenza">{tr("Scadenza")}</span>
            </div>
            {segnabili && <span className="w-8"/>}
          </div>}
          {!visible.length && <div role="status" className="flex flex-col items-center gap-2 p-8 text-sm text-muted-foreground">
            <MailOpen className="size-7 text-primary"/>
            {query ? tr("Nessun risultato") : mode === "unread" ? <><strong className="font-medium text-foreground">{tr("Niente da leggere")}</strong><span className="text-center">{tr("Qui arrivano nuovi messaggi, richieste e incarichi per te.")}</span></> : tr("Nessuna attività in questa vista.")}
            {query && <Button size="sm" variant="link" onClick={()=>setQuery("")}>{tr("Azzera filtri")}</Button>}
          </div>}
          {visible.map(row=>{
            const unread = isNew(row);
            const day = row.due_date?.slice(0,10);
            const late = !!day && day < today && row.stage !== "done" && row.stage !== "blocked" && row.status !== "completata";
            const status = statuses.find(s => s.value === row.status);
            const priority = prioritaNota(row.priority);
            const news = extra.data?.news.get(row.id);
            const person = !row.assigned_to ? tr("Da assegnare") : row.assigned_to === user?.id ? tr("Io") : extra.data?.names.get(row.assigned_to) ?? "—";
            return <div key={row.id} className={cn("flex items-center gap-1 px-1 hover:bg-muted/40", id===row.id && "bg-primary/5")}>
              <button type="button" aria-current={id===row.id ? "true":undefined}
                data-altrui={row.assigned_to !== user?.id ? "" : undefined}
                className="posta-riga min-h-11 flex-1 rounded-md py-1.5 pe-2 text-start text-sm"
                onClick={()=>open(row.id)}>
                <span className={cn("posta-punto size-2 rounded-full", unread && "bg-primary")}/>
                <span className="posta-titolo flex flex-wrap items-center gap-x-2.5">
                  <span dir="auto" className={cn("min-w-0 break-words leading-snug", unread && "font-semibold")}>{row.title}</span>
                  <span className="flex items-center gap-2.5 text-xs text-muted-foreground empty:hidden">
                    {row.children>0 && <span className="flex items-center gap-1" title={tr("Incarichi")}><ListTree aria-hidden className="size-3"/>{row.children}</span>}
                    {row.files>0 && <span className="flex items-center gap-1" title={tr("Allegati")}><Paperclip aria-hidden className="size-3"/>{row.files}</span>}
                    {row.checks>0 && <span className="flex items-center gap-1" title={tr("Checklist")}><ListChecks aria-hidden className="size-3"/>{row.checked}/{row.checks}</span>}
                  </span>
                </span>
                <span className="posta-novita flex items-center gap-1.5 text-xs text-muted-foreground">
                  {row.new_assignment && <strong className="shrink-0 font-medium text-primary">{tr("Nuova assegnazione")}</strong>}
                  {row.new_request && <strong className="shrink-0 font-medium text-primary">{tr("Nuova richiesta")}</strong>}
                  {row.unread>0 && <span className="shrink-0 rounded-full bg-primary/10 px-1.5 font-semibold tabular-nums text-primary">{row.unread}<span className="sr-only"> {tr("da leggere")}</span></span>}
                  {news && <>
                    <span className="min-w-0 truncate" title={news.text} dir="auto">{(news.mine || news.who) && <span className="font-medium text-foreground">{news.mine ? tr("Io") : news.who}: </span>}{news.text}</span>
                    <time className="shrink-0 tabular-nums" dateTime={news.at}>{moment(news.at)}</time>
                  </>}
                </span>
                <span className="posta-persona truncate text-xs" title={person}>{person}</span>
                <span className="posta-stato"><span className={cn("inline-block max-w-full truncate rounded-md border px-2 py-0.5 align-middle text-xs", status && TASK_STATUS_TONE_CLASSES[status.tone].badge)}>{tr(status?.label ?? row.status)}</span></span>
                <span data-ordinaria={priority === "normale" || priority === "bassa" ? "" : undefined} className="posta-priorita flex items-center gap-1.5 text-xs text-muted-foreground" title={tr("Priorità")+" · "+tr(PRIORITY_CONFIG[priority].label)}><span aria-hidden className={cn("size-2 shrink-0 rounded-full", PRIORITY_DOT[priority])}/><span>{tr(PRIORITY_CONFIG[priority].label)}</span></span>
                <span className={cn("posta-scadenza text-xs tabular-nums", late ? "font-medium text-destructive" : day===today ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                  {late && <span className="sr-only">{tr("In ritardo")} </span>}{day ? deadline(day) : "—"}
                </span>
              </button>
              {segnabili && <span className="w-8 shrink-0">
                {unread && <Button type="button" variant="ghost" size="icon" className="size-8" disabled={read.isPending || readAll.isPending}
                  title={tr("Segna come letto")} aria-label={tr("Segna come letto")+" · "+row.title}
                  onClick={()=>read.mutate(row.id)}><CheckCheck aria-hidden className="size-4 text-primary"/></Button>}
              </span>}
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
