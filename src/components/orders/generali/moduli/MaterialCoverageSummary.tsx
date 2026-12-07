import type { OperationalMaterialCoverage } from "@/lib/operations/materialCoverage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const number = new Intl.NumberFormat("it", { maximumFractionDigits: 6 });
/** Advisory quantities only. No green job-readiness badge or new purchase action. */
export function MaterialCoverageSummary({ coverage, unit }: { coverage?: OperationalMaterialCoverage; unit: string }) {
  const t = useT();
  if (!coverage) return null;
  if (!coverage.quantities || coverage.state !== "verified") return <p className="text-xs text-muted-foreground" role="status">{t("Copertura da verificare")}</p>;
  const q = coverage.quantities;
  const details = [
    q.reserved > 0 ? t("{q} {um} riservati", { q: number.format(q.reserved), um: unit }) : null,
    q.procurementRemaining > 0 ? t("{q} {um} da ordinare", { q: number.format(q.procurementRemaining), um: unit }) : null,
    q.purchaseDrafted > 0 ? t("{q} {um} in bozza", { q: number.format(q.purchaseDrafted), um: unit }) : null,
  ].filter(Boolean);
  return <div className="space-y-0.5 text-xs text-muted-foreground" aria-label={t("Copertura materiali")}>
    {details.length > 0 && <p className="tabular-nums">{details.join(" · ")}</p>}
    {coverage.reasons.includes("reservation_expired") && <p>{t("Riserva scaduta: verifica il materiale")}</p>}
    {coverage.reasons.includes("delivery_late") && <p className="font-medium text-amber-700 dark:text-amber-400">{t("Arrivo previsto oltre il termine utile")}</p>}
    {coverage.reasons.includes("delivery_date_unknown") && <p>{t("Data di arrivo da confermare")}</p>}
    {q.stockOutsideReservation > 0 && <p>{t("Quota da scorta: verifica prelievi e riserve")}</p>}
    {q.supplierReceived > 0 && <p>{t("Ricezione fornitore registrata; consegna in cantiere da verificare")}</p>}
  </div>;
}
