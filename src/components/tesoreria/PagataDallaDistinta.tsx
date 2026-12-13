/**
 * Dalla fattura (o dalla rata) alla distinta che l'ha pagata (11/12/2026).
 *
 * Il fornitore non chiama dicendo «la distinta del 30 settembre»: chiama
 * dicendo «la fattura 838». Qui, partendo dal costo, si trovano le sue rate
 * Ri.Ba./RID e `distinte_delle_rate` dice quale addebito di banca le ha
 * portate via; il clic apre la distinta. Se nessuna rata è in una distinta, o
 * chi guarda non vede i costi, il blocco non c'è.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DistintaLetturaDialog } from "./DistintaLetturaDialog";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface DistintaDellaRata {
  movimento_id: string; data: string | null; strumento: "riba" | "rid"; importo_banca: number | null;
}

export function PagataDallaDistinta({ companyId, costId }: { companyId: string; costId: string }) {
  const t = useT();
  const [aperta, setAperta] = useState<string | null>(null);

  const trovate = useQuery<DistintaDellaRata[]>({
    queryKey: ["distinte-del-costo", companyId, costId],
    enabled: !!companyId && !!costId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data: rate, error } = await db.from("rate_fornitori").select("id").eq("company_cost_id", costId);
      if (error) throw new Error(error.message);
      const ids = ((rate ?? []) as Array<{ id: string }>).map((r) => r.id);
      if (ids.length === 0) return [];
      const { data, error: e2 } = await db.rpc("distinte_delle_rate", { p_company: companyId, p_rate: ids });
      if (e2) throw new Error(e2.message);
      const perMovimento = new Map<string, DistintaDellaRata>();
      for (const d of Object.values((data ?? {}) as Record<string, DistintaDellaRata>)) perMovimento.set(d.movimento_id, d);
      return [...perMovimento.values()].sort((a, b) => String(a.data).localeCompare(String(b.data)));
    },
  });

  if (!trovate.data?.length) return null;
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-sm dark:border-sky-900/50 dark:bg-sky-950/20">
      {trovate.data.map((d) => (
        <div key={d.movimento_id} className="flex items-center gap-2">
          <Landmark aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            {t("Pagata dalla distinta del {data}", { data: d.data ? formatDateIt(d.data) : "—" })}
            <span className="ml-1.5 text-xs text-muted-foreground">{formatCurrency(d.importo_banca ?? 0)}</span>
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAperta(d.movimento_id)}>
            {t("Apri la distinta")}
          </Button>
        </div>
      ))}
      {aperta && <DistintaLetturaDialog companyId={companyId} movimentoId={aperta} onClose={() => setAperta(null)} />}
    </div>
  );
}
