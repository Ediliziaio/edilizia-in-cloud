import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Building2, DollarSign, TrendingUp, AlertTriangle, Gift } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { getAdminRevenueBreakdown } from "@/lib/adminRevenue";

interface KPIStripProps {
  companies: Array<{
    id: string;
    status: string;
    payment_method?: string | null;
    stripe_customer_id?: string | null;
    stripe_subscription_status?: string | null;
    is_platform_admin_company?: boolean | null;
    subscription_plans: { price_monthly: number; price_yearly?: number | null } | null;
  }>;
  healthData: Record<string, { score: number; health: string }>;
  healthStatus?: "loading" | "error";
  /** True mentre i dati caricano: mostra skeleton invece di "0" finti. */
  isLoading?: boolean;
  /** Quale KPI è attualmente highlighted (matcha il filtro applicato) */
  activeKpi?: "active" | "paying" | "mrr" | "excluded" | "atRisk" | null;
  /** Callback al click su una KPI: applica il filtro corrispondente */
  onKpiClick?: (kpi: "active" | "paying" | "excluded" | "atRisk") => void;
}

/**
 * I numeri delle aziende, cliccabili: ogni voce è un filtro one-click.
 * - Accessi Attivi → status=active
 * - Aziende Paganti → revenue=paying
 * - MRR Pagante → revenue=paying (sinonimo, stessa filtraggio)
 * - MRR Escluso → revenue=complimentary (regalate)
 * - A Rischio → health=at_risk
 *
 */
export function CompaniesKPIStrip({ companies, healthData, activeKpi = null, onKpiClick, isLoading = false, healthStatus }: KPIStripProps) {
  // Durante il load i KPI mostravano "0"/"0,00 €" come fossero dati reali —
  // skeleton finché i numeri non sono veri.
  if (isLoading && companies.length === 0) {
    return (
      <FasciaNumeri label="Riepilogo delle aziende">
        {["Aziende attive", "Aziende paganti", "Canone mensile", "Accessi regalati", "A rischio"].map((nome) => <Dato key={nome} nome={nome} valore={null} inAttesa />)}
      </FasciaNumeri>
    );
  }

  const revenue = getAdminRevenueBreakdown(companies);
  const activeCount = revenue.accessActiveCompanies;
  const payingCount = revenue.payingCompanies;
  const totalMRR = revenue.mrr;
  const excludedMRR = revenue.excludedMrr;
  const compedCount = revenue.nonPayingActiveCompanies;

  const atRiskCount = companies.filter((c) => {
    const h = healthData[c.id];
    return h && (h.health === "at_risk" || h.health === "critical");
  }).length;

  const unknownHealthCount = companies.filter((company) => !healthData[company.id]).length;

  const kpis: Array<{
    key: "active" | "paying" | "mrr" | "excluded" | "atRisk";
    label: string;
    value: string;
    sub?: string;
    icon: typeof Building2;
    onClick?: () => void;
  }> = [
    {
      key: "active",
      label: "Aziende attive",
      value: activeCount.toLocaleString("it-IT"),
      sub: `${revenue.totalCompanies} totali`,
      icon: Building2,
      onClick: () => onKpiClick?.("active"),
    },
    {
      key: "paying",
      label: "Aziende paganti",
      value: payingCount.toLocaleString("it-IT"),
      sub: activeCount > 0 ? `${Math.round((payingCount / activeCount) * 100)}% degli attivi` : undefined,
      icon: TrendingUp,
      onClick: () => onKpiClick?.("paying"),
    },
    {
      key: "mrr",
      label: "Canone mensile",
      value: formatCurrency(totalMRR),
      sub: payingCount > 0 ? `media ${formatCurrency(totalMRR / payingCount)}/azienda` : "—",
      icon: DollarSign,
      onClick: () => onKpiClick?.("paying"),
    },
    {
      key: "excluded",
      label: "Accessi regalati",
      value: compedCount.toLocaleString("it-IT"),
      sub: `Listino ${formatCurrency(excludedMRR)}/mese`,
      icon: Gift,
      onClick: () => onKpiClick?.("excluded"),
    },
    {
      key: "atRisk",
      label: "A rischio",
      value: healthStatus === "loading" ? "…" : healthStatus === "error" ? "N/D" : atRiskCount.toLocaleString("it-IT"),
      sub: healthStatus === "loading" ? "Valutazioni in caricamento"
        : healthStatus === "error" ? "Valutazioni non disponibili"
        : unknownHealthCount > 0 ? `${unknownHealthCount} ${unknownHealthCount === 1 ? "azienda senza valutazione" : "aziende senza valutazione"}`
        : atRiskCount > 0 ? "richiedono attenzione" : "tutto sotto controllo",
      icon: AlertTriangle,
      onClick: healthStatus ? undefined : () => onKpiClick?.("atRisk"),
    },
  ];

  return (
    <FasciaNumeri label="Riepilogo delle aziende">
      {kpis.map((kpi) => (
        <Dato key={kpi.key} nome={kpi.label} valore={kpi.value} icona={kpi.icon} dettaglio={kpi.sub} spiega={kpi.sub}
          tono={kpi.key === "atRisk" && atRiskCount > 0 ? "fare" : undefined} onClick={onKpiClick && kpi.onClick} attivo={onKpiClick && kpi.onClick ? activeKpi === kpi.key : undefined} />
      ))}
    </FasciaNumeri>
  );
}
