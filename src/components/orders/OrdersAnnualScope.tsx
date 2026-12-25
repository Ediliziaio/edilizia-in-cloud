import { ChevronDown } from "lucide-react";
import type {orderEconomics, OrderScopeGroup} from "@/lib/orders/annualScope";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
type Economics = ReturnType<typeof orderEconomics>;
interface GroupProps {
  year: number; annualCount: number; previousCount: number; selected: OrderScopeGroup;
  onChange: (group: OrderScopeGroup) => void; loading?: boolean; failed?: boolean;
}
/** Navigation counts describe the base scope; other filters remain explicit. */
export function OrdersAnnualScope({year,annualCount,previousCount,selected,onChange,loading,failed}: GroupProps) {
  const t = useT();
  return <section aria-label={t("Filtra anno corrente e pregresso")} className="flex min-w-0 flex-1 basis-full flex-wrap sm:basis-auto items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-sm">
    {([{value:"annual",label:String(year),count:annualCount},{value:"previous",label:t("Pregresso"),count:previousCount},{value:"all",label:t("Totale"),count:annualCount+previousCount}] as const).map(group =>
      <button key={group.value} type="button" aria-pressed={selected===group.value} disabled={loading || failed}
        className="orders-stat-chip" onClick={()=>onChange(group.value)}>
        {group.label} <strong className="tabular-nums">{failed?"—":loading?"…":group.count}</strong>
      </button>)}
    <span className="text-xs text-muted-foreground max-md:hidden">{t("Conteggi prima degli altri filtri, che restano attivi.")}</span>
  </section>;
}
const money = (amount: number) => amount.toLocaleString(intlCampo(), {style:"currency",currency:"EUR",maximumFractionDigits:0});
export function OrdersCarryoverSummary({previous,reasons,showAmounts}: {previous:Economics;reasons:{work:number;support:number;payment:number};showAmounts:boolean}) {
  const t = useT();
  return <div className="riquadro-riepilogo pregresso-riepilogo mt-2 text-muted-foreground">
    <details className="min-w-0 flex-1">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2.5 gap-y-1 rounded text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300 [&::-webkit-details-marker]:hidden">
      <span className="font-semibold text-foreground">{t("Pregresso da gestire · {n} commesse", { n: previous.count })}</span>
      {showAmounts && <span title={t("IVA inclusa")}>{t("Da incassare")} <strong className="tabular-nums text-foreground">{money(previous.pending)}</strong></span>}
      <span className="ml-auto inline-flex items-center gap-1 font-semibold text-[color:var(--blu)]">{t("Dettagli")}<ChevronDown aria-hidden="true" className="size-3.5" /></span>
    </summary>
    <div className="mt-2 space-y-2 text-xs text-muted-foreground">
      <p>{t("{lavori} lavori aperti · {assistenze} assistenze · {saldi} con saldo", { lavori: reasons.work, assistenze: reasons.support, saldi: reasons.payment })}</p>
      {showAmounts && <p>{t("Venduto {venduto} · Incassato {incassato} · IVA inclusa", { venduto: money(previous.sold), incassato: money(previous.collected) })}</p>}
      <p>{t("Commesse degli anni precedenti con lavori, assistenza o incassi ancora da gestire. Una commessa può avere più motivi, ma viene contata una volta sola.")}</p>
    </div>
  </details>

  </div>;
}
