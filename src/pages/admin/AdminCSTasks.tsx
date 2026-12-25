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
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertCircle, CheckCircle, SlidersHorizontal } from "lucide-react";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { format, startOfDay, addDays, isToday, isTomorrow, isPast } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Link, useSearchParams } from "react-router-dom";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { scadutaDa } from "@/lib/admin/followUpDate";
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
  const confirm = useConfirm();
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
      toast.success("Attività aggiornata");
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
      toast.success(n === 1 ? "Attività aggiornata" : `${n} attività aggiornate`);
      setSelected(new Set());
    },
    onError: (error) => toast.error(error.message || "Operazione non riuscita"),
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
    onError: (error) => toast.error(error.message || "Operazione non riuscita"),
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
      toast.success(n === 1 ? "Attività eliminata" : `${n} attività eliminate`);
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

  const [detailId,setDetailId] = useState<string | null>(null);
  const detail = visibleTasks.find(t=>t.id===detailId);
  const owner=(t:CSTask)=><select aria-label={"Responsabile · "+t.title} disabled={peopleError||edit.isPending} className="w-full truncate bg-transparent py-1 text-xs" title={people.find(p=>p.id===t.assigned_to)?.email??undefined} value={t.assigned_to??""} onChange={e=>edit.mutate({ids:[t.id],patch:{assigned_to:e.target.value||null}})}>
    <option value="">Non assegnata</option>
    {t.assigned_to&&!people.some(p=>p.id===t.assigned_to)&&<option value={t.assigned_to}>Assegnata</option>}
    {people.map(p=><option key={p.id} value={p.id}>{[p.first_name,p.last_name].filter(Boolean).join(" ")||p.email}</option>)}
  </select>;
  const priority=(t:CSTask)=><select aria-label={"Priorità · "+t.title} disabled={edit.isPending} className={cn("w-full bg-transparent py-1 text-xs",t.priority==="high"&&"text-red-700 dark:text-red-300")} value={t.priority} onChange={e=>edit.mutate({ids:[t.id],patch:{priority:e.target.value}})}>
    <option value="high">Alta</option><option value="medium">Media</option><option value="low">Bassa</option>
  </select>;
  const status=(t:CSTask)=><select aria-label={"Stato · "+t.title} disabled={updateStatus.isPending} className="w-full bg-transparent py-1 text-xs" value={t.status} onChange={e=>updateStatus.mutate({id:t.id,status:e.target.value})}>
    <option value="open">Da fare</option><option value="in_progress">In corso</option><option value="completed">Completata</option>
  </select>;
  const shown=columns.filter(([key])=>!hidden.includes(key));
  const scope=visibleTasks.filter(t=>!selected.size||selected.has(t.id));
  const advise=(intent:string)=>{
    const rows=intent.includes("arretrati")?scope.filter(isOverdue):intent.includes("duplicati")?scope.filter(t=>duplicates.has(t.id)):scope;
    if(!rows.some(t=>t.status!=="completed")) return toast.info("Nessuna attività aperta corrispondente nei risultati.");
    setPlan({intent,rows:planRows(rows),start:0});
  };
  if (!canManageTasks) return <AccessDenied />;

  return (
    <div className="space-y-3">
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

      <ComandiPagina nuovo={{ etichetta: "Nuova attività", breve: "Nuova", onClick: () => setShowNew(true) }} />
      {!isError && <NumeriPagina titolo="Attività" inAttesa={isLoading} numeri={[
        { nome: "Da fare", valore: taskStats.open, attivo: filterStatus === "open", onClick: () => setFilterStatus(filterStatus === "open" ? "all" : "open") },
        { nome: "In lavorazione", valore: taskStats.inProgress, attivo: filterStatus === "in_progress", onClick: () => setFilterStatus(filterStatus === "in_progress" ? "all" : "in_progress") },
        { nome: "Alta priorità", valore: taskStats.urgent, attivo: filterPriority === "high", onClick: () => setFilterPriority(filterPriority === "high" ? "all" : "high") },
        { nome: "Per oggi", valore: taskStats.dueToday, spiega: "In scadenza oggi", attivo: filterDate === "today", onClick: () => setFilterDate(filterDate === "today" ? "all" : "today") },
        { nome: "Scadute", valore: taskStats.overdue, tono: "critico", attivo: filterDate === "overdue", onClick: () => setFilterDate(filterDate === "overdue" ? "all" : "overdue") },
        { nome: "Senza responsabile", valore: taskStats.unassigned, attivo: unassignedOnly, onClick: () => { setAssignee("all"); setFilterStatus("active"); setUnassignedOnly(!unassignedOnly); } },
      ]} />}

      <BarraElenco label="Filtra le attività" classeFiltri={FILTRI_A_CAPO} destra={<>
        <span className="text-xs text-muted-foreground">{visibleTasks.length === tasks.length ? `${tasks.length} attività` : `${visibleTasks.length} di ${tasks.length} attività`}</span>
        {permissions.super_admin && <TendinaBarra etichetta="Chiedi a Silvio" valore="" disabled={!scope.some(t => t.status !== "completed")} onCambia={advise}>
          <option value="" disabled>Chiedi a Silvio</option>
          {["Organizza la giornata", "Chi devo richiamare?", "Verifica possibili duplicati", "Pianifica il recupero degli arretrati", "Quali attività potrebbero essere superate?"].map(q => <option key={q}>{q}</option>)}
        </TendinaBarra>}
      </>}>
        <CampoRicerca rigaIntera etichetta="Cerca attività" placeholder="Cerca titolo, descrizione, azienda…" valore={search} onCambia={setSearch} />
        <TendinaBarra etichetta="Stato" valore={filterStatus} onCambia={value => { setFilterStatus(value); if (value === "completed") setUnassignedOnly(false); }}>
          <option value="all">Tutti gli stati</option>
          <option value="active">Aperte</option>
          <option value="open">Da fare</option>
          <option value="in_progress">In corso</option>
          <option value="completed">Completate</option>
        </TendinaBarra>
        <TendinaBarra etichetta="Categoria" valore={kind} onCambia={setKind}>
          <option value="all">Tutte le categorie</option>{TASK_TYPES.map(t => <option key={t.value} value={t.value}>{t.value === "support" ? "Assistenza" : t.label}</option>)}
        </TendinaBarra>
        <TendinaBarra etichetta="Verifiche" valore={queue} onCambia={setQueue}>
          <option value="all">Tutte le verifiche</option><option value="urgent">Scadute urgenti</option><option value="old">Scadute da 30+ giorni</option><option value="duplicate">Possibili duplicati</option>
        </TendinaBarra>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" aria-expanded={settings} onClick={() => setSettings(v => !v)}><SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />Filtri e colonne</Button>
        {hasActiveFilters && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => {
          setAssignee("all"); setKind("all"); setQueue("all"); setUnassignedOnly(false); setFilterStatus("active"); setGroupBy("none"); setFilterPriority("all"); setFilterCompany("all"); setFilterDate("all"); setSearch("");
        }}>Azzera filtri</Button>}
      </BarraElenco>

      {settings && <div className="space-y-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap gap-2">
          <TendinaBarra etichetta="Filtra per responsabile" valore={assignee} onCambia={value => { setAssignee(value); setUnassignedOnly(false); }}>
            <option value="all">Tutti i responsabili</option>
            {people.map(p => <option key={p.id} value={p.id}>{[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email}</option>)}
          </TendinaBarra>
          <TendinaBarra etichetta="Priorità" valore={filterPriority} onCambia={setFilterPriority}>
            <option value="all">Ogni priorità</option><option value="high">Alta</option><option value="medium">Media</option><option value="low">Bassa</option>
          </TendinaBarra>
          <TendinaBarra etichetta="Scadenza" valore={filterDate} onCambia={v => setFilterDate(v as DateRangePreset)}>
            <option value="all">Ogni scadenza</option><option value="overdue">Scadute</option><option value="today">Oggi</option><option value="tomorrow">Domani</option><option value="week">Entro 7 giorni</option><option value="nodate">Senza scadenza</option>
          </TendinaBarra>
          <TendinaBarra etichetta="Azienda" valore={filterCompany} onCambia={setFilterCompany} className="lg:max-w-56">
            <option value="all">Tutte le aziende</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </TendinaBarra>
          <TendinaBarra etichetta="Raggruppa" valore={groupBy} onCambia={v => setGroupBy(v as GroupBy)}>
            <option value="none">Senza gruppi</option><option value="company">Per azienda</option><option value="priority">Per priorità</option><option value="duedate">Per scadenza</option>
          </TendinaBarra>
        </div>
        {!isMobile && <div className="flex flex-wrap gap-3 text-xs">{columns.map(([key,label,width])=><div key={key} className="flex items-center gap-1"><label className="flex items-center gap-1">
          <input type="checkbox" className="accent-orange-600" checked={!hidden.includes(key)} disabled={key==="title"} onChange={e=>saveLayout({widths,hidden:e.target.checked?hidden.filter(x=>x!==key):[...hidden,key]})}/>{label}</label>
          <input type="range" className="w-14 accent-orange-600" aria-label={"Larghezza "+label} min={Math.max(70,width-40)} max={width+260} value={widths[key]??width} onChange={e=>saveLayout({hidden,widths:{...widths,[key]:Number(e.target.value)}})}/>
        </div>)}
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={()=>saveLayout(defaults)}>Ripristina colonne</Button>
        <span className="self-center text-muted-foreground">{localOnly?"Preferenze temporanee · memoria locale non disponibile":"Preferenze su questo dispositivo"}</span></div>}
      </div>}
      {queue==="duplicate" && <p className="text-xs text-muted-foreground">Da verificare · stesso titolo, azienda, tipo, responsabile e data. Nessuna eliminazione automatica.</p>}
      {peopleError && <Avviso critico>Responsabili non disponibili. Riprova più tardi.</Avviso>}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 [&_button]:h-7 [&_button]:px-2 [&_button]:text-xs">
          <span className="mr-auto text-xs font-medium">{selected.size} attività selezionat{selected.size === 1 ? "a" : "e"}</span>
          <Button size="sm" variant="outline" onClick={() => schedule([...selected])}>Riprogramma</Button>
          <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "in_progress" })} disabled={bulkUpdateStatus.isPending}>Avvia</Button>
          <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "completed" })} disabled={bulkUpdateStatus.isPending}>Completa</Button>
          <Button size="sm" variant="outline" onClick={() => bulkUpdateStatus.mutate({ ids: Array.from(selected), status: "open" })} disabled={bulkUpdateStatus.isPending}>Riapri</Button>
          <TendinaBarra etichetta="Cambia priorità" valore="" onCambia={v => bulkUpdatePriority.mutate({ ids: Array.from(selected), priority: v })}>
            <option value="" disabled>Priorità…</option><option value="high">Alta</option><option value="medium">Media</option><option value="low">Bassa</option>
          </TendinaBarra>
          <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={async () => { if (await confirm({ title: selected.size === 1 ? "Eliminare questa attività?" : `Eliminare ${selected.size} attività?`, description: "Spariscono per tutti e non si recuperano. Se il lavoro è fatto, usa «Completa»: resta nello storico.", confirmLabel: "Elimina", variant: "destructive" })) bulkDelete.mutate(Array.from(selected)); }} disabled={bulkDelete.isPending}>Elimina</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Deseleziona</Button>
        </div>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">
              {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-8 w-full" />)}
            </div>
          ) : isError ? (
            <Avviso critico className="m-3" azioni={<Button size="sm" variant="outline" onClick={() => refetch()}>Riprova</Button>}>Errore nel caricamento delle attività.</Avviso>
          ) : tasks.length === 0 ? (
            <StatoVuoto icona={CheckCircle} titolo="Nessuna attività trovata" testo="Crea un seguito per un cliente o cambia filtro."
              azione={<Button variant="outline" size="sm" onClick={() => setShowNew(true)}>Nuova attività</Button>} />
          ) : visibleTasks.length === 0 ? (
            <StatoVuoto icona={AlertCircle} titolo="Nessuna attività corrisponde ai filtri." />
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
                      isOverdue={isOverdue(task)}
                      updating={updateStatus.isPending}
                      onApri={() => setDetailId(task.id)}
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
                      aria-label="Seleziona tutte"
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
                        {!hidden.includes("due_date")&&<TableCell><button className={cn("py-1 hover:underline",isOverdue(task)&&"text-destructive")} aria-label={"Scadenza · "+task.title} title={isOverdue(task)?scadutaDa(task.due_date)??undefined:undefined} onClick={()=>schedule([task.id],task.due_date??"")}>{task.due_date?format(new Date(task.due_date),"dd/MM/yy"):"Imposta"}{isOverdue(task)?` · da ${scadutaDa(task.due_date)?.replace(/\D/g,"")} gg`:""}</button></TableCell>}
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

/** Da telefono: titolo e priorità, azienda e scadenza, poi il passo successivo. */
function MobileRow({ task, selected, onToggleSelect, companyName, isOverdue: overdue, updating, onApri, onStatus }: {
  task: CSTask;
  selected: boolean;
  onToggleSelect: () => void;
  companyName?: string;
  isOverdue: boolean;
  updating: boolean;
  onApri: () => void;
  onStatus: (s: string) => void;
}) {
  const [passo, dopo] = task.status === "open" ? ["Inizia", "in_progress"] : task.status === "in_progress" ? ["Completa", "completed"] : ["Riapri", "open"];
  return (
    <div className={cn("flex gap-2.5 px-3 py-2.5 text-xs", selected && "bg-muted/40")}>
      <Checkbox aria-label={`Seleziona ${task.title}`} checked={selected} onCheckedChange={onToggleSelect} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <button type="button" className="min-w-0 break-words text-left text-sm font-medium" onClick={onApri}>{compactTitle(task.title)}</button>
          <Stato tono={task.priority === "high" ? "critico" : "spento"}>{task.priority === "high" ? "Alta" : task.priority === "low" ? "Bassa" : "Media"}</Stato>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
            {task.company_id && companyName ? <Link to={`/admin/aziende/${task.company_id}`} className="truncate text-foreground hover:underline">{companyName}</Link>
              : <span>{!task.company_id || task.company_id === PLATFORM_ADMIN_COMPANY_ID ? "Attività interna" : "Azienda non disponibile"}</span>}
            <span>{task.status === "completed" ? "Completata" : task.status === "in_progress" ? "In corso" : "Da fare"}</span>
            {task.due_date && <Stato tono={overdue ? "critico" : "neutro"}>{overdue ? scadutaDa(task.due_date) : format(new Date(task.due_date), "dd/MM/yy")}</Stato>}
          </div>
          <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={updating} onClick={() => onStatus(dopo)}>{passo}</Button>
        </div>
      </div>
    </div>
  );
}
