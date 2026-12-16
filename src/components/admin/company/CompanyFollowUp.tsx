import { followUpDate } from "@/lib/admin/followUpDate";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
  return <section aria-label="Relazione e prossime azioni" className="min-w-0 rounded-xl border bg-card p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Prossime azioni</h2>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" asChild><Link to={`/admin/attivita?tab=tutte&company=${encodeURIComponent(companyId)}`}>Tutte le attività del cliente</Link></Button><Button size="sm" onClick={() => setCreating(true)}>Pianifica richiamo</Button></div>
    </div>
    <dl className="grid gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Recapiti aziendali</dt><dd className="break-words">{email || "Email non disponibile"}{phone ? ` · ${phone}` : ""}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Ultima interazione registrata</dt><dd>{interaction.isPending ? "Caricamento…" : interaction.isError ? <><span>Non disponibile</span> <Button variant="link" size="sm" onClick={() => void interaction.refetch()}>Riprova interazione</Button></> : interaction.data ? followUpDate(interaction.data.occurred_at) : "Nessuna interazione registrata"}</dd></div>
    </dl>
    {tasks.isPending ? <p role="status">Caricamento attività…</p> : tasks.isError ? <div role="alert">Impossibile caricare le attività. <Button variant="link" onClick={() => void tasks.refetch()}>Riprova attività</Button></div> : !rows.length ? <p className="text-sm text-muted-foreground">Nessuna attività aperta per questo cliente.</p> : <div className="overflow-x-auto">
      <table className="w-full min-w-[510px] table-fixed whitespace-nowrap text-left text-sm">
        <thead className="text-xs text-muted-foreground"><tr>
          <th className="pb-2 font-medium">Attività</th><th className="w-[25%] pb-2 font-medium">Responsabile</th>
          <th className="w-28 pb-2 font-medium">Scadenza</th><th className="w-20 pb-2 text-right font-medium">Stato</th>
        </tr></thead>
        <tbody>{rows.map(task => {
          const owner = task.assigned_to ? people.isPending ? "Caricamento…" : people.isError ? "Non disponibile" : people.data?.get(task.assigned_to) ?? "Nome non disponibile" : "Non assegnato";
          const started = normalizeAdminTaskStatus(task.status) === "in_progress";
          return <tr key={task.id} className="border-t hover:bg-muted/40">
            <td className="truncate py-2 pr-3 font-medium" title={task.title}>{task.title}</td>
            <td className="truncate pr-3 text-muted-foreground" title={owner}><span className="sr-only">Responsabile attività: </span>{owner}</td>
            <td className="text-xs tabular-nums">{followUpDate(task.due_date)}</td>
            <td className="text-right"><span className={started ? "rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-800" : "rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800"}>{started ? "In corso" : "Da fare"}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {(tasks.data?.length ?? 0) > 5 && <p className="text-xs text-muted-foreground">Prime 5 attività per scadenza. Apri l’elenco per vedere le altre.</p>}
    {creating && <NewTaskDialog open onOpenChange={setCreating} prefill={prefill} />}
  </section>;
}
