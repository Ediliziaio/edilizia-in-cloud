/**
 * I filtri di Cruscotto → Marketing: commerciale, fonte, pipeline. Il periodo non è più qui
 * (23/12/2026): è quello comune delle dashboard, accanto a questi nella testata.
 */
import { useQuery } from "@tanstack/react-query";
import { FiltroMenu } from "@/components/dashboard/FiltroMenu";
import type { ScelteMarketing } from "@/hooks/useMarketingDashboard";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DashboardFilters({ companyId, filters, onUpdate, persone, fonti }: {
  companyId: string;
  filters: ScelteMarketing;
  onUpdate: (scelte: Partial<ScelteMarketing>) => void;
  /** Vuoto per chi vede solo i propri numeri: il filtro non c'è. */
  persone: ReadonlyArray<{ id: string; nome: string }>;
  fonti: readonly string[];
}) {
  const t = useT();
  const { data: pipelines = [] } = useQuery({
    queryKey: ["dashboard-pipelines", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_pipelines").select("id, name").eq("company_id", companyId).order("name");
      if (error) throw error;
      return (data ?? []).map((p) => ({ id: p.id, nome: p.name }));
    },
    staleTime: 300_000,
  });

  // Dal telefono resta il commerciale: fonte e pipeline sono analisi da scrivania.
  return (
    <>
      {persone.length > 0 && (
        <FiltroMenu tutti={t("Tutti i commerciali")} piu={(n) => t("{n} commerciali", { n })} voci={persone} scelte={filters.assignedUserIds} onCambia={(assignedUserIds) => onUpdate({ assignedUserIds })} />
      )}
      {fonti.length > 0 && (
        <FiltroMenu className="max-sm:hidden" tutti={t("Tutte le fonti")} piu={(n) => t("{n} fonti", { n })} voci={fonti.map((f) => ({ id: f, nome: f }))} scelte={filters.sources} onCambia={(sources) => onUpdate({ sources })} />
      )}
      {pipelines.length > 1 && (
        <FiltroMenu className="max-sm:hidden" unica tutti={t("Tutte le pipeline")} voci={pipelines} scelte={filters.pipelineId ? [filters.pipelineId] : []} onCambia={([pipelineId]) => onUpdate({ pipelineId: pipelineId ?? null })} />
      )}
    </>
  );
}
