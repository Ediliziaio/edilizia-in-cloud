import { compactTitle } from "@/lib/attivita/compactTitle";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { adminTasksQueryKey, fetchAdminTasks } from "@/lib/adminTasks";
import { adminTaskStatusPatch } from "@/lib/adminTaskState";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { followUpDate } from "@/lib/admin/followUpDate";
import { NewTaskDialog } from "./NewTaskDialog";

export function TodayTasks() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [detail,setDetail]=useState<string|null>(null);
  const [search,setSearch]=useState("");
  const [scope, setScope] = useState("mine");
  const [creating, setCreating] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const pending = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const query = useQuery({ queryKey: adminTasksQueryKey, queryFn: fetchAdminTasks });
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const tasks = (query.data ?? []).filter(t => [t.title,t.description].join(" ").toLowerCase().includes(search.trim().toLowerCase()) && ["open", "in_progress"].includes(t.status) && (scope === "team" || t.assigned_to === user?.id));
  const groups = [
    { title: "Da recuperare", rows: tasks.filter(t => t.due_date && t.due_date.slice(0, 10) < today) },
    { title: "Oggi", rows: tasks.filter(t => t.due_date?.slice(0, 10) === today) },
    { title: "Da programmare", rows: tasks.filter(t => !t.due_date) },
  ];
  const companyIds = [...new Set(groups.flatMap(g => g.rows.slice(0, 20)).map(t => t.company_id).filter((id): id is string => !!id))].sort();
  const companies = useQuery({
    queryKey: ["admin-today-companies", companyIds], enabled: companyIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id,name").in("id", companyIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const complete = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("cs_tasks" as never)
        .update(adminTaskStatusPatch("completed") as never).eq("id", id)
        .in("status", ["open", "in_progress", "todo", "pending"]).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Attività già cambiata o non disponibile. Ricarica l’elenco.");
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["cs-tasks"] });
      void client.invalidateQueries({ queryKey: ["admin-sidebar-badges"] });
      toast.success("Attività completata");
    },
    onError: (error) => { toast.error(error.message); void query.refetch(); },
    onSettled: () => { pending.current = false; },
  });
  const cliente = (task: (typeof tasks)[number]) => task.company_id && task.company_id !== PLATFORM_ADMIN_COMPANY_ID
    ? <Link className="text-primary hover:underline" to={`/admin/aziende/${encodeURIComponent(task.company_id)}`}>{companies.data?.find(c => c.id === task.company_id)?.name ?? (companies.isError ? "Apri cliente · nome non disponibile" : "Apri cliente")}</Link>
    : null;
  const assegnata = (task: (typeof tasks)[number]) => task.assigned_to ? task.assigned_to === user?.id ? "Assegnata a te" : "Assegnata al team" : "Non assegnata";
  const priorita = (task: (typeof tasks)[number]) => ({ high: "alta", medium: "media", low: "bassa" } as Record<string, string>)[task.priority] ?? task.priority;
  return <section aria-label="Attività di oggi" className="space-y-3">
    <ComandiPagina nuovo={{ etichetta: "Nuova attività", breve: "Nuova", onClick: () => setCreating(true) }} />
    <BarraElenco label="Cerca nelle attività di oggi" destra={
      <VisteElenco label="Di chi" valore={scope} onCambia={setScope} viste={[{ id: "mine", nome: "Le mie" }, { id: "team", nome: "Tutto il team" }]} />
    }>
      <CampoRicerca etichetta="Cerca nelle attività di oggi" placeholder="Cerca titolo o descrizione…" valore={search} onCambia={setSearch} />
      <Link className="whitespace-nowrap text-xs font-medium text-primary hover:underline max-sm:hidden" to="/admin/attivita?tab=tutte">Vedi tutte le scadenze →</Link>
    </BarraElenco>
    {query.isPending ? <p role="status">Caricamento attività…</p> : query.isError ? <p role="alert">Attività non disponibili. <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Riprova</Button></p> : groups.map(group => <section key={group.title} aria-label={group.title} className="overflow-hidden rounded-xl border bg-card">
      <h2 className="px-4 py-2 text-sm font-semibold">{group.title} <span className="ml-1.5 font-normal text-muted-foreground">{group.rows.length}</span></h2>
      {!group.rows.length ? <p className="border-t px-4 py-2.5 text-[13px] text-muted-foreground">Nessuna attività in questa sezione.</p> : (
        <Table aria-label={`Attività: ${group.title}`} className="table-fixed border-t text-[13px] max-md:min-w-[46rem] [&_td]:whitespace-nowrap [&_td]:px-4 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-4 [&_th]:text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>Attività</TableHead><TableHead className="w-[18%]">Cliente</TableHead><TableHead className="w-40">Scadenza</TableHead><TableHead className="w-36">Responsabile</TableHead>
              <TableHead className="w-44"><span className="sr-only">Azioni</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{group.rows.slice(0, 20).map(task => <Fragment key={task.id}>
            <TableRow>
              <TableCell className="truncate font-medium" title={task.title}>{compactTitle(task.title)}</TableCell>
              <TableCell className="truncate">{cliente(task) ?? <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell className="truncate text-muted-foreground">{followUpDate(task.due_date)}</TableCell>
              <TableCell className="truncate text-muted-foreground">{assegnata(task)}</TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-3">
                  <button type="button" className="text-xs font-medium text-primary hover:underline" aria-expanded={detail===task.id} onClick={()=>setDetail(detail===task.id?null:task.id)}>{detail===task.id?"Nascondi":"Dettagli"}</button>
                  <Button size="sm" className="h-7 text-xs" variant="outline" disabled={complete.isPending} aria-label={`Completa ${task.title}`} onClick={() => { if (pending.current) return; pending.current = true; complete.mutate(task.id); }}>Completa</Button>
                </div>
              </TableCell>
            </TableRow>
            {detail===task.id && <TableRow className="bg-muted/30 hover:bg-muted/30">
              <TableCell colSpan={5} className="!whitespace-normal text-xs">
                <p className="font-medium">{task.title}</p>
                <p className="whitespace-pre-wrap break-words leading-5">{task.description || "Nessuna descrizione"}</p>
                <p className="mt-1 text-muted-foreground">Priorità {priorita(task)} · {task.status==="open"?"Da fare":"In lavorazione"}</p>
              </TableCell>
            </TableRow>}
          </Fragment>)}</TableBody>
        </Table>
      )}
      {group.rows.length > 20 && <Link className="block border-t px-4 py-2 text-xs font-medium text-primary hover:underline" to="/admin/attivita?tab=tutte">Mostrate 20 di {group.rows.length} · Apri tutte le attività</Link>}
    </section>)}
    <NewTaskDialog open={creating} onOpenChange={setCreating} prefill={{ dueDate: today }} />
  </section>;
}
