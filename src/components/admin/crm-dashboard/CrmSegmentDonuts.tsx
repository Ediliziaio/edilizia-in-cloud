/** Motivi di perdita delle opportunità (lost_reason_category), nel periodo scelto. */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CircleX } from "lucide-react";
import { Barrette, Riquadro } from "./Riquadro";

export function CrmWinLossCard({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * 86_400_000).toISOString(), [nowMs, days]);
  const q = useQuery({
    queryKey: ["crm-dash", "winloss", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("status,lost_reason_category,loss_reason")
        .eq("company_id", companyId)
        .eq("status", "lost")
        .is("deleted_at", null)
        // Perse NEL periodo: data di chiusura (lost_at).
        .gte("lost_at", sinceIso)
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as { lost_reason_category: string | null; loss_reason: string | null }[];
    },
  });

  const motivi = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of q.data ?? []) {
      const key = (r.lost_reason_category || r.loss_reason || "Non specificato").trim() || "Non specificato";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([nome, valore]) => ({ nome, valore }));
  }, [q.data]);

  const totale = motivi.reduce((somma, r) => somma + r.valore, 0);

  return (
    <Riquadro titolo="Perché perdiamo" icona={CircleX} nota={`ultimi ${days} giorni`} inAttesa={q.isLoading} vuoto={motivi.length === 0 && "Nessuna trattativa persa nel periodo."}>
      <Barrette righe={motivi.map((r) => ({ ...r, testo: `${r.valore} · ${Math.round((r.valore / totale) * 100)}%` }))} />
    </Riquadro>
  );
}
