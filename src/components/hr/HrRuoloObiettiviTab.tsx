/**
 * HrRuoloObiettiviTab — sotto la posizione in azienda: mansionario (HrMansioneBlock) e, chiusi, compiti e KPI.
 */
import { HrMansioneBlock } from "@/components/hr/HrMansioneBlock";
import { HrTaskBlock } from "@/components/hr/HrTaskBlock";
import { HrKpiBlock } from "@/components/hr/HrKpiBlock";
import type { HrProfilo } from "@/types/hr";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  profilo: HrProfilo;
  mansioneId: string | null;
  responsabilita: string[];
  onResponsabilita: (v: string[]) => void;
}

export function HrRuoloObiettiviTab({ profilo, ...mansionario }: Props) {
  const t = useT();
  return (
    <div className="space-y-6">
      <HrMansioneBlock profiloId={profilo.id} companyId={profilo.company_id} {...mansionario} />
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("Obiettivi e KPI")}</summary>
        <p className="mt-1 text-xs text-muted-foreground">{t("Qui ogni modifica si salva subito.")}</p>
        <div className="space-y-6 pt-4">
          <HrTaskBlock profiloId={profilo.id} companyId={profilo.company_id} />
          <HrKpiBlock profiloId={profilo.id} companyId={profilo.company_id} />
        </div>
      </details>
    </div>
  );
}
