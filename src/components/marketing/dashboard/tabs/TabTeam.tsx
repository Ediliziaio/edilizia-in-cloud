import { memo, useMemo } from "react";
import { DashboardSalesTable } from "@/components/marketing/dashboard/DashboardSalesTable";
import { fmt, fmtCur } from "@/components/marketing/dashboard/utils";
import { tassiDashboard, tassoTestoDashboard } from "@/components/marketing/dashboard/tassiDashboard";
import { usePercorsoLead, tempo } from "@/components/marketing/dashboard/PercorsoLead";
import type { DashboardStats, DashboardFiltersState } from "@/hooks/useMarketingDashboard";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecalculateAllLeadScores } from "@/hooks/useSalesOS";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/*
 * Tab «Team»: la classifica dei commerciali — vendite, fatturato, chiusura,
 * appuntamenti — con il tempo al primo contatto e la conversione dei lead dal
 * percorso dei lead. Le chiamate per operatore stanno in «Attività» (prima
 * c'erano qui e lì, uguali).
 */

interface Props {
  data: DashboardStats | undefined;
  isLoading: boolean;
  filters: DashboardFiltersState;
  assignedUserIds: string[] | null;
}

export const TabTeam = memo(function TabTeam({ data, isLoading, filters, assignedUserIds }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  // L'azienda che si sta guardando, non quella del proprio profilo: con «Stai
  // visualizzando» o con più aziende il ricalcolo finiva sull'azienda sbagliata.
  const companyId = effectiveCompany?.id ?? null;
  const recalcAll = useRecalculateAllLeadScores(companyId);
  const { data: percorso } = usePercorsoLead(filters, assignedUserIds);

  const perUtente = useMemo(() => {
    const m = new Map<string, { arrivati: number; ore: number | null; vinti: number }>();
    for (const c of percorso?.commerciali ?? []) {
      if (c.user_id) m.set(c.user_id, { arrivati: c.arrivati, ore: c.ore_presa_mediana, vinti: c.vinti });
    }
    return m;
  }, [percorso?.commerciali]);

  const kpi = data?.kpi;
  const tassi = useMemo(() => tassiDashboard(kpi), [kpi]);
  const nonAssegnati = percorso?.commerciali.find((c) => !c.user_id);

  const handleRecalculate = () => {
    recalcAll.mutate(undefined, {
      onSuccess: (result) => toast.success(t("Lead Score ricalcolato per {updated} contatti", { updated: String(result.updated ?? "") })),
      onError: () => toast.error(t("Errore durante il ricalcolo dei Lead Score")),
    });
  };

  const sintesi = [
    { label: t("Vendite"), valore: fmt(kpi?.contracts_won ?? 0), nota: kpi ? fmtCur(kpi.revenue) : undefined },
    // senza vendite o senza opportunità chiuse il numero non c'è: «—», non 0
    { label: t("Ticket medio"), valore: tassi.ticketMedio === null ? "—" : fmtCur(tassi.ticketMedio) },
    { label: t("Vinte su chiuse"), valore: tassoTestoDashboard(tassi.vinteSuChiuse), nota: t("vinte ÷ (vinte + perse)") },
    { label: t("1° contatto"), valore: tempo(percorso?.totale.ore_presa_mediana ?? null), nota: t("tempo mediano") },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {sintesi.map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card px-3 py-2">
            <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{s.label}</div>
            <div className="text-lg font-bold tabular-nums text-foreground">{s.valore}</div>
            {s.nota && <div className="truncate text-[11px] text-muted-foreground">{s.nota}</div>}
          </div>
        ))}
      </div>

      {nonAssegnati && nonAssegnati.arrivati > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("{arrivati} lead del periodo non hanno un commerciale: nessuno li ha in carico e nessuno li ha lavorati.", { arrivati: fmt(nonAssegnati.arrivati) })}</p>
      )}

      <DashboardSalesTable
        sales={data?.sales_performance}
        isLoading={isLoading}
        percorso={perUtente}
        mostraObiettivo={filters.datePreset === "month"}
        team={tassi}
      />

      <div className="flex justify-end max-sm:hidden">
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={handleRecalculate} disabled={recalcAll.isPending}>
          <RefreshCw className={`h-3.5 w-3.5 ${recalcAll.isPending ? "animate-spin" : ""}`} />
          {recalcAll.isPending ? t("Ricalcolo…") : t("Ricalcola lead score")}
        </Button>
      </div>
    </div>
  );
});
