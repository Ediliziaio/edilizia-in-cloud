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
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, ListChecks, Loader2, MoreHorizontal, Plus, Search, Sun, Users } from "lucide-react";
import { TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccantoPagina, ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { NewTaskDialog, type TaskTypeValue } from "@/components/admin/tasks/NewTaskDialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
const PRIORITY_CONFIG: Record<string, { label: string }> = {
  high: { label: "Alta" }, medium: { label: "Normale" }, low: { label: "Bassa" },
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
  const scegliVista = (id: string) => {
    setView(id); setDay("");
    if (id === "next" || id === "late") setIncludeDone(false);
    if (id === "next") { setMonth(startOfMonth(new Date())); setAnchor(today); }
  };
  return <section aria-label="Agenda personale" className="space-y-3">
    <h2 className="sr-only">Le mie scadenze</h2>
    <ComandiPagina nuovo={{ etichetta: "Nuova attività", breve: "Nuova", onClick: () => onCreate(day || (weekly ? (first<=today && today<=last ? today : first) : view==="none"?"":monthKey===today.slice(0,7)?today:"")) }} />
    <BarraElenco label="Cerca e scegli il periodo" destra={
      <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
        <VisteElenco label="Periodo" valore={day ? "" : view} onCambia={scegliVista} viste={groups.map(g => ({ id: g.id, nome: `${g.label} ${g.rows.length}` }))} />
      </div>
    }>
      <div className={RICERCA_ELENCO}>
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Cerca nelle scadenze" value={search} placeholder="Cerca attività…" className="h-8 pl-8 text-xs" onChange={e=>{
          setSearch(e.target.value);
          if(e.target.value.trim() && !needle){setDay("");setView("results")}
          if(!e.target.value.trim() && view==="results")setView("month");
        }} />
      </div>
      <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs"><input type="checkbox" checked={includeDone}
        onChange={e=>{setIncludeDone(e.target.checked);if(!day && (view==="next"||view==="late"))setView("month")}}/>Mostra completate</label>
    </BarraElenco>
    <div className="overflow-hidden rounded-xl border bg-card">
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
                n>0 && "bg-primary/5 font-semibold",key===today && "ring-1 ring-inset ring-orange-400",
                key===day && "bg-orange-50 ring-1 ring-inset ring-orange-300 hover:bg-orange-50 dark:bg-orange-500/15")}>
              {d.getDate()}<span className="h-4 text-[10px] text-primary">{n||""}</span>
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
                i>4 && "bg-muted/40",current && "border-orange-300",
                selected && "border-orange-400 bg-orange-50 ring-1 ring-orange-200 dark:bg-orange-500/15")}>
              <span className="flex items-center justify-between text-[11px] font-medium">
                {GIORNI_SETTIMANA[i]}{current && <span className="hidden text-[10px] font-semibold sm:inline">OGGI</span>}
              </span>
              <span className="flex flex-col items-start justify-between gap-1 py-1 sm:flex-row sm:items-center">
                <span className="text-base font-semibold tabular-nums">{Number(key.slice(-2))}</span>
                <span className={cn("text-xs tabular-nums",!n && "opacity-50",!!n && "font-semibold",n>0 && (overdue?"text-rose-700 dark:text-rose-300":"text-[color:var(--blu)] dark:text-sky-300"))}>
                  {n || "—"}{n>0 && <span className="hidden font-normal xl:inline"> attività</span>}
                </span>
              </span>
              <span className={cn("block h-1 overflow-hidden rounded-full","bg-slate-200 dark:bg-white/15")}>
                <span className={cn("block h-full rounded-full",overdue?"bg-rose-400":"bg-[color:var(--blu)] dark:bg-sky-400")} style={{width:(n/peak*100)+"%"}}/>
              </span>
            </button>;
          })}
        </div>}
        {rows.length ? <div key={[day,view,monthKey,first,needle].join("/")}>
          <table className="w-full table-fixed text-left text-[13px]">
            <thead className="border-y bg-muted/40 text-xs text-muted-foreground"><tr className="[&>th]:h-9 [&>th]:font-medium">
              <th className="w-24 pl-4 sm:w-32">Scadenza</th><th>Attività</th><th className="hidden w-24 sm:table-cell">Priorità</th><th className="w-20 sm:w-28">Stato</th><th className="w-10"><span className="sr-only">Azioni</span></th>
            </tr></thead>
            <tbody className="divide-y">{rows.map(t=>{
              const late=t.due_date && t.due_date<today && t.status!=="completed";
              const status=STATUS_CONFIG[t.status]??STATUS_CONFIG.open;
              return <tr key={t.id} className="hover:bg-muted/40">
                <td className={cn("pl-4 tabular-nums",late && "text-rose-600")}>{t.due_date?<button className="hover:underline" aria-label={"Mostra "+dateLabel(t.due_date)} onClick={()=>showDay(t.due_date!)}>{t.due_date===today?"Oggi":format(parseISO(t.due_date),"dd MMM yy",{locale:it})}</button>:"—"}</td>
                <td className="pr-3"><button className="block w-full truncate py-2 text-left text-[13px] font-medium hover:text-primary" title={t.title} onClick={()=>onEdit(t)}>{compactTitle(t.title)}</button></td>
                <td className={cn("hidden sm:table-cell",t.priority==="high" && "font-medium text-orange-700 dark:text-orange-300")}>{PRIORITY_CONFIG[t.priority]?.label??"—"}</td>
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
        <div className="mt-auto flex justify-between border-t px-4 py-2 text-xs text-muted-foreground"><span>{rows.length} attività</span><Link className="text-primary hover:underline" to="/admin/attivita?tab=tutte">Apri gestione completa</Link></div>
      </div>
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
    <div>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <TendinaBarra etichetta="Filtra per membro del team" valore={filterUser} onCambia={setFilterUser} className="max-sm:flex-1">
          <option value="all">Tutti i membri</option>
          {teamMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </TendinaBarra>
        <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "ml-auto")} onClick={onCreateTask}><Plus aria-hidden="true" />Assegna attività</Button>
      </div>
      {filtered.length === 0 ? (
        <p className="border-t px-4 py-6 text-center text-sm text-muted-foreground">Nessuna attività aperta assegnata agli altri membri</p>
      ) : (
        <Table aria-label="Attività degli altri membri" className="whitespace-nowrap border-t text-[13px] [&_td]:px-4 [&_td]:py-2 [&_th]:h-9 [&_th]:px-4 [&_th]:text-xs">
          <TableHeader>
            <TableRow><TableHead>Attività</TableHead><TableHead>Assegnata a</TableHead><TableHead>Scadenza</TableHead><TableHead>Priorità</TableHead><TableHead>Stato</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((t) => {
              const stato = STATUS_CONFIG[t.status] ?? STATUS_CONFIG.open;
              const scaduta = t.due_date && isBefore(new Date(t.due_date), today) && !isToday(new Date(t.due_date));
              const persona = t.assigned_to ? profilesById.get(t.assigned_to) : null;
              return (
                <TableRow key={t.id}>
                  <TableCell className="font-medium"><span className="block max-w-[32rem] truncate" title={t.title}>{compactTitle(t.title)}</span></TableCell>
                  <TableCell>{[persona?.first_name, persona?.last_name].filter(Boolean).join(" ") || "Non assegnato"}</TableCell>
                  <TableCell className={cn("tabular-nums", scaduta ? "font-medium text-red-600 dark:text-red-300" : "text-muted-foreground")}>
                    {!t.due_date ? "—" : isToday(new Date(t.due_date)) ? "Oggi" : format(new Date(t.due_date), "d MMM yyyy", { locale: it })}
                  </TableCell>
                  <TableCell className={t.priority === "high" ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>{PRIORITY_CONFIG[t.priority]?.label ?? "—"}</TableCell>
                  <TableCell><span className={cn("rounded px-1.5 py-1 text-[11px]", stato.className)}>{stato.label}</span></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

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
        <Skeleton className="h-[3.25rem] w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-11 w-full rounded-xl" />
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
        <details className="overflow-hidden rounded-xl border bg-card">
          <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">Altri membri del team · {teamTasks.length} aperte · {allTeamTasks.length-teamTasks.length} completate</summary>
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
    <PaginaAzienda
      titolo="Attività"
      icona={ListChecks}
      schede={{
        label: "Area attività",
        voci: [
          { id: "oggi", label: "Oggi", icon: Sun },
          { id: "tutte", label: "Tutte le attività", icon: ListChecks },
          ...(crm ? [{ id: "regia", label: "Regia CRM", icon: Users }] : []),
          { id: "dashboard", label: "Calendario", icon: CalendarDays },
        ],
        scelta: today ? "oggi" : activeTab,
        onCambia: handleTabChange,
      }}
    >
      {crm && <TabsContent value="regia" className="mt-0 space-y-3"><Suspense fallback={<TabFallback />}><AdminCrmTasks regia /></Suspense></TabsContent>}
      <TabsContent value="oggi" className="mt-0 space-y-3">
        {crm && (
          <AccantoPagina>
            <VisteElenco label="Attività di oggi" valore={activeTab} onCambia={handleTabChange} viste={[{ id: "crm", nome: "Le mie attività CRM" }, { id: "oggi", nome: "Scadenze del team" }]} />
          </AccantoPagina>
        )}
        {activeTab==="crm"?<Suspense fallback={<TabFallback />}><AdminCrmTasks regia={false}/></Suspense>:<TodayTasks/>}
      </TabsContent>
      <TabsContent value="dashboard" className="mt-0 space-y-3"><AttivitaDashboardTab /></TabsContent>
      <TabsContent value="tutte" className="mt-0 space-y-3"><Suspense fallback={<TabFallback />}><AdminCSTasks /></Suspense></TabsContent>
    </PaginaAzienda>
  );
}
