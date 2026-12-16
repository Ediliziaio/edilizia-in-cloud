import { UniformSelect } from "@/components/ui/uniform-select";
import { useAuth } from "@/contexts/AuthContext";
import { duplicateCandidates, planDraft, planRows } from "@/lib/attivita/adminQueue";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { compactTitle } from "@/lib/attivita/compactTitle";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Fragment, useCallback, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { adminTasksQueryKey, fetchAdminTasks, type AdminTask as CSTask } from "@/lib/adminTasks";
import { adminTaskStatusPatch, matchesAdminTaskStatus } from "@/lib/adminTaskState";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { queryKeys } from "@/lib/queryKeys";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus, CheckCircle, Clock, AlertCircle, RefreshCw, Search, X, Play, Undo2,
  Trash2, ArrowRight,
} from "lucide-react";
import { format, startOfDay, addDays, isToday, isTomorrow, isPast } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Link, useSearchParams } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { NewTaskDialog, getTaskTypeConfig, TASK_TYPES, useTaskAssignees } from "@/components/admin/tasks/NewTaskDialog";

type DateRangePreset = "all" | "overdue" | "today" | "tomorrow" | "week" | "nodate";
type GroupBy = "none" | "company" | "priority" | "duedate";

const columns=[["title","Titolo",246],["type","Tipo",88],["company","Azienda",135],["owner","Responsabile",132],["priority","Priorità",84],["due_date","Scadenza",128],["created_at","Creata",84],["status","Stato",120]] as const;
type Layout = {hidden:string[]; widths:Record<string,number>};
const defaults:Layout={hidden:["created_at"],widths:{}};
function loadLayout(key:string):Layout {
  try {
    const saved=JSON.parse(localStorage.getItem(key) || "null");
    if(!Array.isArray(saved?.hidden)) return defaults;
    const hidden:string[]=[], widths:Record<string,number>={};
    for(const [id,,base] of columns){
      if(id!=="title" && saved.hidden.includes(id)) hidden.push(id);
      const width=saved.widths?.[id];
      if(Number.isInteger(width) && width>=Math.max(70,base-40) && width<=base+260) widths[id]=width;
    }
    return {hidden,widths};
  } catch {return defaults}
}

export default function AdminCSTasks() {
  const {user}=useAuth();
  const storageKey="admin:tasks:columns:v1:"+user?.id;
  return <TeamTable key={storageKey} storageKey={storageKey}/>;
}

function TeamTable({storageKey}:{storageKey:string}) {
  const { permissions } = useSuperAdminPermissions();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const canManageTasks = permissions.can_manage_companies || permissions.can_manage_tickets;

  // Filters
  const [showNew, setShowNew] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>("active");
  const [unassignedOnly,setUnassignedOnly]=useState(false);
  const [filterPriority, setFilterPriority] = useState<string>("all");
  const [filterDate, setFilterDate] = useState<DateRangePreset>("all");
  const [searchParams, setSearchParams] = useSearchParams();
  const filterCompany = searchParams.get("company") || "all";
  const setFilterCompany = useCallback((value: string) => {
    setSearchParams(previous => { const next = new URLSearchParams(previous); if (value === "all") next.delete("company"); else next.set("company", value); return next; });
  }, [setSearchParams]);
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("none");

  // Bulk selection
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // ─── Queries ──────────────────────────────────────────────

  const { data: tasks = [], isLoading, isError, refetch } = useQuery({
    queryKey: adminTasksQueryKey,
    queryFn: fetchAdminTasks,
    enabled: canManageTasks,
    staleTime: 2 * 60 * 1000,
  });

  const { data: companies = [] } = useQuery({
    queryKey: queryKeys.csTasks.companies,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .eq("is_platform_admin_company", false)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: canManageTasks,
    staleTime: 5 * 60 * 1000,
  });

  const {data:people=[],isError:peopleError}=useTaskAssignees(canManageTasks);
  const [kind,setKind]=useState("all");
  const [queue,setQueue]=useState("all");
  const [sort,setSort]=useState({key:"due_date",dir:1});
  const [{hidden,widths},setLayout]=useState(()=>loadLayout(storageKey));
  const [localOnly,setLocalOnly]=useState(false);
  function saveLayout(layout:Layout){
    setLayout(layout);
    try {localStorage.setItem(storageKey,JSON.stringify(layout));setLocalOnly(false)}
    catch {setLocalOnly(true)}
  }
  const [assignee,setAssignee]=useState("all");
  const [plan,setPlan]=useState<{intent:string;rows:CSTask[];start:number}|null>(null);
  const [settings,setSettings]=useState(false);
  const [move,setMove]=useState<string[] | null>(null);
  const [date,setDate]=useState("");
  const duplicates=useMemo(()=>duplicateCandidates(tasks),[tasks]);
  const edit=useMutation({
    mutationFn:async ({ids,patch}:{ids:string[];patch:{due_date?:string|null;assigned_to?:string|null;priority?:string}})=>{
      if(!ids.length) throw new Error("Seleziona almeno una attività");
      const {data,error}=await supabase.from("cs_tasks").update({...patch,updated_at:new Date().toISOString()}).in("id",ids).select("id");
      if(error) throw error;
      if(data.length!==ids.length) throw new Error("Aggiornamento incompleto. Verifica le attività prima di riprovare.");
      return data.length;
    },
    onSuccess:n=>{setMove(null);setSelected(new Set());toast.success(n===1?"Attività aggiornata":n+" attività aggiornate")},
    onError:e=>toast.error(e.message),
    onSettled:async()=>{await Promise.all([queryKeys.csTasks.all,["admin-sidebar-badges"],["admin-attivita-tasks"]].map(queryKey=>queryClient.invalidateQueries({queryKey})))}
  });
  const schedule=(ids:string[],initial="")=>{setDate(initial);setMove(ids)};

  // ─── Mutations ────────────────────────────────────────────

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const updates = adminTaskStatusPatch(status);
      const { error } = await supabase
        .from("cs_tasks" as never)
        .update(updates as never)
        .eq("id", id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
      toast.success("Task aggiornato");
    },
    onError: (error) => toast.error(error.message || "Impossibile aggiornare"),
  });

  // Bulk: update status per N task in una volta
  const bulkUpdateStatus = useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: string }) => {
      const updates = adminTaskStatusPatch(status);
      const { error } = await supabase
        .from("cs_tasks" as never)
        .update(updates as never)
        .in("id" as never, ids as never);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
      toast.success(`${n} task aggiornati`);
      setSelected(new Set());
    },
    onError: (error) => toast.error(error.message || "Errore bulk"),
  });

  const bulkUpdatePriority = useMutation({
    mutationFn: async ({ ids, priority }: { ids: string[]; priority: string }) => {
      const { error } = await supabase
        .from("cs_tasks" as never)
        .update({ priority, updated_at: new Date().toISOString() } as never)
        .in("id" as never, ids as never);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
      toast.success(`Priorità aggiornata su ${n} attività`);
      setSelected(new Set());
    },
    onError: (error) => toast.error(error.message || "Errore bulk"),
  });

  const bulkDelete = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase
        .from("cs_tasks" as never)
        .delete()
        .in("id" as never, ids as never);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.csTasks.all });
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
      toast.success(`${n} task eliminati`);
      setSelected(new Set());
    },
    onError: (error) => toast.error(error.message || "Errore eliminazione"),
  });

  // ─── Helpers ──────────────────────────────────────────────

  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const isOverdue = useCallback((task: CSTask) =>
    task.status !== "completed" && !!task.due_date && task.due_date.slice(0, 10) < todayKey,
  [todayKey]);

  // Multi-filter client-side: search, priority, date range, company
  const matching=useMemo(()=>{
    const q=search.trim().toLowerCase();
    const cutoff=format(addDays(new Date(),-30),"yyyy-MM-dd");
    return tasks.filter(t=>{
      if(assignee!=="all" && t.assigned_to!==assignee) return false;
      if(filterCompany!=="all" && t.company_id!==filterCompany) return false;
      if(kind!=="all" && (t.task_type??"manual")!==kind) return false;
      if(queue==="duplicate" && !duplicates.has(t.id)) return false;
      if(queue==="old" && (!isOverdue(t) || !t.due_date || t.due_date>cutoff)) return false;
      if(queue==="urgent" && (!isOverdue(t)||t.priority!=="high")) return false;
      return !q || [t.title,t.description,companyMap.get(t.company_id??"")].join(" ").toLowerCase().includes(q);
    });
  },[tasks,search,kind,queue,duplicates,isOverdue,companyMap,filterCompany,assignee]);

  const visibleTasks = useMemo(() => {
    const start = startOfDay(new Date());
    const endWeek = addDays(start, 7);
    return matching.filter((t) => {
      if (unassignedOnly && (t.assigned_to || t.status==="completed")) return false;
      if (!matchesAdminTaskStatus(t.status, filterStatus)) return false;
      if (filterPriority !== "all" && t.priority !== filterPriority) return false;

      // Date range
      if (filterDate === "overdue" && !isOverdue(t)) return false;
      if (filterDate === "today" && (!t.due_date || !isToday(new Date(t.due_date)))) return false;
      if (filterDate === "tomorrow" && (!t.due_date || !isTomorrow(new Date(t.due_date)))) return false;
      if (filterDate === "week") {
        if (!t.due_date) return false;
        const d = new Date(t.due_date);
        if (d < start || d > endWeek) return false;
      }
      if (filterDate === "nodate" && t.due_date) return false;
      return true;
    }).sort((a,b)=>{
      const value=(t:CSTask)=>{
        switch(sort.key){
          case "title":return compactTitle(t.title);
          case "company":return companyMap.get(t.company_id??"")??"";
          case "priority":return t.priority==="high"?"1":t.priority==="medium"?"2":"3";
          case "created_at":return t.created_at;
          default:return t.due_date??"";
        }
      };
      const x=value(a), y=value(b);
      return x && y ? sort.dir*x.localeCompare(y,"it",{sensitivity:"base"}) : Number(!x)-Number(!y);
    });
  }, [matching,sort,unassignedOnly, filterStatus, filterPriority, filterDate, companyMap, isOverdue]);

  const taskStats = useMemo(() => {
    const open = matching.filter((t) => t.status === "open").length;
    const inProgress = matching.filter((t) => t.status === "in_progress").length;
    const urgent = matching.filter((t) => t.priority === "high" && t.status !== "completed").length;
    const overdue = matching.filter(isOverdue).length;
    const dueToday = matching.filter((t) => t.due_date && isToday(new Date(t.due_date)) && t.status !== "completed").length;
    const unassigned = matching.filter((t) => !t.assigned_to && t.status !== "completed").length;
    return { open, inProgress, urgent, overdue, dueToday, unassigned };
  }, [matching, isOverdue]);

  // Evita azioni collettive su righe nascoste dopo un cambio filtro.
  const selectionScope = JSON.stringify([assignee,kind,queue,visibleTasks.map(t=>t.id).sort(),unassignedOnly, filterStatus, filterPriority, filterDate, filterCompany, search]);
  const [previousSelectionScope, setPreviousSelectionScope] = useState(selectionScope);
  if (previousSelectionScope !== selectionScope) {
    setPreviousSelectionScope(selectionScope);
    setSelected(new Set());
  }

  // Group tasks by selected key
  const groupedTasks = useMemo(() => {
    if (groupBy === "none") return [{ key: "", label: "", tasks: visibleTasks }];
    const groups = new Map<string, CSTask[]>();
    for (const t of visibleTasks) {
      let key = "";
      if (groupBy === "company") key = companyMap.get(t.company_id ?? "") ?? "—";
      else if (groupBy === "priority") key = t.priority ?? "medium";
      else if (groupBy === "duedate") {
        if (!t.due_date) key = "Senza scadenza";
        else if (isToday(new Date(t.due_date))) key = "Oggi";
        else if (isTomorrow(new Date(t.due_date))) key = "Domani";
        else if (isPast(new Date(t.due_date)) && t.status !== "completed") key = "Scaduti";
        else key = format(new Date(t.due_date), "EEEE dd MMM", { locale: it });
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    }
    return Array.from(groups.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, tasks]) => ({ key, label: key, tasks }));
  }, [visibleTasks, groupBy, companyMap]);

  // Selection helpers
  const allVisibleSelected = visibleTasks.length > 0 && visibleTasks.every(t => selected.has(t.id));
  const someSelected = visibleTasks.some(t => selected.has(t.id)) && !allVisibleSelected;
  const hasActiveFilters = assignee!=="all" || kind!=="all" || queue!=="all" || unassignedOnly || filterStatus !== "active" || groupBy !== "none" || filterPriority !== "all" || filterCompany !== "all"
    || filterDate !== "all" || search.trim() !== "";

  const toggleAll = () => {
    const next = new Set(selected);
    if (allVisibleSelected) visibleTasks.forEach(t => next.delete(t.id));
    else visibleTasks.forEach(t => next.add(t.id));
    setSelected(next);
  };
  const toggleOne = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  // UI helpers
  const priorityBadge = (p: string) => {
    if (p === "high") return <Badge variant="destructive" className="text-xs">Alta</Badge>;
    if (p === "low") return <Badge variant="outline" className="text-xs">Bassa</Badge>;
    return <Badge variant="secondary" className="text-xs">Media</Badge>;
  };
  const statusIcon = (s: string) => {
    if (s === "completed") return <CheckCircle className="h-4 w-4 text-green-600" />;
    if (s === "in_progress") return <Clock className="h-4 w-4 text-amber-600" />;
    return <AlertCircle className="h-4 w-4 text-blue-600" />;
  };

  const [detailId,setDetailId] = useState<string | null>(null);
  const detail = visibleTasks.find(t=>t.id===detailId);
  const owner=(t:CSTask)=><UniformSelect aria-label={"Responsabile · "+t.title} disabled={peopleError||edit.isPending} className="w-full truncate bg-transparent py-1 text-xs" title={people.find(p=>p.id===t.assigned_to)?.email??undefined} value={t.assigned_to??""} onChange={e=>edit.mutate({ids:[t.id],patch:{assigned_to:e.target.value||null}})}>
    <option value="">Non assegnata</option>
    {t.assigned_to&&!people.some(p=>p.id===t.assigned_to)&&<option value={t.assigned_to}>Assegnata</option>}
    {people.map(p=><option key={p.id} value={p.id}>{[p.first_name,p.last_name].filter(Boolean).join(" ")||p.email}</option>)}
  </UniformSelect>;
  const priority=(t:CSTask)=><UniformSelect aria-label={"Priorità · "+t.title} disabled={edit.isPending} className={cn("w-full bg-transparent py-1 text-xs",t.priority==="high"&&"text-rose-700")} value={t.priority} onChange={e=>edit.mutate({ids:[t.id],patch:{priority:e.target.value}})}>
    <option value="high">Alta</option><option value="medium">Media</option><option value="low">Bassa</option>
  </UniformSelect>;
  const status=(t:CSTask)=><UniformSelect aria-label={"Stato · "+t.title} disabled={updateStatus.isPending} className="w-full bg-transparent py-1 text-xs" value={t.status} onChange={e=>updateStatus.mutate({id:t.id,status:e.target.value})}>
    <option value="open">Da fare</option><option value="in_progress">In corso</option><option value="completed">Completata</option>
  </UniformSelect>;
  const shown=columns.filter(([key])=>!hidden.includes(key));
  const scope=visibleTasks.filter(t=>!selected.size||selected.has(t.id));
  const advise=(intent:string)=>{
    const rows=intent.includes("arretrati")?scope.filter(isOverdue):intent.includes("duplicati")?scope.filter(t=>duplicates.has(t.id)):scope;
    if(!rows.some(t=>t.status!=="completed")) return toast.info("Nessuna attività aperta corrispondente nei risultati.");
    setPlan({intent,rows:planRows(rows),start:0});
  };
  if (!canManageTasks) return <AccessDenied />;

  return (
    <div className="space-y-2">
      {permissions.super_admin && plan && <Dialog open onOpenChange={open=>{if(!open)setPlan(null)}}>
        <DialogContent>
          <DialogTitle>{plan.intent}</DialogTitle>
          <DialogDescription>Attività {plan.start+1}–{Math.min(plan.start+20,plan.rows.length)} di {plan.rows.length} · La bozza include titolo, priorità e scadenza. Potrai modificarla prima di inviarla.</DialogDescription>
          <ol start={plan.start+1} className="max-h-[45vh] list-inside list-decimal divide-y overflow-auto text-sm">
            {plan.rows.slice(plan.start,plan.start+20).map(t=><li key={t.id} className="py-2 break-words">{compactTitle(t.title).slice(0,110)} <span className="text-xs text-muted-foreground">· {t.priority==="high"?"Alta":t.priority==="low"?"Bassa":"Media"} · {t.due_date||"Senza data"}</span></li>)}
          </ol>
          <div className="flex flex-wrap gap-2">
            {plan.rows.length>20 && <><Button variant="outline" size="sm" disabled={!plan.start} onClick={()=>setPlan({...plan,start:plan.start-20})}>Precedenti</Button>
            <Button variant="outline" size="sm" disabled={plan.start+20>=plan.rows.length} onClick={()=>setPlan({...plan,start:plan.start+20})}>Successive</Button></>}
            <Button size="sm" className="ml-auto" onClick={()=>{
              const draft=planDraft(plan.intent,plan.rows.slice(plan.start,plan.start+20),todayKey);
              setPlan(null);
              window.dispatchEvent(new CustomEvent("silvio:open-chat",{detail:{draft}}));
            }}>Apri bozza in Silvio</Button>
          </div>
        </DialogContent>
      </Dialog>}
      <Sheet open={!!detail} onOpenChange={open=>{if(!open)setDetailId(null)}}>
        <SheetContent className="overflow-y-auto break-words">
          <SheetTitle className="pr-6">{detail?.title}</SheetTitle>
          <SheetDescription className="mt-4 whitespace-pre-wrap">{detail?.description || "Nessuna descrizione"}</SheetDescription>
          {detail && <div className="mt-6 grid gap-3 text-sm">
            <p>{companyMap.get(detail.company_id??"") || (!detail.company_id||detail.company_id===PLATFORM_ADMIN_COMPANY_ID?"Attività interna":"Azienda non disponibile")} · {getTaskTypeConfig(detail.task_type??"manual").label}</p>
            <p>Creata il {format(new Date(detail.created_at),"dd/MM/yyyy")}</p>
            <Button variant="outline" onClick={()=>schedule([detail.id],detail.due_date??"")}>{detail.due_date?"Scadenza "+format(new Date(detail.due_date),"dd/MM/yyyy"):"Imposta scadenza"}</Button>
            {owner(detail)}{priority(detail)}{status(detail)}
          </div>}
        </SheetContent>
      </Sheet>
      <Dialog open={!!move} onOpenChange={open=>{if(!open&&!edit.isPending)setMove(null)}}>
        <DialogContent>
          <DialogTitle>Riprogramma attività</DialogTitle>
          <DialogDescription>La nuova data sarà applicata a {move?.length} attività. Lo stato resterà invariato.</DialogDescription>
          <div className="max-h-40 overflow-auto text-sm">{tasks.filter(t=>move?.includes(t.id)).map(t=><p key={t.id}>{compactTitle(t.title)} · {t.due_date||"Senza data"}</p>)}</div>
          <Input type="date" aria-label="Nuova scadenza" value={date} onChange={event=>setDate(event.target.value)}/>
          <Button disabled={!date || edit.isPending} onClick={()=>move && edit.mutate({ids:move,patch:{due_date:date}})}>Conferma scadenza</Button>
        </DialogContent>
      </Dialog>
      <NewTaskDialog open={showNew} onOpenChange={setShowNew} />

      {isLoading ? <Skeleton className="h-10 w-full"/> : !isError && (
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border bg-card p-1">
        <KpiCard
          label="Da fare"
          value={taskStats.open}
          accent="bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
          active={filterStatus === "open"}
          onClick={() => setFilterStatus(filterStatus === "open" ? "all" : "open")}
        />
        <KpiCard
          label="In lavorazione"
          value={taskStats.inProgress}
          accent="bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
          active={filterStatus === "in_progress"}
          onClick={() => setFilterStatus(filterStatus === "in_progress" ? "all" : "in_progress")}
        />
        <KpiCard
          label="Alta priorità"
          value={taskStats.urgent}
          accent={filterPriority === "high"
            ? "bg-rose-200 text-rose-800 dark:bg-rose-900 dark:text-rose-200"
            : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"}
          active={filterPriority === "high"}
          onClick={() => setFilterPriority(filterPriority === "high" ? "all" : "high")}
        />
        <KpiCard
          label="In scadenza oggi"
          value={taskStats.dueToday}
          accent="bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"
          active={filterDate === "today"}
          onClick={() => setFilterDate(filterDate === "today" ? "all" : "today")}
        />
        <KpiCard
          label="Scadute"
          value={taskStats.overdue}
          accent={taskStats.overdue > 0
            ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
            : "bg-muted text-muted-foreground"}
          active={filterDate === "overdue"}
          onClick={() => setFilterDate(filterDate === "overdue" ? "all" : "overdue")}
        />
        <KpiCard
          label="Senza responsabile"
          value={taskStats.unassigned}
          active={unassignedOnly}
          onClick={()=>{setAssignee("all");setFilterStatus("active");setUnassignedOnly(!unassignedOnly)}}
          accent="bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300"
        />
        <Button size="sm" className="ml-auto shrink-0" onClick={()=>setShowNew(true)}>Nuova attività</Button>
      </div>)}

      {/* Filters toolbar */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Cerca titolo, descrizione, azienda…"
              className="pl-9 h-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                onClick={() => setSearch("")}
                aria-label="Pulisci ricerca"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Select value={filterStatus} onValueChange={value=>{setFilterStatus(value);if(value==="completed")setUnassignedOnly(false)}}>
            <SelectTrigger className="w-[120px] h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti gli stati</SelectItem>
              <SelectItem value="active">Aperte</SelectItem>
              <SelectItem value="open">Da fare</SelectItem>
              <SelectItem value="in_progress">In Corso</SelectItem>
              <SelectItem value="completed">Completati</SelectItem>
            </SelectContent>
          </Select>
          <UniformSelect aria-label="Categoria" className="h-9 rounded-md border bg-background px-2 text-sm" value={kind} onChange={e=>setKind(e.target.value)}>
            <option value="all">Tutte le categorie</option>{TASK_TYPES.map(t=><option key={t.value} value={t.value}>{t.value==="support"?"Assistenza":t.label}</option>)}
          </UniformSelect>
          <UniformSelect aria-label="Verifiche" className="h-9 rounded-md border bg-background px-2 text-sm" value={queue} onChange={e=>setQueue(e.target.value)}>
            <option value="all">Tutte le verifiche</option><option value="urgent">Scadute urgenti</option><option value="old">Scadute da 30+ giorni</option><option value="duplicate">Possibili duplicati</option>
          </UniformSelect>
          <Button variant="outline" size="sm" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}>Filtri e colonne</Button>
          {permissions.super_admin && <UniformSelect aria-label="Chiedi a Silvio" className="h-9 rounded-md border bg-background px-2 text-sm text-primary" value="" disabled={!scope.some(t=>t.status!=="completed")} onChange={e=>advise(e.target.value)}>
            <option value="" disabled>Silvio AI</option>{["Organizza la giornata","Chi devo richiamare?","Verifica possibili duplicati","Pianifica il recupero degli arretrati","Quali attività potrebbero essere superate?"].map(q=><option key={q}>{q}</option>)}
          </UniformSelect>}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => {
              setAssignee("all");setKind("all");setQueue("all");setUnassignedOnly(false); setFilterStatus("active"); setGroupBy("none"); setFilterPriority("all"); setFilterCompany("all"); setFilterDate("all"); setSearch("");
            }}>
              <X className="h-3.5 w-3.5 mr-1" /> Azzera filtri
            </Button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {visibleTasks.length === tasks.length
              ? `${tasks.length} attività`
              : `${visibleTasks.length}/${tasks.length} attività`}
          </span>
        </div>

        {settings && <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
          <div className="flex flex-wrap gap-2">
          <UniformSelect aria-label="Filtra per responsabile" className="h-9 max-w-48 rounded-md border bg-background px-2 text-sm" value={assignee} onChange={e=>{setAssignee(e.target.value);setUnassignedOnly(false)}}>
            <option value="all">Tutti i responsabili</option>
            {people.map(p=><option key={p.id} value={p.id}>{[p.first_name,p.last_name].filter(Boolean).join(" ")||p.email}</option>)}
          </UniformSelect>
          <Select value={filterPriority} onValueChange={setFilterPriority}>
            <SelectTrigger className="w-[120px] h-9"><SelectValue placeholder="Priorità" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Ogni priorità</SelectItem>
              <SelectItem value="high">Alta</SelectItem>
              <SelectItem value="medium">Media</SelectItem>
              <SelectItem value="low">Bassa</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterDate} onValueChange={(v) => setFilterDate(v as DateRangePreset)}>
            <SelectTrigger className="w-[160px] h-9"><SelectValue placeholder="Scadenza" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Ogni scadenza</SelectItem>
              <SelectItem value="overdue">Scaduti</SelectItem>
              <SelectItem value="today">Oggi</SelectItem>
              <SelectItem value="tomorrow">Domani</SelectItem>
              <SelectItem value="week">Entro 7 giorni</SelectItem>
              <SelectItem value="nodate">Senza scadenza</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterCompany} onValueChange={setFilterCompany}>
            <SelectTrigger className="w-[180px] h-9"><SelectValue placeholder="Azienda" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutte le aziende</SelectItem>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
            <SelectTrigger className="w-[130px] h-9"><SelectValue placeholder="Raggruppa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Raggruppa</SelectItem>
              <SelectItem value="company">Per azienda</SelectItem>
              <SelectItem value="priority">Per priorità</SelectItem>
              <SelectItem value="duedate">Per scadenza</SelectItem>
            </SelectContent>
          </Select>
          </div>
          {!isMobile && <div className="flex flex-wrap gap-3 text-xs">{columns.map(([key,label,width])=><div key={key} className="flex items-center gap-1"><label className="flex items-center gap-1">
            <input type="checkbox" checked={!hidden.includes(key)} disabled={key==="title"} onChange={e=>saveLayout({widths,hidden:e.target.checked?hidden.filter(x=>x!==key):[...hidden,key]})}/>{label}</label>
            <input type="range" className="w-14" aria-label={"Larghezza "+label} min={Math.max(70,width-40)} max={width+260} value={widths[key]??width} onChange={e=>saveLayout({hidden,widths:{...widths,[key]:Number(e.target.value)}})}/>
          </div>)}
          <Button size="sm" variant="ghost" onClick={()=>saveLayout(defaults)}>Ripristina colonne</Button>
          <span className="self-center text-muted-foreground">{localOnly?"Preferenze temporanee · memoria locale non disponibile":"Preferenze su questo dispositivo"}</span></div>}
        </div>}
        {queue==="duplicate" && <p className="text-xs text-muted-foreground">Da verificare · stesso titolo, azienda, tipo, responsabile e data. Nessuna eliminazione automatica.</p>}
        {peopleError && <p role="alert">Responsabili non disponibili. Riprova più tardi.</p>}
        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="flex items-center justify-between bg-primary/5 border border-primary/20 rounded-lg px-3 py-2 gap-2 flex-wrap">
            <span className="text-sm font-medium">
              {selected.size} attività selezionat{selected.size === 1 ? "a" : "e"}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={()=>schedule([...selected])}>Riprogramma</Button>
              <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "in_progress" })} disabled={bulkUpdateStatus.isPending}>
                <Play className="h-3 w-3 mr-1" /> Avvia
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "completed" })} disabled={bulkUpdateStatus.isPending}>
                <CheckCircle className="h-3 w-3 mr-1" /> Completa
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "open" })} disabled={bulkUpdateStatus.isPending}>
                <Undo2 className="h-3 w-3 mr-1" /> Riapri
              </Button>
              <Select onValueChange={(v) => bulkUpdatePriority.mutate({ ids: Array.from(selected), priority: v })}>
                <SelectTrigger className="h-8 w-[140px] text-xs"><SelectValue placeholder="Priorità…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">Alta</SelectItem>
                  <SelectItem value="medium">Media</SelectItem>
                  <SelectItem value="low">Bassa</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => {if(window.confirm("Eliminare le "+selected.size+" attività selezionate?"))bulkDelete.mutate(Array.from(selected))}} disabled={bulkDelete.isPending}>
                <Trash2 className="h-3 w-3 mr-1" /> Elimina
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Deseleziona
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Content */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-2">
              {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : isError ? (
            <div className="text-center py-10 space-y-2">
              <AlertCircle className="h-8 w-8 mx-auto text-destructive" />
              <p className="text-muted-foreground text-sm">Errore nel caricamento dei task.</p>
              <button onClick={() => refetch()} className="text-primary text-sm underline inline-flex items-center gap-1">
                <RefreshCw className="h-3 w-3" /> Riprova
              </button>
            </div>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <CheckCircle className="h-9 w-9 text-muted-foreground" />
              <div>
                <p className="font-medium">Nessuna attività trovata</p>
                <p className="text-sm text-muted-foreground">Crea un follow-up CS o cambia filtro.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setShowNew(true)}>
                <Plus className="h-4 w-4 mr-2" /> Nuova attività
              </Button>
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <AlertCircle className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Nessuna attività corrisponde ai filtri.</p>
            </div>
          ) : isMobile ? (
            <div className="divide-y">
              {groupedTasks.map((group) => (
                <div key={group.key}>
                  {group.label && (
                    <div className="px-3 py-2 bg-muted/30 text-xs font-medium text-muted-foreground">
                      {group.label} · {group.tasks.length}
                    </div>
                  )}
                  {group.tasks.map((task) => (
                    <MobileRow
                      key={task.id}
                      task={task}
                      selected={selected.has(task.id)}
                      onToggleSelect={() => toggleOne(task.id)}
                      companyName={companyMap.get(task.company_id ?? "")}
                      statusIcon={statusIcon(task.status)}
                      priorityBadge={priorityBadge(task.priority)}
                      isOverdue={isOverdue(task)}
                      updating={updateStatus.isPending}
                      onStatus={(s) => updateStatus.mutate({ id: task.id, status: s })}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <Table wrapperClassName="max-h-[65vh]" style={{minWidth:shown.reduce((sum,[key,,w])=>sum+(widths[key]??w),40)}} className="table-fixed text-xs [&_td]:whitespace-nowrap [&_td]:px-2 [&_td]:py-1 [&_th]:h-9 [&_th]:px-2">
              <TableHeader className="sticky top-0 z-10 bg-muted">
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allVisibleSelected ? true : someSelected ? "indeterminate" : false}
                      onCheckedChange={toggleAll}
                    />
                  </TableHead>

                  {shown.map(([key,label,width])=><TableHead key={key} style={{width:widths[key]??width}} aria-sort={sort.key===key?(sort.dir===1?"ascending":"descending"):undefined}>
                    {["title","company","priority","due_date","created_at"].includes(key)?<button onClick={()=>setSort({key,dir:sort.key===key?-sort.dir:1})}>{label}{sort.key===key?(sort.dir===1?" ↑":" ↓"):""}</button>:label}
                  </TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedTasks.map((group) => (
                  <Fragment key={`group-${group.key || "_default"}`}>
                    {group.label && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={shown.length+1} className="py-2 text-xs font-medium text-muted-foreground">
                          {group.label} · {group.tasks.length}
                        </TableCell>
                      </TableRow>
                    )}
                    {group.tasks.map((task) => (
                      <TableRow
                        key={task.id}
                        className={cn(
                          selected.has(task.id) && "bg-muted/40",
                          "hover:bg-muted/50",
                        )}
                      >
                        <TableCell>
                          <Checkbox
                            aria-label={`Seleziona ${task.title}`} checked={selected.has(task.id)}
                            onCheckedChange={() => toggleOne(task.id)}
                          />
                        </TableCell>
                        <TableCell>
                          <button className="block w-full truncate text-left font-medium hover:text-primary hover:underline" title={task.title} onClick={()=>setDetailId(task.id)}>{compactTitle(task.title)}</button>
                        </TableCell>
                        {!hidden.includes("type")&&<TableCell className="truncate">{getTaskTypeConfig(task.task_type??"manual").label}</TableCell>}
                        {!hidden.includes("company")&&<TableCell className="truncate">{task.company_id && companyMap.has(task.company_id)?<Link className="text-primary hover:underline" to={`/admin/aziende/${task.company_id}`}>{companyMap.get(task.company_id)}</Link>:<span className="text-muted-foreground">{!task.company_id||task.company_id===PLATFORM_ADMIN_COMPANY_ID?"Attività interna":"Azienda non disponibile"}</span>}</TableCell>}
                        {!hidden.includes("owner")&&<TableCell>{owner(task)}</TableCell>}
                        {!hidden.includes("priority")&&<TableCell>{priority(task)}</TableCell>}
                        {!hidden.includes("due_date")&&<TableCell><button className={cn("py-1 hover:underline",isOverdue(task)&&"text-destructive")} aria-label={"Scadenza · "+task.title} onClick={()=>schedule([task.id],task.due_date??"")}>{task.due_date?format(new Date(task.due_date),"dd/MM/yy"):"Imposta"}{isOverdue(task)?" · Scaduta":""}</button></TableCell>}
                        {!hidden.includes("created_at")&&<TableCell>{format(new Date(task.created_at),"dd/MM/yy")}</TableCell>}
                        {!hidden.includes("status")&&<TableCell>{status(task)}</TableCell>}
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================================
// Subcomponents
// ============================================================================

function KpiCard({
  label, value, accent, active, onClick,
}: {
  label: string;
  value: number;

  accent: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button type="button" aria-label={label+" "+value} aria-pressed={active} onClick={onClick}
      className={cn("flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs hover:bg-muted", active && "bg-primary/10 text-primary ring-1 ring-inset ring-primary/30")}>
      {label}<span className={cn("rounded px-1.5 font-semibold tabular-nums",accent)}>{value}</span>
    </button>
  );
}

function MobileRow({
  task, selected, onToggleSelect, companyName, statusIcon, priorityBadge,
  isOverdue: overdue, updating, onStatus,
}: {
  task: CSTask;
  selected: boolean;
  onToggleSelect: () => void;
  companyName?: string;
  statusIcon: React.ReactNode;
  priorityBadge: React.ReactNode;
  isOverdue: boolean;
  updating: boolean;
  onStatus: (s: string) => void;
}) {
  return (
    <div className={cn("p-3 space-y-2", selected && "bg-muted/40", overdue && "bg-red-50/30 dark:bg-red-950/10")}>
      <div className="flex items-start gap-2">
        <Checkbox checked={selected} onCheckedChange={onToggleSelect} />
        <span className="mt-0.5">{statusIcon}</span>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm">{task.title}</p>
          {task.description && <p className="text-xs text-muted-foreground truncate">{task.description}</p>}
        </div>
        {priorityBadge}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground pl-10">
        {task.company_id && companyName ? <Link to={`/admin/aziende/${task.company_id}`} className="text-primary hover:underline">
          {companyName}
        </Link> : <span>{!task.company_id || task.company_id === PLATFORM_ADMIN_COMPANY_ID ? "Attività interna" : "Azienda non disponibile"}</span>}
        <span className={overdue ? "text-destructive font-medium" : ""}>
          {task.due_date ? format(new Date(task.due_date), "dd/MM/yy") : ""}
        </span>
      </div>
      {overdue && (
        <div className="pl-10">
          <Badge variant="destructive" className="text-xs">Scaduto</Badge>
        </div>
      )}
      <div className="pl-10 flex gap-1">
        {task.status === "open" && (
          <Button variant="outline" size="sm" className="h-7 text-xs" disabled={updating} onClick={() => onStatus("in_progress")}>
            <Play className="h-3 w-3 mr-1" /> Inizia
          </Button>
        )}
        {task.status === "in_progress" && (
          <Button variant="outline" size="sm" className="h-7 text-xs" disabled={updating} onClick={() => onStatus("completed")}>
            <ArrowRight className="h-3 w-3 mr-1" /> Completa
          </Button>
        )}
        {task.status === "completed" && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={updating} onClick={() => onStatus("open")}>
            Riapri
          </Button>
        )}
      </div>
    </div>
  );
}
