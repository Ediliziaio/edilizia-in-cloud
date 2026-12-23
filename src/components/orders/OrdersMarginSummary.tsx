import { TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { useState } from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { directMarginSummary } from "@/lib/orders/summaryIndicators";
type Margin = ReturnType<typeof directMarginSummary>;
const pct = (value: number | null) => value == null ? "—" : `${value.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`;
const money = (value: number | null) => value == null ? "—" : value.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
function MarginNote({ label, value, note }: { label: string; value: string; note: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild><button type="button" onClick={() => setOpen(current => !current)} aria-label={t("{etichetta}: {valore}. Dettagli del calcolo", { etichetta: label, valore: value })} className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md bg-slate-50 dark:bg-white/10 px-2 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:bg-orange-50 dark:hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300">
      <span>{label}</span><strong className="font-semibold tabular-nums text-foreground">{value}</strong><Info aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />
    </button></TooltipTrigger>
    <TooltipContent side="top" className="max-w-80 text-xs leading-5">{note}</TooltipContent>
  </Tooltip>;
}
export function OrdersMarginSummary({ average, completed, loading, error }: { average: Margin; completed: Margin; loading: boolean; error: boolean }) {
  const t = useT();
  const description = (value: Margin, actual: boolean) => error ? t("Margini non disponibili.") : loading ? t("Calcolo in corso.")
    : (actual ? t("{n} commesse completate. Ricavi meno costi diretti, IVA esclusa. Percentuale ponderata sui ricavi.", { n: value.count })
      : `${t("{n} commesse con costi registrati; dato provvisorio. Ricavi meno costi diretti, IVA esclusa. Percentuale ponderata sui ricavi.", { n: value.count })} ${t(TITOLO_CONTRATTO_MENO_COSTI)}`)
      + (value.missing ? ` ${t("{n} commesse con dati economici incompleti escluse.", { n: value.missing })}` : "");
  const effective = completed.margin == null ? "—" : `${money(completed.margin)} · ${pct(completed.percentage)}`;
  return <div role="group" aria-label={t("Margini diretti delle commesse")} aria-busy={loading || undefined} className="mt-2 flex flex-wrap items-center gap-1.5">
    <MarginNote label={t("Contratto − costi")} value={loading ? "…" : error ? "—" : pct(average.percentage)} note={description(average, false)} />
    <MarginNote label={t("Conseguito")} value={loading ? "…" : error ? "—" : effective} note={description(completed, true)} />
  </div>;
}
