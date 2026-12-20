import { compactTitle } from "@/lib/attivita/compactTitle";
import { TodayTasks } from "@/components/admin/tasks/TodayTasks";
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  parseISO, format, startOfWeek, addDays,
  isToday,
  isBefore,
  startOfDay,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDay,
  addMonths,
} from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight, ClipboardCheck, AlertCircle, Circle, ArrowUpCircle, Users, Loader2, Plus, MoreHorizontal,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NewTaskDialog, type TaskTypeValue } from "@/components/admin/tasks/NewTaskDialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";


import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { adminTasksQueryKey, fetchAdminTasks, type AdminTask as CSTask } from "@/lib/adminTasks";
import { adminTaskStatusPatch } from "@/lib/adminTaskState";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";

// Lazy load del gestore completo task — evita di pagare il bundle iniziale
// quando l'admin è solo sul tab "Dashboard".
const AdminCSTasks = lazy(() => import("@/pages/admin/AdminCSTasks"));

// ─── Constants ────────────────────────────────────────────────────────────
const PRIORITY_CONFIG: Record<string, { label: string; dotClass: string; badgeClass: string; icon: typeof Circle }> = {
  high:   { label: "Alta",     dotClass: "bg-red-500",    badgeClass: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400", icon: AlertCircle },
  medium: { label: "Normale",  dotClass: "bg-blue-500",   badgeClass: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400", icon: ArrowUpCircle },
  low:    { label: "Bassa",    dotClass: "bg-slate-400",  badgeClass: "bg-muted text-muted-foreground", icon: Circle },
};

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  open:        { label: "Da fare",    className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  in_progress: { label: "In corso",   className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  completed:   { label: "Completata", className: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
};

const GIORNI_SETTIMANA = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

function AgendaAdmin({ tasks, onCreate, onEdit, onDelete, onStatus, pending }: {
  tasks: CSTask[];
  onCreate: (day: string) => void;
  onEdit: (task: CSTask) => void;
  onDelete: (task: CSTask) => void;
  onStatus: (id: string, status: string) => void;
  pending: boolean;
}) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [day, setDay] = useState("");
  const [view, setView] = useState("week");
  const [search, setSearch] = useState("");
  const [includeDone, setIncludeDone] = useState(false);
  const monthKey = format(month, "yyyy-MM");
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) });
  const offset = (getDay(month) + 6) % 7;
  const [anchor,setAnchor] = useState(today);
  const weekStart = startOfWeek(parseISO(anchor), {weekStartsOn:1});
  const first = format(weekStart,"yyyy-MM-dd");
  const last = format(addDays(weekStart,6),"yyyy-MM-dd");
  const weekly = view==="week" && !day;
  const showDay = (key:string) => {
    setAnchor(key);
    setMonth(startOfMonth(parseISO(key)));
    setDay(key);
    if(view!=="month")setView("week");
  };
  const shiftWeek = (delta:number) => {
    const next=addDays(weekStart,7*delta);
    setAnchor(format(next,"yyyy-MM-dd"));
    setMonth(startOfMonth(addDays(next,3)));
  };
  const needle = search.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu,"");
  const matches = tasks.filter(t => (includeDone || t.status !== "completed") &&
    (!needle || [t.title, t.description].join(" ").toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").includes(needle)));
  const counts = new Map<string, number>();
  for (const t of matches) {
    if (t.due_date) counts.set(t.due_date, (counts.get(t.due_date) ?? 0) + 1);
  }
  const groups = [
    { id: "next", label: "Prossime", rows: matches.filter(t => t.due_date && t.due_date >= today && t.status !== "completed") },
    { id: "week", label: "Settimana", rows: matches.filter(t=>t.due_date && t.due_date>=first && t.due_date<=last) },
    { id: "month", label: "Nel mese", rows: matches.filter(t => t.due_date?.startsWith(monthKey)) },
    { id: "late", label: "Scadute", rows: matches.filter(t => t.due_date && t.due_date < today && t.status !== "completed") },
    { id: "none", label: "Senza data", rows: matches.filter(t => !t.due_date) },
  ];
  const rows = view==="results" && !day ? matches : day ? matches.filter(t => t.due_date === day) : groups.find(g => g.id === view)!.rows;
  const changeMonth = (by: number) => {
    const target=addMonths(month,by);
    setMonth(target);
    setAnchor(format(target,"yyyy-MM")===today.slice(0,7)?today:format(target,"yyyy-MM-dd"));
    setDay("");
    setView("month");
  };
  const dateLabel = (iso: string) => format(parseISO(iso), "EEEE d MMMM yyyy", {locale:it});
  const weekDays=Array.from({length:7},(_,i)=>format(addDays(weekStart,i),"yyyy-MM-dd"));
  const peak=Math.max(1,...weekDays.map(key=>counts.get(key)??0));
  const monthly=view==="month";
  return <section aria-label="Agenda personale" className="overflow-hidden rounded-xl border bg-card">
    <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h2 className="sr-only">Le mie scadenze</h2>
        <div className="flex max-w-full items-center gap-1 overflow-x-auto">
          {groups.map(g=><button key={g.id} aria-pressed={!day && view===g.id} onClick={()=>{setView(g.id);setDay("");if(g.id==="next"||g.id==="late")setIncludeDone(false);if(g.id==="next"){setMonth(startOfMonth(new Date()));setAnchor(today)}}}
            className={cn("whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-medium hover:bg-muted",!day && view===g.id && "bg-[#19365a] text-white hover:bg-slate-800")}>
            {g.label} <span className={cn("ml-1 tabular-nums",g.id==="late" && (day || view!==g.id) && "text-rose-600")}>{g.rows.length}</span>
          </button>)}
        </div>
      <div className="ml-auto flex max-w-full flex-wrap items-center gap-3">
      <input type="search" aria-label="Cerca nelle scadenze" value={search} onChange={e=>{
          setSearch(e.target.value);
          if(e.target.value.trim() && !needle){setDay("");setView("results")}
          if(!e.target.value.trim() && view==="results")setView("month");
        }}
        placeholder="Cerca attività…" className="h-8 w-48 rounded-md border bg-background px-3 text-xs" />
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeDone}
        onChange={e=>{setIncludeDone(e.target.checked);if(!day && (view==="next"||view==="late"))setView("month")}}/>Mostra completate</label>
      <Button size="sm" onClick={()=>onCreate(day || (weekly ? (first<=today && today<=last ? today : first) : view==="none"?"":monthKey===today.slice(0,7)?today:""))}>Nuova attività</Button>
      </div>
    </div>
    <div className={cn("grid min-w-0 grid-cols-1",monthly && "lg:grid-cols-[minmax(300px,31%)_minmax(0,1fr)]")}>
      {monthly && <div className="border-b bg-muted/20 p-4 lg:border-b-0 lg:border-r">
        <div className="mb-3 flex items-center gap-1">
          <h3 aria-live="polite" className="mr-auto text-sm font-semibold capitalize">{format(month,"MMMM yyyy",{locale:it})}</h3>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={()=>showDay(today)}>Oggi</Button>
          <Button size="icon" variant="ghost" className="size-7" aria-label="Mese precedente" onClick={()=>changeMonth(-1)}><ChevronLeft className="size-4"/></Button>
          <Button size="icon" variant="ghost" className="size-7" aria-label="Mese successivo" onClick={()=>changeMonth(1)}><ChevronRight className="size-4"/></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
          {GIORNI_SETTIMANA.map(d=><span key={d} className="pb-1 font-medium text-muted-foreground">{d}</span>)}
          {days.map((d,i)=>{
            const key=format(d,"yyyy-MM-dd");
            const n=counts.get(key)??0;
            return <button key={key} style={i===0?{gridColumnStart:offset+1}:undefined} aria-current={key===today?"date":undefined}
              aria-pressed={day===key} aria-label={dateLabel(key)+", attività: "+n}
              onClick={()=>{if(day===key){setDay("");setView("month")}else showDay(key)}}
              className={cn("flex h-11 flex-col items-center justify-center rounded-md hover:bg-muted focus-visible:ring-2",
                n>0 && "bg-primary/5 font-semibold",key===today && "ring-1 ring-inset ring-primary",

                key===day && "bg-primary text-primary-foreground hover:bg-primary")}>
              {d.getDate()}<span className={cn("h-4 text-[10px]",day!==key && "text-primary")}>{n||""}</span>
            </button>;
          })}
        </div>
        <div className="mt-3 flex items-center justify-between border-t pt-3 text-xs">
          <span className="text-muted-foreground">Attività nel mese</span>
          <strong className="tabular-nums">{matches.filter(t=>t.due_date?.startsWith(monthKey)).length}</strong>
        </div>
      </div>}
      <div className="flex min-w-0 flex-col">
        {needle && <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
          <button className="text-primary" onClick={()=>{setDay("");setView("results")}}>Tutti i risultati ({matches.length})</button>
          <button onClick={()=>{setSearch("");if(view==="results")setView("month")}}>Azzera ricerca</button>
        </div>}
        {(weekly||day) && <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
          <Button size="icon" variant="ghost" className="size-7" aria-label={weekly?"Settimana precedente":"Giorno precedente"}
            onClick={()=>weekly?shiftWeek(-1):showDay(format(addDays(parseISO(day),-1),"yyyy-MM-dd"))}><ChevronLeft className="size-4"/></Button>
          <strong aria-live="polite" className="font-semibold">{weekly
            ? format(weekStart,first.slice(0,4)!==last.slice(0,4)?"d MMM yyyy":first.slice(0,7)===last.slice(0,7)?"d":"d MMM",{locale:it})+" – "+format(addDays(weekStart,6),"d MMMM yyyy",{locale:it})
            : dateLabel(day)}</strong>
          <Button size="icon" variant="ghost" className="size-7" aria-label={weekly?"Settimana successiva":"Giorno successivo"}
            onClick={()=>weekly?shiftWeek(1):showDay(format(addDays(parseISO(day),1),"yyyy-MM-dd"))}><ChevronRight className="size-4"/></Button>
          {!monthly && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={()=>showDay(today)}>Oggi</Button>}
          {day && !monthly && <button className="text-xs text-primary" onClick={()=>setDay("")}>Intera settimana</button>}
          {day && monthly && <button className="ml-auto text-xs text-primary" onClick={()=>setDay("")}>Intero mese</button>}
        </div>}
        {view==="week" && <div className="grid grid-cols-7 gap-1 px-2 pb-3 sm:gap-2 sm:px-4">
          {weekDays.map((key,i)=>{
            const n=counts.get(key)??0;
            const selected=key===day;
            const current=key===today;
            const overdue=key<today && matches.some(t=>t.due_date===key && t.status!=="completed");
            return <button key={key} aria-label={dateLabel(key)+", attività: "+n} aria-pressed={selected}
              aria-current={current?"date":undefined} onClick={()=>selected?setDay(""):showDay(key)}
              className={cn("min-w-0 rounded-lg border px-1 py-2 text-left transition-colors hover:border-primary sm:px-3",
                i>4 && "bg-muted/40",current && "border-blue-400 bg-blue-50 text-blue-900",
                selected && "border-[#19365a] bg-[#19365a] text-white")}>
              <span className="flex items-center justify-between text-[11px] font-medium">
                {GIORNI_SETTIMANA[i]}{current && <span className="hidden text-[10px] font-semibold sm:inline">OGGI</span>}
              </span>
              <span className="flex flex-col items-start justify-between gap-1 py-1 sm:flex-row sm:items-center">
                <span className="text-lg font-semibold tabular-nums">{Number(key.slice(-2))}</span>
                <span className={cn("text-xs tabular-nums",!n && "opacity-50",!!n && "font-semibold",!selected && n>0 && (overdue?"text-rose-700":"text-blue-700"))}>
                  {n || "—"}{n>0 && <span className="hidden font-normal xl:inline"> attività</span>}
                </span>
              </span>
              <span className={cn("block h-1 overflow-hidden rounded-full",selected?"bg-white/20":"bg-slate-200")}>
                <span className={cn("block h-full rounded-full",selected?"bg-white":overdue?"bg-rose-400":"bg-blue-500")} style={{width:(n/peak*100)+"%"}}/>
              </span>
            </button>;
          })}
        </div>}
        {rows.length ? <div key={[day,view,monthKey,first,needle].join("/")} className="max-h-[48vh] overflow-auto">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 bg-muted text-muted-foreground"><tr className="[&>th]:py-2 [&>th]:font-medium">
              <th className="w-24 pl-4 sm:w-32">Scadenza</th><th>Attività</th><th className="hidden w-24 sm:table-cell">Priorità</th><th className="w-20 sm:w-28">Stato</th><th className="w-10"><span className="sr-only">Azioni</span></th>
            </tr></thead>
            <tbody className="divide-y">{rows.map(t=>{
              const late=t.due_date && t.due_date<today && t.status!=="completed";
              const status=STATUS_CONFIG[t.status]??STATUS_CONFIG.open;
              return <tr key={t.id} className="hover:bg-muted/40">
                <td className={cn("pl-4 tabular-nums",late && "text-rose-600")}>{t.due_date?<button className="hover:underline" aria-label={"Mostra "+dateLabel(t.due_date)} onClick={()=>showDay(t.due_date!)}>{t.due_date===today?"Oggi":format(parseISO(t.due_date),"dd MMM yy",{locale:it})}</button>:"—"}</td>
                <td className="pr-3"><button className="block w-full truncate py-3 text-left text-[13px] font-medium hover:text-primary" title={t.title} onClick={()=>onEdit(t)}>{compactTitle(t.title)}</button></td>
                <td className={cn("hidden sm:table-cell",t.priority==="high" && "font-medium text-amber-700")}>{PRIORITY_CONFIG[t.priority]?.label??"—"}</td>
                <td><span className={cn("rounded px-1.5 py-1 text-[11px]",status.className)}>{status.label}</span></td>
                <td><DropdownMenu><DropdownMenuTrigger asChild><Button disabled={pending} size="icon" variant="ghost" className="size-7" aria-label={"Azioni "+t.title}><MoreHorizontal className="size-4"/></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={()=>onEdit(t)}>Modifica</DropdownMenuItem>
                    {Object.entries(STATUS_CONFIG).filter(([id])=>id!==t.status).map(([id,c])=><DropdownMenuItem key={id} onSelect={()=>onStatus(t.id,id)}>Segna come {c.label.toLowerCase()}</DropdownMenuItem>)}
                    <DropdownMenuSeparator/><DropdownMenuItem className="text-destructive" onSelect={()=>onDelete(t)}>Elimina</DropdownMenuItem>
                  </DropdownMenuContent></DropdownMenu></td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <div className="m-auto p-8 text-center text-sm text-muted-foreground">
          {needle?(matches.length?"Nessun risultato in questa vista.":"Nessun risultato per questa ricerca."):day?"Nessuna attività per questo giorno.":"Nessuna attività in questa vista."}
          {!day && view==="week" && !needle && <button className="mx-auto mt-2 block text-primary" onClick={()=>setView("next")}>Mostra le prossime scadenze</button>}
          {day && !needle && <button className="mx-auto mt-2 block text-primary" onClick={()=>onCreate(day)}>Aggiungi per questa data</button>}
        </div>}
        <div className="mt-auto flex justify-between border-t px-4 py-3 text-xs text-muted-foreground"><span>{rows.length} attività</span><Link className="text-primary hover:underline" to="/admin/attivita?tab=tutte">Apri gestione completa</Link></div>
      </div>
    </div>
  </section>;
}

function TaskTeamAdmin({
  tasks, profilesById, onCreateTask,
}: {
  tasks: CSTask[];
  profilesById: Map<string, { first_name: string | null; last_name: string | null }>;
  onCreateTask: () => void;
}) {
  const [filterUser, setFilterUser] = useState<string>("all");
  const today = startOfDay(new Date());

  // Distinct assignees from team tasks
  const teamMembers = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tasks) {
      if (!t.assigned_to || seen.has(t.assigned_to)) continue;
      const p = profilesById.get(t.assigned_to);
      const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ") || "Utente";
      seen.set(t.assigned_to, name);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [tasks, profilesById]);

  const filtered = useMemo(() => {
    if (filterUser === "all") return tasks;
    return tasks.filter((t) => t.assigned_to === filterUser);
  }, [tasks, filterUser]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" />Attività degli altri membri
            {filtered.length > 0 && <Badge variant="secondary" className="text-xs">{filtered.length}</Badge>}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={onCreateTask}
            >
              <Plus className="h-3 w-3" /> <span className="hidden sm:inline">Assegna task</span>
              <span className="sm:hidden">Nuovo</span>
            </Button>
            <Select value={filterUser} onValueChange={setFilterUser}>
              <SelectTrigger aria-label="Filtra per membro del team" className="h-8 w-[140px] text-xs"><SelectValue placeholder="Tutti" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i membri</SelectItem>
                {teamMembers.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {filtered.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <ClipboardCheck className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm mb-3">Nessuna attività aperta assegnata agli altri membri</p>
            <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={onCreateTask}>
              <Plus className="h-3 w-3" /> Assegna task al team
            </Button>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[400px] overflow-y-auto">
            {filtered.map((t) => {
              const cfg = PRIORITY_CONFIG[t.priority] ?? PRIORITY_CONFIG.medium;
              const stCfg = STATUS_CONFIG[t.status] ?? STATUS_CONFIG.open;
              const scaduta = t.due_date && isBefore(new Date(t.due_date), today) && !isToday(new Date(t.due_date));
              const assignee = t.assigned_to ? profilesById.get(t.assigned_to) : null;
              const assigneeName = [assignee?.first_name, assignee?.last_name].filter(Boolean).join(" ") || "Non assegnato";
              return (
                <div
                  key={t.id}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                    scaduta ? "border-red-200 bg-red-50/30 dark:border-red-900/30 dark:bg-red-950/10" : "hover:bg-muted/30"
                  )}
                >
                  <div className={cn("w-2 h-2 rounded-full shrink-0", cfg.dotClass)} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm break-words leading-relaxed">{t.title}</p>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Circle className="h-2.5 w-2.5" />{assigneeName}
                      </span>
                      <Badge variant="outline" className={cn("text-[9px] px-1 py-0", stCfg.className)}>{stCfg.label}</Badge>
                      {t.due_date && (
                        <span className={cn(
                          "text-xs",
                          scaduta ? "text-red-500 font-semibold"
                          : isToday(new Date(t.due_date)) ? "text-amber-600"
                          : "text-muted-foreground"
                        )}>
                          {isToday(new Date(t.due_date)) ? "Oggi" : format(new Date(t.due_date), "d MMM", { locale: it })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Pulse del team (riepilogo stato) ─────────────────────────────────────
/** Barra statistiche stato dei task del team — colpo d'occhio (come
 *  TeamTaskPulse di /azienda/attivita). Conta su TUTTI i task del team. */
function AttivitaDashboardTab() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // Dialog task: "new" (con prefill opzionale) oppure "edit" (task esistente).
  const [dialogState, setDialogState] = useState<
    | { mode: "new"; prefill?: { assignedTo?: string; dueDate?: string } }
    | { mode: "edit"; task: CSTask }
    | null
  >(null);
  // Task in attesa di conferma eliminazione.
  const [deletingTask, setDeletingTask] = useState<CSTask | null>(null);

  // Tutte le cs_tasks (verranno splittate in "mie" e "team")
  const { data: allTasks = [], isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: adminTasksQueryKey,
    queryFn: fetchAdminTasks,
    staleTime: 60_000,
  });

  // Profili dei membri del team super admin (per mappare assigned_to → nome)
  const assigneeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of allTasks) {
      if (t.assigned_to) ids.add(t.assigned_to);
    }
    return Array.from(ids);
  }, [allTasks]);

  const { data: profiles = [] } = useQuery({
    queryKey: ["admin-attivita-profiles", assigneeIds],
    queryFn: async () => {
      if (assigneeIds.length === 0) return [];
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name")
        .in("id", assigneeIds);
      if (error) throw error;
      return data ?? [];
    },
    enabled: assigneeIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const profilesById = useMemo(() => {
    const map = new Map<string, { first_name: string | null; last_name: string | null }>();
    for (const p of profiles) map.set(p.id, p);
    return map;
  }, [profiles]);

  // Split: mie · team-lista (aperte) · team-pulse (tutti gli stati)
  const myTasks = useMemo(() => allTasks.filter((t) => t.assigned_to === user?.id), [allTasks, user?.id]);
  const allTeamTasks = useMemo(() => allTasks.filter((t) => t.assigned_to && t.assigned_to !== user?.id), [allTasks, user?.id]);
  const teamTasks = useMemo(() => allTeamTasks.filter((t) => t.status !== "completed"), [allTeamTasks]);

  // Mutation: cambia stato (completa / in corso / da fare)
  const setStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const patch = adminTaskStatusPatch(status);
      const { error } = await supabase.from("cs_tasks" as never).update(patch as never).eq("id", id as never);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.status === "completed" ? "Attività completata" : "Stato aggiornato");
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
    },
    onError: (err: Error) => toast.error("Errore: " + err.message),
  });

  // Mutation: elimina task
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("cs_tasks" as never).delete().eq("id", id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Attività eliminata");
      setDeletingTask(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
    },
    onError: (err: Error) => toast.error("Errore: " + err.message),
  });



  // Caricamento → skeleton coerente con il layout (come /azienda/attivita)
  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 sm:gap-6">
          <div className="space-y-3 xl:order-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  // Errore → messaggio + Riprova (prima: schermo vuoto silenzioso)
  if (isError) {
    return (
      <Card className="border-red-200 dark:border-red-900/40">
        <CardContent className="py-12 text-center">
          <AlertCircle className="h-10 w-10 mx-auto mb-3 text-red-500/70" />
          <p className="text-sm font-medium mb-1">Impossibile caricare le attività</p>
          <p className="text-xs text-muted-foreground mb-4">Si è verificato un errore nel recupero dei task.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()} className="gap-1.5">
            <Loader2 className={cn("h-3.5 w-3.5", isRefetching && "animate-spin")} /> Riprova
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <AgendaAdmin tasks={myTasks} pending={setStatusMutation.isPending}
        onCreate={date=>setDialogState({mode:"new",prefill:{assignedTo:user?.id,dueDate:date||undefined}})}
        onEdit={task=>setDialogState({mode:"edit",task})} onDelete={setDeletingTask}
        onStatus={(id,status)=>setStatusMutation.mutate({id,status})}/>
      <section aria-label="Riepilogo degli altri membri del team">
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Altri membri del team · {teamTasks.length} aperte · {allTeamTasks.length-teamTasks.length} completate</summary>
          <p className="px-4 pb-2 text-xs text-muted-foreground">Questi conteggi escludono le tue attività e quelle senza responsabile.</p>
          <TaskTeamAdmin tasks={teamTasks} profilesById={profilesById} onCreateTask={()=>setDialogState({mode:"new"})}/>
        </details>
      </section>

      {/* Dialog Nuovo / Modifica Task — condiviso */}
      <NewTaskDialog
        open={!!dialogState}
        onOpenChange={(open) => { if (!open) setDialogState(null); }}
        prefill={dialogState?.mode === "new" ? dialogState.prefill : undefined}
        editTask={
          dialogState?.mode === "edit"
            ? {
                id: dialogState.task.id,
                title: dialogState.task.title,
                description: dialogState.task.description,
                type: (dialogState.task.task_type as TaskTypeValue | null) ?? undefined,
                priority: dialogState.task.priority as "low" | "medium" | "high",
                companyId: dialogState.task.company_id,
                assignedTo: dialogState.task.assigned_to,
                dueDate: dialogState.task.due_date ? dialogState.task.due_date.slice(0, 10) : null,
              }
            : undefined
        }
      />

      {/* Conferma eliminazione */}
      <AlertDialog open={!!deletingTask} onOpenChange={(o) => { if (!o) setDeletingTask(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare l'attività?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deletingTask?.title}» verrà eliminata definitivamente. L'azione non è reversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingTask && deleteMutation.mutate(deletingTask.id)}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Tab fallback (lazy load) ─────────────────────────────────────────────
function TabFallback() {
  return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

// ─── Wrapper principale con tabs ──────────────────────────────────────────
const AdminCrmTasks = lazy(() => import("./AdminCrmTasks"));

export default function AdminAttivita() {
  const { permissions } = useSuperAdminPermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const crm = permissions.super_admin;
  const requested = searchParams.get("tab");
  const activeTab = requested === "tutte" || requested === "dashboard" || requested === "oggi"
    ? requested : crm ? (requested === "regia" ? "regia" : "crm") : "oggi";

  if (!permissions.can_manage_companies) return <AccessDenied />;

  const handleTabChange = (value: string) => {
    const next = new URLSearchParams();
    next.set("tab", value);
    const company = searchParams.get("company");
    if (company && value === "tutte") next.set("company", company);
    setSearchParams(next);
  };

  const today=activeTab==="oggi" || activeTab==="crm";
  return (
    <div className="min-w-0 space-y-3">
      <Tabs value={today?"oggi":activeTab} onValueChange={handleTabChange}>
        <header className="flex min-w-0 items-center gap-4">
          <h1 className="hidden text-xl font-semibold tracking-tight md:block">Attività</h1>
          <TabsList aria-label="Area attività" className="flex h-auto min-w-0 justify-start gap-1 overflow-x-auto rounded-lg border bg-card p-1">
          {["oggi","tutte",...(crm?["regia"]:[]),"dashboard"].map(tab=>
            <TabsTrigger key={tab} value={tab} className="data-[state=active]:bg-slate-900 data-[state=active]:text-white">
              {{oggi:"Oggi",tutte:"Tutte le attività",regia:"Regia CRM",dashboard:"Calendario"}[tab]}
            </TabsTrigger>)}
          </TabsList>
          <span className="ml-auto hidden text-xs text-muted-foreground lg:block">{format(new Date(), "EEEE d MMMM yyyy", {locale:it})}</span>
        </header>
        {crm && <TabsContent value="regia" className="mt-3"><Suspense fallback={<TabFallback />}><AdminCrmTasks regia /></Suspense></TabsContent>}
        <TabsContent value="oggi" className="mt-3">
          {crm && <div className="mb-2 flex gap-1">
            <Button size="sm" variant={activeTab==="crm"?"secondary":"ghost"} onClick={()=>handleTabChange("crm")}>Le mie attività CRM</Button>
            <Button size="sm" variant={activeTab==="oggi"?"secondary":"ghost"} onClick={()=>handleTabChange("oggi")}>Scadenze del team</Button>
          </div>}
          {activeTab==="crm"?<Suspense fallback={<TabFallback />}><AdminCrmTasks regia={false}/></Suspense>:<TodayTasks/>}
        </TabsContent>
            <TabsContent value="dashboard" className="mt-3"><AttivitaDashboardTab /></TabsContent>
            <TabsContent value="tutte" className="mt-3"><Suspense fallback={<TabFallback />}><AdminCSTasks /></Suspense></TabsContent>
      </Tabs>
    </div>
  );
}
