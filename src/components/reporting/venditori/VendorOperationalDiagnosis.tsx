/** Cosa fare con le vendite, in ordine di urgenza: le regole stanno in `vendorOperations`. */
import { ListChecks } from "lucide-react";
import { DaGuardare, Pannello, type RigaDaGuardare } from "@/components/dashboard/PezziCruscotti";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { buildVendorOperationalDiagnosis, type VendorIntegrationHealth } from "@/lib/reporting/vendorOperations";

/** Dove si rimedia; il resto si sistema dalle trattative. */
const DOVE: Record<string, string> = { "close-appointment-outcomes": "/calendario", "reduce-no-show": "/calendario", "check-assignment": "/contatti" };

export function VendorOperationalDiagnosis({ kpi, integration, isLoading }: { kpi: VendorKPI | null; integration: VendorIntegrationHealth | null; isLoading: boolean }) {
  const t = useT();
  const prefisso = useMarketingRoutePrefix();
  const dove = (chiave: string) => chiave !== "fix-crm-assignment" ? DOVE[chiave] ?? "/opportunita"
    : integration?.unassignedContacts ? "/contatti" : integration?.unassignedOpportunities ? "/opportunita" : "/calendario";
  const voci: RigaDaGuardare[] = buildVendorOperationalDiagnosis(kpi, integration).actions.filter((a) => a.severity !== "good").map((a) => ({
    id: a.key,
    gravita: a.severity === "critical" ? "urgente" : a.severity === "warning" ? "attenzione" : "informativa",
    titolo: t(a.title),
    dettaglio: a.detail.map((d) => t(d, a.valori)).join(" · "),
    url: prefisso + dove(a.key),
  }));
  return <Pannello icona={ListChecks} titolo={t("Da fare adesso")} tinta="oro"><DaGuardare voci={voci} attesa={isLoading} /></Pannello>;
}
