import { followUpDate, scadutaDa } from "@/lib/admin/followUpDate";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { NewTaskDialog } from "@/components/admin/tasks/NewTaskDialog";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { normalizeAdminTaskStatus } from "@/lib/adminTaskState";

/** Existing CS tasks only: no parallel CRM task store or automatic writes. */
export function CompanyFollowUp({ companyId, email, phone }: { companyId: string; email: string; phone: string | null }) {
  const { permissions } = useSuperAdminPermissions();
  const allowed = permissions.can_manage_companies || permissions.can_manage_tickets;
  const [creating, setCreating] = useState(false);
  const prefill = useMemo(() => ({ companyId, type: "follow_up" as const }), [companyId]);
  const tasks = useQuery({
    queryKey: ["cs-tasks", "company-follow-up", companyId], enabled: allowed && !!companyId,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("cs_tasks")
        .select("id,title,status,due_date,assigned_to").eq("company_id", companyId)
        .in("status", ["open", "todo", "pending", "in_progress"])
        .order("due_date", { ascending: true, nullsFirst: false }).order("id").limit(6).abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    }, staleTime: 30_000,
  });
  const interaction = useQuery({
    queryKey: ["client-last-recorded-interaction", companyId], enabled: allowed && !!companyId,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("customer_interactions").select("id,occurred_at,channel")
        .eq("company_id", companyId).order("occurred_at", { ascending: false }).order("id").limit(1).abortSignal(signal);
      if (error) throw error;
      return data?.[0] ?? null;
    }, staleTime: 60_000,
  });
  const ids = [...new Set((tasks.data ?? []).map(task => task.assigned_to).filter((id): id is string => !!id))].sort();
  const people = useQuery({
    queryKey: ["client-follow-up-assignees", ids], enabled: allowed && ids.length > 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("profiles").select("id,first_name,last_name").in("id", ids).abortSignal(signal);
      if (error) throw error;
      return new Map((data ?? []).map(person => [person.id, [person.first_name, person.last_name].filter(Boolean).join(" ") || "Nome non disponibile"]));
    }, staleTime: 60_000,
  });
  if (!allowed) return null;
  const rows = tasks.data?.slice(0, 5) ?? [];
  return <section aria-label="Relazione e prossime azioni" className="space-y-2 rounded-xl border bg-card p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Prossime azioni</h2>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" className={BOTTONE_SECONDARIO} asChild><Link to={`/admin/attivita?tab=tutte&company=${encodeURIComponent(companyId)}`}>Tutte le attività del cliente</Link></Button>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setCreating(true)}><Plus />Pianifica richiamo</Button>
      </div>
    </div>
    <dl className="flex flex-wrap gap-x-6 gap-y-1">
      <div className="flex flex-wrap gap-x-1.5"><dt className="text-muted-foreground">Recapiti aziendali</dt><dd className="break-words">{email || "Email non disponibile"}{phone ? ` · ${phone}` : ""}</dd></div>
      <div className="flex flex-wrap items-center gap-x-1.5"><dt className="text-muted-foreground">Ultima interazione registrata</dt><dd>{interaction.isPending ? "Caricamento…" : interaction.isError ? <><span>Non disponibile</span> <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void interaction.refetch()}>Riprova interazione</Button></> : interaction.data ? followUpDate(interaction.data.occurred_at) : "Nessuna interazione registrata"}</dd></div>
    </dl>
    {tasks.isPending ? <p role="status">Caricamento attività…</p> : tasks.isError ? <div role="alert" className="text-destructive">Impossibile caricare le attività. <Button variant="link" onClick={() => void tasks.refetch()}>Riprova attività</Button></div> : !rows.length ? <p className="text-muted-foreground">Nessuna attività aperta per questo cliente.</p> : <ul className="divide-y border-y">{rows.map((task, index) => <li key={task.id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 py-1.5">
      <p className="min-w-0 flex-1 basis-56 truncate font-medium" title={task.title}>{index === 0 && <span className="mr-2 text-xs text-orange-700 dark:text-orange-300">Prossima</span>}{task.title}</p>
      <p className="text-muted-foreground">Responsabile attività: {task.assigned_to ? people.isPending ? "Caricamento…" : people.isError ? "Non disponibile" : people.data?.get(task.assigned_to) ?? "Nome non disponibile" : "Non assegnato"}</p>
      <p className="text-muted-foreground">{normalizeAdminTaskStatus(task.status) === "in_progress" ? "In corso" : "Da fare"}</p>
      <p className="tabular-nums">{scadutaDa(task.due_date) ? <>{followUpDate(task.due_date)}<span className="font-medium text-destructive"> · {scadutaDa(task.due_date)?.toLowerCase()}</span></> : followUpDate(task.due_date)}</p>
    </li>)}</ul>}
    {(tasks.data?.length ?? 0) > 5 && <p className="text-xs text-muted-foreground">Prime 5 attività per scadenza. Apri l’elenco per vedere le altre.</p>}
    {creating && <NewTaskDialog open onOpenChange={setCreating} prefill={prefill} />}
  </section>;
}
