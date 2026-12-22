/**
 * Il costo di una proposta di Silvio prima di salvarla (23/11/2026): quante lavorazioni
 * comporta e quanto costano, rispetto a com'era la variante prima della richiesta.
 * Stessi conti dello studio della variante: voci quotate dal listino o con prezzo indicativo.
 */
import { useCostoProposta } from "@/lib/planimetrie/useCostoProposta";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const euro = () => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const delta = () => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, signDisplay: "exceptZero" });

export function CostoProposta({ documento, proposta, ambito, companyId }: { documento: Planimetria; proposta: Planimetria; ambito: string; companyId: string }) {
  const t = useT();
  const costo = useCostoProposta(documento, proposta, ambito, companyId)?.costo;
  if (!costo) return null;
  return <span className="text-xs text-teal-900 dark:text-teal-100" role="status" aria-label={t("Costo della proposta")}>
    {t(costo.lavorazioni === 1 ? "{n} lavorazione" : "{n} lavorazioni", { n: costo.lavorazioni })} · <strong className="font-semibold tabular-nums">{euro().format(costo.dopo)}</strong>
    {costo.prima > 0 && costo.dopo !== costo.prima && <>{" "}{t("({delta} rispetto a prima)", { delta: delta().format(costo.dopo - costo.prima) })}</>}
    {costo.daCompletare > 0 ? ` · ${t("{n} da completare", { n: costo.daCompletare })}` : costo.indicative > 0 ? ` · ${t("{n} con prezzo indicativo", { n: costo.indicative })}` : ""}
  </span>;
}
