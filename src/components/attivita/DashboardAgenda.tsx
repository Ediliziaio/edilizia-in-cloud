import { taskToday } from "@/lib/attivita/workspace";
import { useViewPreference } from "@/hooks/useViewPreference";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { ChevronLeft, ChevronRight, ExternalLink, Info, Loader2, Plus, AlertCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDashboardAgenda } from "@/hooks/useDashboardAgenda";
import { AGENDA_LAYERS, buildDashboardAgenda, readAgendaLayers, type AgendaItem, type ToggleAgendaLayer } from "@/lib/attivita/dashboardAgenda";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Nome breve di ogni fonte: quello intero lo legge chi usa la voce o passa sopra col mouse. */
const FONTI: Record<ToggleAgendaLayer, string> = { task: "Attività", order: "Commesse", deadline: "Pagamenti", appointment: "Appuntamenti", leave: "Assenze" };

interface Props {
  tasks: DashboardTask[];
  tasksLoading?: boolean;
  tasksError?: boolean;
  onTasksRetry: () => void;
  statuses: TaskStatusDefinition[];
  selectedDate: string | null;
  onTaskDrop?: (date: string) => void;
  onDateSelect: (date: string | null) => void;
  onAddTask: (date: string) => void;
  onTaskOpen: (id: string) => void;
}

const FONTI_IN_ORDINE = Object.keys(AGENDA_LAYERS) as (keyof typeof AGENDA_LAYERS)[];
type Vista = "giorno" | "settimana" | "mese";
/**
 * Cosa leggere: il mese intero, la settimana, oppure — in «Giorno» — la settimana e quella dopo. Servono i segni
 * sotto i giorni e «Prossimi giorni», e passando da un giorno all'altro della settimana non si ricarica.
 */
function periodo(view: Vista, giorno: string, mese: string): [string, string] {
  const settimana = { weekStartsOn: 1 } as const;
  const lunedi = startOfWeek(parseISO(giorno), settimana);
  const da = view === "mese" ? startOfWeek(startOfMonth(parseISO(mese)), settimana) : lunedi;
  const a = view === "mese" ? endOfWeek(endOfMonth(parseISO(mese)), settimana) : addDays(lunedi, view === "settimana" ? 6 : 13);
  return [format(da, "yyyy-MM-dd"), format(a, "yyyy-MM-dd")];
}
/** Gli eventi dei giorni dopo quello scelto, in ordine di data. */
const eventiTra = (items: Map<string, AgendaItem[]>, dopo: string, fino: string) =>
  eachDayOfInterval({ start: addDays(parseISO(dopo), 1), end: parseISO(fino) }).flatMap(day => items.get(format(day, "yyyy-MM-dd")) ?? []);

export function DashboardAgenda({ onTaskDrop, tasks, tasksLoading, tasksError, onTasksRetry, statuses, selectedDate, onDateSelect, onAddTask, onTaskOpen }: Props) {
  const { user, effectiveCompany } = useAuth();
  const t = useT();
  const userId = user?.id;
  const p = usePermissions();
  const azienda = effectiveCompany?.id !== PLATFORM_ADMIN_COMPANY_ID;
  const mobile = useIsMobile();
  const [cursor, setCursor] = useState(() => parseISO(taskToday()));
  // Si parte da «Giorno»: chi apre Attività vede subito cosa deve fare oggi.
  const [view, setView] = useViewPreference<Vista>("agenda.period", "giorno", ["giorno", "settimana", "mese"]);
  const prefKey = `agenda-dashboard-personal-v3:${effectiveCompany?.id}:${user?.id}`;
  const [layers, setLayers] = useState(() => {
    try { return readAgendaLayers(localStorage.getItem(prefKey)); } catch { return readAgendaLayers(null); }
  });
  const selectedKey = selectedDate ?? format(cursor, "yyyy-MM-dd");
  const [from, to] = periodo(view, selectedKey, format(cursor, "yyyy-MM-dd"));
  const source = useDashboardAgenda(from, to, layers);
  const calendar = useMemo(() => buildDashboardAgenda({
    tasks: layers.has("task") ? tasks.filter(task => !!userId && task.assigned_to === userId) : [],
    orders: p.canViewOrders && layers.has("order") ? source.orders.data ?? [] : [],
    deadlines: [],
    appointments: p.canViewMarketingAppointments && layers.has("appointment") ? (source.appointments.data ?? []).filter(a => !!userId && a.assigned_to === userId) : [],
    leaves: layers.has("leave") ? (source.leaves.data ?? []).filter(a => !!userId && (a.user_id === userId || a.profilo?.user_id === userId)) : [],
    holidays: source.holidays.data ?? [], from, to, statuses,
  }), [tasks, layers, userId, p.canViewOrders, p.canViewMarketingAppointments, source.orders.data, source.appointments.data, source.leaves.data, source.holidays.data, from, to, statuses]);
  const visible: ToggleAgendaLayer[] = ["task", ...(p.canViewOrders ? ["order" as const] : []), ...(p.canViewMarketingAppointments ? ["appointment" as const] : []), "leave"];
  const errors = [
    { label: "Attività", error: tasksError && layers.has("task"), retry: onTasksRetry },
    { label: "Le mie commesse", error: p.canViewOrders && layers.has("order") && source.orders.isError, retry: source.orders.refetch },
    { label: "I miei appuntamenti", error: p.canViewMarketingAppointments && layers.has("appointment") && source.appointments.isError, retry: source.appointments.refetch },
    { label: "Le mie assenze", error: layers.has("leave") && source.leaves.isError, retry: source.leaves.refetch },
    { label: "Chiusure aziendali", error: source.holidays.isError, retry: source.holidays.refetch },
  ].filter(e => e.error);
  const loading = p.isLoading || (layers.has("task") && tasksLoading) || Object.values(source).some(q => q.isLoading);
  const anchor = parseISO(selectedKey);
  const fromDate = parseISO(from);
  const toDate = parseISO(to);
  const days = eachDayOfInterval(view === "giorno" ? { start: anchor, end: anchor } : { start: fromDate, end: toDate });
  const selectedItems = calendar.items.get(selectedKey) ?? [];
  const prossimi = useMemo(() => view === "giorno" ? eventiTra(calendar.items, selectedKey, to) : [], [view, calendar.items, selectedKey, to]);
  const toggle = (layer: ToggleAgendaLayer) => {
    const next = new Set(layers);
    if (next.has(layer)) next.delete(layer); else next.add(layer);
    setLayers(next);
    try { localStorage.setItem(prefKey, JSON.stringify([...next])); } catch { /* Preferenza locale facoltativa. */ }
  };
  const dateTarget = (key: string) => ({
    onDragOver(event: React.DragEvent<HTMLButtonElement>) {
      if (!onTaskDrop || !event.dataTransfer.types.includes("application/x-eic-task")) return;
      event.preventDefault();
      event.currentTarget.classList.add("ring-2", "ring-primary");
    },
    onDragLeave(event: React.DragEvent<HTMLButtonElement>) {
      event.currentTarget.classList.remove("ring-2", "ring-primary");
    },
    onDrop(event: React.DragEvent<HTMLButtonElement>) {
      event.currentTarget.classList.remove("ring-2", "ring-primary");
      if (event.dataTransfer.getData("application/x-eic-task") !== "date") return;
      event.preventDefault();
      onTaskDrop?.(key);
    },
  });
  const select = (date: Date) => { setCursor(date); onDateSelect(format(date, "yyyy-MM-dd")); };
  const navigate = (direction: -1 | 1) => {
    const next = view === "mese" ? addMonths(cursor, direction) : addDays(anchor, direction * (view === "settimana" ? 7 : 1));
    setCursor(next);
    onDateSelect(view === "mese" ? null : format(next, "yyyy-MM-dd"));
  };
  const label = view === "mese" ? format(cursor, "MMMM yyyy", { locale: dateFnsCampo() }) : view === "settimana" ? `${format(fromDate, "d MMM", { locale: dateFnsCampo() })} – ${format(toDate, "d MMM yyyy", { locale: dateFnsCampo() })}` : format(anchor, "EEEE d MMMM", { locale: dateFnsCampo() });
  // Frase intera col posto del link: il traduttore la vede tutta, poi si divide su «{link}».
  const [scadenzarioPrima, scadenzarioDopo = ""] = t("Incassi e pagamenti appartengono allo {link}, disponibile con i relativi permessi.").split("{link}");
  const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  const nuova = (key: string) => !p.solaLettura && <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs text-primary" onClick={() => onAddTask(key)}><Plus className="size-3" />{t("Attività")}</Button>;
  const eventRow = (item: AgendaItem) => {
    const cfg = AGENDA_LAYERS[item.layer];
    const contents = <><span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", cfg.dot)} /><span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium">{item.time && <span className="mr-2 font-mono text-xs text-teal-700 dark:text-teal-300">{item.time}</span>}{item.title}</span><span className="text-xs text-muted-foreground">{t(cfg.singular)}{item.taskId && <> · {t("Apri i dettagli")}</>}</span></span>{(item.href || item.taskId) && <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}</>;
    const cls = cn("flex w-full items-start gap-2 px-1 py-2 text-left transition-colors hover:bg-muted/40", focusRing);
    return item.taskId ? <button key={item.id} className={cls} onClick={() => onTaskOpen(item.taskId!)} aria-label={t("Apri attività: {titolo}", { titolo: item.title })}>{contents}</button>
      : item.href ? <Link key={item.id} to={item.href} className={cls}>{contents}</Link>
        : <div key={item.id} className={cls}>{contents}</div>;
  };

  const prossimo = (item: AgendaItem) => {
    const contents = <><span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">{format(parseISO(item.date), "EEE d", { locale: dateFnsCampo() })}</span>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", AGENDA_LAYERS[item.layer].dot)} />
      <span dir="auto" className="min-w-0 flex-1 truncate">{item.time && <span className="me-1.5 text-xs tabular-nums text-muted-foreground">{item.time}</span>}{item.title}</span></>;
    const cls = cn("flex min-h-8 w-full items-center gap-2 rounded-sm px-1 text-left text-[13px]", focusRing);
    return item.taskId ? <button type="button" key={item.id} className={cn(cls, "hover:bg-muted/40")} title={item.title} onClick={() => onTaskOpen(item.taskId!)} aria-label={t("Apri attività: {titolo}", { titolo: item.title })}>{contents}</button>
      : item.href ? <Link key={item.id} to={item.href} className={cn(cls, "hover:bg-muted/40")} title={item.title}>{contents}</Link>
        : <div key={item.id} className={cls} title={item.title}>{contents}</div>;
  };

  return <Card data-testid="dashboard-agenda" className="min-w-0">
    <CardHeader className="gap-2 space-y-0 p-3">
      {/* Il titolo sta già sul bottone che apre il calendario. */}
      <h2 className="sr-only">{t("Calendario")}</h2>
      <div className="flex items-center gap-1">
        <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label={t("Vista dell’agenda")}>{(["giorno", "settimana", "mese"] as const).map(v => <button type="button" key={v} aria-pressed={view === v} className={cn("tap-compact rounded-md px-2 py-1 text-xs capitalize", focusRing, view === v ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")} onClick={() => setView(v)}>{t(v)}</button>)}</div>
        <Button size="icon" variant="ghost" className="ms-auto size-7 shrink-0" aria-label={t("Periodo precedente")} onClick={() => navigate(-1)}><ChevronLeft className="size-4 rtl:rotate-180" /></Button>
        <Button size="sm" variant="ghost" className="h-7 shrink-0 px-1.5 text-xs" onClick={() => select(parseISO(taskToday()))}>{t("Oggi")}</Button>
        <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label={t("Periodo successivo")} onClick={() => navigate(1)}><ChevronRight className="size-4 rtl:rotate-180" /></Button>
        {azienda && p.canViewCalendar && <Button asChild size="icon" variant="ghost" className="size-7 shrink-0 text-muted-foreground"><Link to="/azienda/calendario" aria-label={t("Calendario lavori")} title={t("Calendario lavori")}><ExternalLink className="size-3.5" /></Link></Button>}
      </div>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-semibold" aria-live="polite">{view === "giorno" ? <button type="button" onClick={() => select(anchor)} className={cn("inline-block rounded-sm first-letter:uppercase", focusRing)}>{label}</button> : <span className="inline-block first-letter:uppercase">{label}</span>}</p>
        {loading && <span role="status" className="ms-auto text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" /><span className="sr-only">{t("Aggiornamento agenda…")}</span></span>}
        {view === "giorno" && nuova(selectedKey)}
      </div>
      {view==="giorno" && <div role="group" aria-label={t("settimana")} className="grid grid-cols-7 gap-1">
        {Array.from({length:7},(_,i)=>{
          const day=addDays(startOfWeek(anchor,{weekStartsOn:1}),i);
          const key=format(day,"yyyy-MM-dd");
          const selected=selectedDate===key;
          const eventi=calendar.items.get(key)??[];
          return <button key={key} {...dateTarget(key)} type="button" aria-pressed={selected}
            aria-label={format(day,"EEEE d MMMM yyyy",{locale:dateFnsCampo()})}
            aria-current={format(day, "yyyy-MM-dd") === taskToday()?"date":undefined}
            title={eventi.length?t(eventi.length===1?"{n} evento":"{n} eventi",{n:eventi.length}):undefined}
            onClick={()=>selected?onDateSelect(null):select(day)}
            className={cn("relative flex h-12 flex-col pb-1.5 items-center justify-center rounded-lg text-xs capitalize leading-tight hover:bg-muted",focusRing,
              format(day, "yyyy-MM-dd") === taskToday()&&"bg-primary/10 font-semibold text-primary",selected&&"bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-foreground")}>
            <span>{format(day,"EEEEEE",{locale:dateFnsCampo()})}</span>
            <strong className="text-sm tabular-nums">{format(day,"d")}</strong>
            <span aria-hidden className="absolute inset-x-0 bottom-1 flex justify-center gap-0.5">{FONTI_IN_ORDINE.filter(layer=>eventi.some(e=>e.layer===layer)).slice(0,3).map(layer=><span key={layer} className={cn("size-1 rounded-full",selected?"bg-primary-foreground":AGENDA_LAYERS[layer].dot)}/>)}</span>
          </button>
        })}
      </div>}
      <div role="group" aria-label={t("Fonti dell’agenda")} className="flex flex-wrap items-center gap-x-2.5 gap-y-1">{visible.map(layer => {
        const attiva = layers.has(layer);
        return <button type="button" key={layer} aria-pressed={attiva} aria-label={t(AGENDA_LAYERS[layer].label)} title={t(AGENDA_LAYERS[layer].label)} onClick={() => toggle(layer)}
          className={cn("tap-compact inline-flex min-h-6 items-center gap-1 rounded text-[11px] hover:text-foreground", focusRing, attiva ? "text-foreground" : "text-muted-foreground line-through opacity-70")}>
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", attiva ? AGENDA_LAYERS[layer].dot : "bg-muted-foreground/40")} />{t(FONTI[layer])}</button>;
      })}
      <details className="group/info ms-auto text-xs text-muted-foreground open:ms-0 open:basis-full"><summary aria-label={t("Da dove arrivano questi eventi?")} title={t("Da dove arrivano questi eventi?")} className={cn("tap-compact grid size-6 cursor-pointer list-none place-items-center rounded hover:text-foreground group-open/info:ms-auto [&::-webkit-details-marker]:hidden", focusRing)}><Info className="size-3.5" /></summary><div className="mt-1 space-y-1.5 rounded-lg bg-muted/50 p-2.5"><p>{t("I tuoi impegni e le tue scadenze. Seleziona un giorno per filtrare le tue attività.")}</p><p>{t("Qui vedi le attività e gli appuntamenti assegnati a te, insieme alle tue assenze approvate. Vale anche se sei amministratore.")}</p><p>{t("Le mie commesse comprende le commesse di cui sei responsabile e quelle assegnate a te tramite squadre o fasi di lavoro. Le date sono quelle della commessa; le pose indicano gli intervalli programmati.")}</p><p>{t("Le chiusure aziendali sono comuni a tutti. Le priorità del team sono separate e visibili con il permesso di vedere le attività del team.")}</p>{azienda && p.canViewScadenzario && <p>{scadenzarioPrima}<Link to="/azienda/scadenzario" className="font-medium text-primary underline">{t("scadenzario aziendale")}</Link>{scadenzarioDopo}</p>}</div></details></div>
    </CardHeader>
    <CardContent className="space-y-2 p-3 pt-0">
      {errors.map(e => <div key={e.label} role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 p-2.5 text-xs"><AlertCircle className="h-4 w-4 text-destructive" /><span className="min-w-0 flex-1">{t("{fonte} non disponibili. Gli altri eventi restano visibili.", { fonte: t(e.label) })}</span><Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => e.retry()}>{t("Riprova {fonte}", { fonte: t(e.label).toLowerCase() })}</Button></div>)}
      {p.isLoading ? <Skeleton className="h-64 w-full" /> : view === "mese" ? <>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label={t("Giorni del mese")}>
          {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map(name => <span key={name} className="pb-1 text-center text-[10px] font-medium uppercase text-muted-foreground">{t(name)}</span>)}
          {days.map(day => {
            const key = format(day, "yyyy-MM-dd");
            const items = calendar.items.get(key) ?? [];
            const count = items.filter(i => i.layer === "task").length;
            const poses = calendar.poses.get(key) ?? 0;
            const selected = selectedDate === key;
            return <button key={key} {...dateTarget(key)} onClick={() => select(day)} aria-pressed={selected} aria-label={poses ? t("{data}: {n} attività, {altri} altri eventi, {pose} pose nel periodo", { data: format(day, "EEEE d MMMM yyyy", { locale: dateFnsCampo() }), n: count, altri: items.length - count, pose: poses }) : t("{data}: {n} attività, {altri} altri eventi", { data: format(day, "EEEE d MMMM yyyy", { locale: dateFnsCampo() }), n: count, altri: items.length - count })} className={cn("tap-compact flex h-24 min-w-0 flex-col overflow-hidden rounded-lg border p-1.5 text-left", selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border/60 hover:bg-muted/40", !isSameMonth(day, cursor) && "opacity-40", day.getDay() % 6 === 0 && !selected && "bg-muted/30")}>
              <span className={cn("mb-1 inline-flex h-6 w-6 shrink-0 items-center justify-center self-start rounded-full text-xs font-medium", format(day, "yyyy-MM-dd") === taskToday() && "bg-primary text-primary-foreground")}>{format(day, "d")}</span>
              <div className="min-h-0 flex-1 space-y-1 overflow-hidden">{items.slice(0, mobile ? 0 : 2).map(item => <p key={item.id} title={item.title} className="flex items-center gap-1 text-[10px] leading-tight"><span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", AGENDA_LAYERS[item.layer].dot)} /><span className="truncate">{item.time && `${item.time} `}{item.title}</span></p>)}{mobile && items.length > 0 && <span className="text-xs font-medium text-primary">{items.length}</span>}{items.length > 2 && !mobile && <span className="block text-[10px] text-muted-foreground">{t("+{n} eventi", { n: items.length - 2 })}</span>}</div>
              {poses > 0 && <span className="mt-1 truncate text-[9px] text-emerald-700 dark:text-emerald-400">{t(poses === 1 ? "{n} posa" : "{n} pose", { n: poses })}</span>}
            </button>;
          })}
        </div>
        <section aria-label={t("Eventi del giorno selezionato")} className="border-t pt-2">
          <div className="mb-1 flex min-h-8 items-center gap-2">
            <h3 className="min-w-0 truncate text-sm font-semibold first-letter:uppercase">{format(anchor, "EEEE d MMMM", { locale: dateFnsCampo() })}</h3>
            {selectedItems.length > 0 && <span className="shrink-0 text-xs text-muted-foreground">{t(selectedItems.length === 1 ? "{n} evento" : "{n} eventi", { n: selectedItems.length })}</span>}
            {!p.solaLettura && <Button variant="outline" size="sm" className="ms-auto h-8 shrink-0 gap-1 text-xs" onClick={() => onAddTask(selectedKey)}><Plus className="h-3 w-3" />{t("Nuova attività")}</Button>}
          </div>
          {calendar.poses.get(selectedKey) ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{t("{n} pose programmate in questo giorno", { n: String(calendar.poses.get(selectedKey) ?? "") })}</p> : null}
          <div className="max-h-64 divide-y overflow-y-auto">{selectedItems.map(eventRow)}{!loading && errors.length === 0 && selectedItems.length === 0 && <p className="py-1 text-xs text-muted-foreground">{t("Nessun evento")}</p>}</div>
        </section>
      </> : <div className="max-h-[640px] divide-y overflow-y-auto">{days.map(day => {
        const key = format(day, "yyyy-MM-dd");
        const items = calendar.items.get(key) ?? [];
        const dayName = format(day, "EEEE d MMMM", { locale: dateFnsCampo() });
        // In vista giorno data e «aggiungi» sono già in testata: qui restano solo gli eventi.
        return <section key={key} className="py-2 first:pt-0 last:pb-0" aria-label={dayName}>
          {view === "settimana" && <div className="flex min-h-7 items-center gap-x-2">
            <button type="button" onClick={() => select(day)} className={cn("min-w-0 truncate rounded-sm text-left text-sm font-medium first-letter:uppercase", focusRing, format(day, "yyyy-MM-dd") === taskToday() && "text-primary")}>{dayName}</button>
            {items.length > 0 && <span className="text-xs tabular-nums text-muted-foreground" aria-label={t(items.length === 1 ? "{n} evento" : "{n} eventi", { n: items.length })}>{items.length}</span>}
            <span className="ms-auto">{nuova(key)}</span>
          </div>}
          {calendar.poses.get(key) ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{t("{n} pose programmate in questo giorno", { n: String(calendar.poses.get(key) ?? "") })}</p> : null}
          {items.length > 0 && <div className="divide-y">{items.map(eventRow)}</div>}
          {!loading && items.length === 0 && (view === "giorno" || errors.length > 0) && <p className="text-xs text-muted-foreground">{errors.length ? t("Alcune fonti non sono disponibili.") : t("Nessun evento")}</p>}
        </section>;
      })}
      {prossimi.length > 0 && <section aria-label={t("Prossimi giorni")} className="pt-2">
        <h3 className="mb-0.5 text-xs font-medium text-muted-foreground">{t("Prossimi giorni")}</h3>
        {prossimi.slice(0, 6).map(prossimo)}
        {prossimi.length > 6 && <button type="button" onClick={() => setView("mese")} className={cn("mt-1 rounded-sm px-1 text-xs font-medium text-primary hover:underline", focusRing)}>{t("Altri {n} nel mese", { n: prossimi.length - 6 })}</button>}
      </section>}
      </div>}
    </CardContent>
  </Card>;
}
