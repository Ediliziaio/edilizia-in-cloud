import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { Barrette } from "@/components/admin/crm-dashboard/Riquadro";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { BarChart3, Download, RefreshCw, Target, Trophy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { exportToCSV } from "@/lib/csvExport";
import type { Referrer, ReferralCompany } from "@/pages/admin/ReferralDashboard";

interface Props {
  referrers: Referrer[];
  referralCompanies: ReferralCompany[];
  getMonthlyCommission: (r: Referrer) => number;
}

export function ReferralAnalytics({ referrers, referralCompanies, getMonthlyCommission }: Props) {
  const queryClient = useQueryClient();
  const [calculating, setCalculating] = useState(false);

  const analytics = useMemo(() => {
    const referrerStats = referrers.map((r) => {
      const companies = referralCompanies.filter((rc) => rc.referrer_id === r.id);
      const activeCompanies = companies.filter((rc) => rc.is_active && rc.company?.status === "active");
      const totalMrr = activeCompanies.reduce((sum, rc) => sum + (rc.plan?.price_monthly || 0), 0);
      const monthlyCommission = getMonthlyCommission(r);

      return {
        id: r.id,
        name: r.name,
        tier: r.referral_tiers,
        totalCompanies: companies.length,
        activeCompanies: activeCompanies.length,
        conversionRate: companies.length > 0 ? Math.round((activeCompanies.length / companies.length) * 100) : 0,
        totalMrr,
        totalPaid: r.total_paid,
        totalEarned: r.total_earned,
        roi: r.total_paid > 0 ? Math.round((totalMrr * 12) / r.total_paid * 100) / 100 : 0,
        monthlyCommission,
        totalClicks: r.total_clicks || 0,
      };
    });

    const totalReferred = referralCompanies.length;
    const totalActive = referralCompanies.filter((rc) => rc.is_active && rc.company?.status === "active").length;
    const overallConversion = totalReferred > 0 ? Math.round((totalActive / totalReferred) * 100) : 0;
    const totalMrrGenerated = referrerStats.reduce((sum, r) => sum + r.totalMrr, 0);
    const totalCommissionsPaid = referrers.reduce((sum, r) => sum + r.total_paid, 0);
    const overallROI = totalCommissionsPaid > 0
      ? Math.round((totalMrrGenerated * 12) / totalCommissionsPaid * 100) / 100
      : 0;

    return {
      referrerStats: referrerStats.sort((a, b) => b.totalMrr - a.totalMrr),
      overallConversion,
      totalMrrGenerated,
      totalCommissionsPaid,
      overallROI,
    };
  }, [referrers, referralCompanies, getMonthlyCommission]);

  const calculateCommissions = async () => {
    setCalculating(true);
    try {
      const [year, month] = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" })
        .format(new Date()).split("-").map(Number);
      const previous = new Date(Date.UTC(year, month - 2, 1));
      const m = previous.getUTCMonth() + 1;
      const y = previous.getUTCFullYear();
      const { data, error } = await supabase.rpc("calculate_monthly_commissions", { p_month: m, p_year: y });
      if (error) throw new Error(error.message);
      void queryClient.invalidateQueries({ queryKey: ["referrers"] });
      void queryClient.invalidateQueries({ queryKey: ["referral-payout-balance"] });
      toast.success(`${data} movimenti contabilizzati per ${m}/${y}`);
    } catch (err: unknown) {
      toast.error("Errore", {
        description: err instanceof Error ? err.message : "Calcolo commissioni non riuscito.",
      });
    } finally {
      setCalculating(false);
    }
  };

  const exportCSV = () => {
    exportToCSV(
      analytics.referrerStats.map((r) => ({
        referrer: r.name,
        tier: r.tier?.name || "-",
        totalCompanies: String(r.totalCompanies),
        activeCompanies: String(r.activeCompanies),
        conversionRate: `${r.conversionRate}%`,
        totalMrr: String(r.totalMrr),
        monthlyCommission: String(r.monthlyCommission),
        totalPaid: String(r.totalPaid),
        roi: `${r.roi}x`,
      })),
      [
        { key: "referrer", label: "Referrer" },
        { key: "tier", label: "Tier" },
        { key: "totalCompanies", label: "Aziende Portate" },
        { key: "activeCompanies", label: "Attive" },
        { key: "conversionRate", label: "Conv %" },
        { key: "totalMrr", label: "MRR Generato" },
        { key: "monthlyCommission", label: "Comm./mese" },
        { key: "totalPaid", label: "Pagato" },
        { key: "roi", label: "ROI" },
      ],
      "referral-analytics.csv",
    );
  };

  // Le barre seguono la commissione mensile, che è la cifra scritta accanto.
  const migliori = [...analytics.referrerStats]
    .sort((a, b) => b.monthlyCommission - a.monthlyCommission)
    .slice(0, 5)
    .map((r) => ({ nome: r.name, valore: r.monthlyCommission, testo: `${formatCurrency(r.monthlyCommission)} · ${r.activeCompanies} aziende` }));

  // Con una sola azienda la conversione è 0 o 100%: non dice niente.
  const conversioni = analytics.referrerStats
    .filter((r) => r.totalCompanies >= 2)
    .sort((a, b) => b.conversionRate - a.conversionRate)
    .slice(0, 12)
    .map((r) => ({ nome: r.name, valore: r.conversionRate, testo: `${r.conversionRate}%` }));

  const vuoto = (testo: string) => <p className="py-6 text-center text-sm text-muted-foreground">{testo}</p>;

  return (
    <div className="space-y-3">
      <ComandiPagina azioni={<>
        <Button onClick={calculateCommissions} disabled={calculating} variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label="Verifica movimenti del mese scorso" title="Verifica movimenti del mese scorso">
          <RefreshCw aria-hidden="true" className={cn(calculating && "animate-spin")} /><span className="max-lg:hidden">Verifica movimenti del mese scorso</span><span className="lg:hidden">Verifica mese</span>
        </Button>
        {/* Le esportazioni non si offrono da telefono. */}
        <Button variant="outline" size="sm" onClick={exportCSV} className={cn(BOTTONE_SECONDARIO, "hidden sm:inline-flex")}><Download aria-hidden="true" /> Esporta CSV</Button>
      </>} />

      <NumeriPagina numeri={[
        { nome: "Conversione", valore: `${analytics.overallConversion}%`, dettaglio: "da referenza a cliente attivo" },
        { nome: "MRR generato", valore: formatCurrency(analytics.totalMrrGenerated) },
        { nome: "Commissioni pagate", valore: formatCurrency(analytics.totalCommissionsPaid) },
        { nome: "ROI", valore: `${analytics.overallROI}x`, dettaglio: "MRR annuo ÷ commissioni pagate" },
      ]} />

      <div className="grid items-start gap-3 md:grid-cols-2">
        <Riquadro titolo="Partner migliori del mese" icona={Trophy} nota="Per commissione mensile">
          {migliori.length === 0 ? vuoto("Nessun dato") : <Barrette righe={migliori} />}
        </Riquadro>
        <Riquadro titolo="Conversione per partner" icona={Target} nota="Solo chi ha portato almeno 2 aziende">
          {conversioni.length === 0 ? vuoto("Nessun partner con almeno 2 aziende") : <Barrette righe={conversioni} />}
        </Riquadro>
      </div>

      <Riquadro pieno titolo="Rendimento dei partner" icona={BarChart3}>
        {analytics.referrerStats.length === 0 ? <StatoVuoto icona={BarChart3} titolo="Nessun dato" /> : (
          <ElencoTabella nome="Rendimento dei partner" righe={analytics.referrerStats} chiave={(r) => r.id} colonne={[
            { titolo: "Partner", cella: (r) => r.name },
            { titolo: "Livello", cella: (r) => r.tier?.name || "—" },
            { titolo: "Click", numero: true, cella: (r) => r.totalClicks },
            { titolo: "Portate", numero: true, cella: (r) => r.totalCompanies },
            { titolo: "Attive", numero: true, cella: (r) => r.activeCompanies },
            { titolo: "MRR", numero: true, cella: (r) => formatCurrency(r.totalMrr) },
            { titolo: "Pagato", numero: true, cella: (r) => formatCurrency(r.totalPaid) },
            { titolo: "ROI", numero: true, cella: (r) => (r.roi > 0 ? `${r.roi}x` : "—") },
          ]} />
        )}
      </Riquadro>
    </div>
  );
}
