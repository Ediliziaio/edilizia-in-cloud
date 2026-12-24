/**
 * CrmAgentTargetsCard — obiettivo e vinto del mese, per persona.
 *
 * Elenca tutte le persone a cui si può assegnare una trattativa, non solo chi ha già
 * vinto o ha già un obiettivo: così il primo obiettivo si può mettere (prima la scheda
 * restava vuota per sempre).
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Goal } from "lucide-react";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { parseItalianNumber } from "@/lib/tariffe/prezziarioImport";
import { Riquadro } from "./Riquadro";

const eur = (n: number) => {
  return `${Math.round(n || 0).toLocaleString("it-IT", { useGrouping: "always" })} €`;
};

export function CrmAgentTargetsCard({ companyId }: { companyId: string }) {
  const { user } = useAuth();
  const [nowMs] = useState(() => Date.now());
  const queryClient = useQueryClient();

  const monthStart = useMemo(() => {
    const d = new Date(nowMs);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }, [nowMs]);
  const periodMonth = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}-01`;

  const staff = useCompanyStaffUsers(companyId);
  const q = useQuery({
    queryKey: ["crm-dash", "agent-targets", companyId, periodMonth, user?.id],
    staleTime: 60_000,
    queryFn: async () => {
      const opps = await supabase
        .from("marketing_opportunities")
        .select("assigned_to,status,value,won_at")
        .eq("company_id", companyId)
        .eq("status", "won")
        .is("deleted_at", null)
        // Vinte NEL mese = data di chiusura (won_at), non l'ultima modifica:
        // una nota aggiunta oggi a una vinta di marzo la spostava nel mese corrente.
        .gte("won_at", monthStart.toISOString())
        .limit(1000);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const targets = await (supabase.from("marketing_agent_targets") as any)
        .select("agent_id,target_revenue")
        .eq("company_id", companyId)
        .eq("period_month", periodMonth);
      if (opps.error) throw opps.error;
      if (targets.error) throw targets.error;
      const wonRows = (opps.data ?? []) as { assigned_to: string | null; value: number | null }[];
      const tRows = (targets.data ?? []) as { agent_id: string; target_revenue: number | null }[];
      const ids = [
        ...new Set([...wonRows.map((r) => r.assigned_to), ...tRows.map((r) => r.agent_id), user?.id].filter(Boolean)),
      ] as string[];
      let names: Record<string, string> = {};
      if (ids.length) {
        const { data: profs } = await supabase.from("profiles").select("id,first_name,last_name").in("id", ids);
        names = Object.fromEntries(
          (profs ?? []).map((p) => [p.id, `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "Agente"]),
        );
      }
      const wonByAgent = new Map<string, number>();
      for (const r of wonRows) if (r.assigned_to) wonByAgent.set(r.assigned_to, (wonByAgent.get(r.assigned_to) ?? 0) + (r.value ?? 0));
      const targetByAgent = new Map(tRows.map((r) => [r.agent_id, r.target_revenue ?? 0]));
      return { ids, names, wonByAgent, targetByAgent };
    },
  });

  const save = useMutation({
    mutationFn: async (vars: { agentId: string; target: number }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from("marketing_agent_targets") as any).upsert(
        {
          company_id: companyId,
          agent_id: vars.agentId,
          period_month: periodMonth,
          target_revenue: vars.target,
          updated_at: new Date().toISOString(),
          updated_by: user?.id ?? null,
        },
        { onConflict: "company_id,agent_id,period_month" },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["crm-dash", "agent-targets", companyId, periodMonth] });
      toast.success("Obiettivo salvato");
    },
    onError: (e: unknown) => toast.error(`Obiettivo non salvato: ${e instanceof Error ? e.message : ""}`),
  });

  const rows = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    const nomi = new Map((staff.data ?? []).map((p) => [p.id, `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim()]));
    for (const id of d.ids) if (!nomi.get(id)) nomi.set(id, d.names[id] ?? "Senza nome");
    return [...nomi.entries()]
      .map(([id, name]) => ({
        id,
        name: name || "Senza nome",
        won: d.wonByAgent.get(id) ?? 0,
        target: d.targetByAgent.get(id) ?? 0,
      }))
      .sort((a, b) => b.won - a.won || b.target - a.target || a.name.localeCompare(b.name, "it"));
  }, [q.data, staff.data]);

  return (
    <Riquadro titolo="Obiettivi del mese" icona={Goal} nota={monthStart.toLocaleDateString("it-IT", { month: "long", year: "numeric" })} tabella inAttesa={q.isLoading}
      errore={q.isError && <>Non riesco a leggere gli obiettivi. <Button variant="outline" size="sm" className="ml-2" onClick={() => q.refetch()}>Riprova</Button></>}>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Persona</TableHead><TableHead className="text-right">Vinto</TableHead><TableHead className="text-right">Raggiunto</TableHead><TableHead className="text-right">Obiettivo</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <AgentTargetRow key={r.id} name={r.name} won={r.won} target={r.target} saving={save.isPending} onSave={(target) => save.mutate({ agentId: r.id, target })} />
          ))}
        </TableBody>
      </Table>
    </Riquadro>
  );
}

function AgentTargetRow({
  name,
  won,
  target,
  onSave,
  saving,
}: {
  name: string;
  won: number;
  target: number;
  onSave: (target: number) => void;
  saving: boolean;
}) {
  const [val, setVal] = useState(target ? target.toLocaleString("it-IT", { useGrouping: "always" }) : "");
  const pct = target > 0 ? Math.min(100, Math.round((won / target) * 100)) : 0;
  const commit = () => {
    // «5.000» è cinquemila: il campo numerico del browser lo leggeva come 5.
    const n = val.trim() === "" ? 0 : parseItalianNumber(val);
    if (n == null || n < 0) { setVal(target ? target.toLocaleString("it-IT", { useGrouping: "always" }) : ""); toast.error("Scrivi un importo, per esempio 5.000"); return; }
    if (n !== target) onSave(n);
  };
  return (
    <TableRow>
      <TableCell className="font-medium">{name}</TableCell>
      <TableCell className="text-right tabular-nums">{eur(won)}</TableCell>
      <TableCell className={"text-right tabular-nums" + (pct >= 100 ? " font-medium text-emerald-700 dark:text-emerald-400" : "")} title={target > 0 ? `${eur(won)} su ${eur(target)}` : undefined}>{target > 0 ? `${pct}%` : "—"}</TableCell>
      <TableCell className="text-right">
        <Input
          inputMode="decimal"
          aria-label={`Obiettivo di ${name} in euro`}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          disabled={saving}
          placeholder="Obiettivo €"
          className="ml-auto h-8 w-28 text-right text-xs"
        />
      </TableCell>
    </TableRow>
  );
}
