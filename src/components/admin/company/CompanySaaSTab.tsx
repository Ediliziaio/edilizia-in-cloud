import { Button } from "@/components/ui/button";
import { Gauge } from "lucide-react";
import { AvvisoScheda } from "./AvvisoScheda";
import { CompanyFeatureOverridesCard } from "./CompanyFeatureOverridesCard";
import { CompanyOverrideAuditLogCard } from "./CompanyOverrideAuditLogCard";
import { useIncludedWhitelabel } from "@/hooks/useIncludedWhitelabel";
import { InterruttoriSezioni } from "@/components/sezioni/InterruttoriSezioni";
import { Riquadro } from "./Riquadro";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import type { Company } from "@/types/auth";

interface Props {
  currentPlan: {
    id?: string;
    slug?: string;
    name?: string;
    max_orders?: number;
    max_users?: number;
    max_storage_mb?: number;
  } | null;
  stats: { ordersCount: number; customersCount: number } | null;
  totalUsers: number;
  includedModules?: string[];
  plans?: unknown[];
  companyPlanId?: string | null;
  companyId?: string;
  company?: Company | null;
  onNavigateToTab?: (tab: string) => void;
}
/** «12 di 50»: il limite del piano sta accanto a quanto se ne usa. */
const conLimite = (n: number | undefined, max: number | undefined) =>
  `${n ?? "—"} ${max == null ? "(limite non specificato)" : max === -1 ? "(illimitati)" : `di ${max.toLocaleString("it-IT")}`}`;
const spazio = (mb: number | undefined) =>
  mb == null ? "Non specificato" : mb === -1 ? "Illimitato" : `${(mb / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} GB`;

export function CompanySaaSTab({
  currentPlan,
  stats,
  totalUsers,
  companyId,
  company,
  onNavigateToTab,
}: Props) {
  const included = useIncludedWhitelabel(company?.subscription_plan_id);
  if (!companyId) return null;
  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Limiti del piano" icona={Gauge} numeri={[
        { nome: "Account con accesso", valore: conLimite(totalUsers, currentPlan?.max_users) },
        { nome: "Ordini e commesse", valore: conLimite(stats?.ordersCount, currentPlan?.max_orders) },
        { nome: "Spazio incluso nel piano", valore: spazio(currentPlan?.max_storage_mb), spiega: "Capacità disponibile, non spazio utilizzato" },
      ]} />
      <AvvisoScheda azione={
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onNavigateToTab?.("whitelabel")}>Gestisci marchio e dominio</Button>
      }>
        <strong>White label:</strong>{" "}
        {included.isLoading ? "Verifica del piano…"
          : included.isError ? "Inclusione nel piano non verificabile"
          : included.isIncluded ? `Incluso nel piano ${included.planName}`
          : company?.white_label_enabled ? "Attivo per concessione manuale" : "Non attivo"}
      </AvvisoScheda>
      <CompanyFeatureOverridesCard
        companyId={companyId}
        companyName={company?.name ?? "Azienda"}
        planId={currentPlan?.id ?? null}
        planSlug={currentPlan?.slug ?? null}
      />
      <Riquadro titolo="Sezioni attive" nota="Cosa vede l’azienda nel menu, fra ciò che il piano comprende. Le cambia anche il suo amministratore.">
        <div className="p-3"><InterruttoriSezioni companyId={companyId} /></div>
      </Riquadro>
      <CompanyOverrideAuditLogCard companyId={companyId} />
    </div>
  );
}
