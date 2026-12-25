/** Cosa fare al telefono, in ordine di urgenza: le regole stanno in `callCenterOperations`. */
import { ListChecks } from "lucide-react";
import { DaGuardare, Pannello, type RigaDaGuardare } from "@/components/dashboard/PezziCruscotti";
import { useDurata } from "@/components/reporting/PezziReport";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { buildCallCenterOperationalDiagnosis } from "@/lib/reporting/callCenterOperations";

/** Dove si rimedia: i contatti da chiamare, o gli appuntamenti da confermare. */
const DOVE: Record<string, string> = { "show-up": "/calendario" };

export function CallCenterOperationalDiagnosis({ kpi, isLoading }: { kpi: CallCenterKPI | null; isLoading: boolean }) {
  const t = useT();
  const durata = useDurata();
  const prefisso = useMarketingRoutePrefix();
  const diagnosi = buildCallCenterOperationalDiagnosis(kpi);
  const voci: RigaDaGuardare[] = !kpi?.lead_assegnati ? [] : diagnosi.actions.filter((a) => a.severity !== "good").map((a) => ({
    id: a.key,
    gravita: a.severity === "critical" ? "urgente" : a.severity === "warning" ? "attenzione" : "informativa",
    titolo: t(a.title),
    dettaglio: t(a.detail, { ...a.valori, ...(a.minuti !== undefined && { durata: durata(a.minuti) }) }),
    url: prefisso + (DOVE[a.key] ?? "/contatti"),
  }));
  return (
    <Pannello icona={ListChecks} titolo={t("Da fare adesso")} tinta="oro">
      <DaGuardare voci={voci} attesa={isLoading} vuoto={kpi?.lead_assegnati ? undefined : t("Nessun contatto assegnato nel periodo.")} />
    </Pannello>
  );
}
