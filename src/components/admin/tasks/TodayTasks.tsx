import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { adminTasksQueryKey, fetchAdminTasks } from "@/lib/adminTasks";
import { adminTaskStatusPatch } from "@/lib/adminTaskState";
import { Button } from "@/components/ui/button";
import { followUpDate } from "@/lib/admin/followUpDate";
import { NewTaskDialog } from "./NewTaskDialog";

export function TodayTasks() {
  const { user } = useAuth();
  const client = useQueryClient();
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
  const tasks = (query.data ?? []).filter(t => ["open", "in_progress"].includes(t.status) && (scope === "team" || t.assigned_to === user?.id));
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
  return <section aria-label="Attività di oggi" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex gap-2"><Button aria-pressed={scope === "mine"} variant={scope === "mine" ? "default" : "outline"} onClick={() => setScope("mine")}>Le mie</Button><Button aria-pressed={scope === "team"} variant={scope === "team" ? "default" : "outline"} onClick={() => setScope("team")}>Tutto il team</Button></div>
      <Button onClick={() => setCreating(true)}>Nuova attività</Button>
    </div>
    <p className="text-sm text-muted-foreground">Prima le attività scadute, poi gli impegni di oggi. Le scadenze future restano in <Link className="underline" to="/admin/attivita?tab=tutte">Tutte le attività</Link>.</p>
    {query.isPending ? <p role="status">Caricamento attività…</p> : query.isError ? <p role="alert">Attività non disponibili. <Button onClick={() => void query.refetch()}>Riprova</Button></p> : groups.map(group => <section key={group.title} aria-label={group.title} className="rounded-lg border bg-card p-4">
      <h2 className="font-semibold">{group.title} <span className="ml-2 text-sm font-normal text-muted-foreground">{group.rows.length}</span></h2>
      {!group.rows.length ? <p className="mt-2 text-sm text-muted-foreground">Nessuna attività in questa sezione.</p> : <ul className="divide-y">{group.rows.slice(0, 20).map(task => <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div><p className="font-medium">{task.title}</p><p className="text-muted-foreground">{followUpDate(task.due_date)} · {task.assigned_to ? task.assigned_to === user?.id ? "Assegnata a te" : "Assegnata al team" : "Non assegnata"}</p>
          {task.company_id && <Link className="text-primary" to={`/admin/aziende/${encodeURIComponent(task.company_id)}`}>{companies.data?.find(c => c.id === task.company_id)?.name ?? (companies.isError ? "Apri cliente · nome non disponibile" : "Apri cliente")}</Link>}
        </div>
        <div className="flex items-center gap-3"><Link className="text-primary" to={task.company_id ? `/admin/attivita?tab=tutte&company=${encodeURIComponent(task.company_id)}` : "/admin/attivita?tab=tutte"}>Dettagli</Link><Button size="sm" variant="outline" disabled={complete.isPending} aria-label={`Completa ${task.title}`} onClick={() => { if (pending.current) return; pending.current = true; complete.mutate(task.id); }}>Completa</Button></div>
      </li>)}</ul>}
      {group.rows.length > 20 && <Link className="text-sm text-primary" to="/admin/attivita?tab=tutte">Mostrate 20 di {group.rows.length} · Apri tutte le attività</Link>}
    </section>)}
    <NewTaskDialog open={creating} onOpenChange={setCreating} prefill={{ dueDate: today }} />
  </section>;
}
