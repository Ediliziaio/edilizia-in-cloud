import { ALL_MODULES } from "@/lib/adminConstants";
import "./company-features.css";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CompanyFeatureOverridesCard } from "./CompanyFeatureOverridesCard";
import { CompanyOverrideAuditLogCard } from "./CompanyOverrideAuditLogCard";
import { useIncludedWhitelabel } from "@/hooks/useIncludedWhitelabel";
import type { Company } from "@/types/auth";

interface Props {
  currentPlan: {
    id?: string;
    slug?: string;
    included_modules?: unknown;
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
const limit = (value: number | undefined) =>
  value == null
    ? "Non specificato"
    : value === -1
      ? "Illimitati"
      : value.toLocaleString("it-IT");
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
  const modules = Array.isArray(currentPlan?.included_modules)
    ? currentPlan.included_modules.filter(
        (m): m is string => typeof m === "string",
      )
    : null;
  const labels = new Map<string, string>(
    ALL_MODULES.map((m) => [m.key, m.label]),
  );
  return (
    <div className="space-y-3">
      <section className="rounded-lg border bg-card text-sm">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <strong>{currentPlan?.name || "Piano non disponibile"}</strong>
          <span>
            Account con accesso <b>{totalUsers}</b> /{" "}
            {limit(currentPlan?.max_users)}
          </span>
          <span>
            Ordini e commesse <b>{stats?.ordersCount ?? "—"}</b> /{" "}
            {limit(currentPlan?.max_orders)}
          </span>
          <span>
            Spazio incluso{" "}
            <b>
              {currentPlan?.max_storage_mb === -1
                ? "Illimitato"
                : currentPlan?.max_storage_mb != null
                  ? (currentPlan.max_storage_mb / 1024).toLocaleString(
                      "it-IT",
                      { maximumFractionDigits: 2 },
                    ) + " GB"
                  : "—"}
            </b>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t px-4 py-2 text-xs">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer font-medium">
              Moduli del piano {modules && "· " + new Set(modules).size}
            </summary>
            <div className="flex flex-wrap gap-1 py-2">
              {modules?.length
                ? [...new Set(modules)].map((key) => (
                    <Badge key={key} variant="secondary">
                      {labels.get(key) ?? key}
                    </Badge>
                  ))
                : modules
                  ? "Nessun modulo esplicito"
                  : "Elenco non specificato nel piano"}
            </div>
            <p>
              Le autorizzazioni personali e le impostazioni aziendali possono
              limitare l’accesso.
            </p>
          </details>
          <span>White label</span>
          <Badge
            variant={company?.white_label_enabled ? "default" : "secondary"}
          >
            {included.isLoading
              ? "Verifica del piano…"
              : included.isError
                ? "Inclusione nel piano non verificabile"
                : included.isIncluded
                  ? `Incluso nel piano ${included.planName}`
                  : company?.white_label_enabled
                    ? "Attivo per concessione manuale"
                    : "Non attivo"}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onNavigateToTab?.("whitelabel")}
          >
            Gestisci marchio e dominio
          </Button>
        </div>
      </section>
      <CompanyFeatureOverridesCard
        key={companyId}
        companyId={companyId}
        companyName={company?.name ?? "Azienda"}
        planId={currentPlan?.id ?? null}
        planSlug={currentPlan?.slug ?? null}
      />
      <CompanyOverrideAuditLogCard key={companyId} companyId={companyId} />
    </div>
  );
}
