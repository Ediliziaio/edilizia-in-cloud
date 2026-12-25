/**
 * «Margine» dello step Economia: lo stesso numero che l'anteprima a destra mostra
 * nella vista Impresa (`totali.margineEur`/`marginePct` del `calcTotaliComputo` del
 * modulo), ma visibile anche qui, senza dover aprire l'anteprima. Solo a chi può
 * vedere costi o margini (`usePuoVedereImpresa`); altrimenti non si disegna niente.
 */
import { TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { semaforo } from "@/hooks/usePreventivoCosti";
import { usePuoVedereImpresa } from "@/components/preventivatore/usePuoVedereImpresa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TotaliConMargine {
  margineEur: number | null;
  marginePct: number | null;
  costiCompleti: boolean;
  righeSenzaCosto: number;
}

const COLORI = {
  red: "border-red-200 bg-red-50 text-red-700",
  yellow: "border-allerta-200 bg-allerta-50 text-allerta-700",
  green: "border-emerald-200 bg-emerald-50 text-emerald-700",
} as const;

export function MargineComputo({ totali }: { totali: TotaliConMargine }) {
  const t = useT();
  const puoVedere = usePuoVedereImpresa();
  if (!puoVedere) return null;

  const colore = totali.costiCompleti && totali.marginePct != null ? semaforo(totali.marginePct) : null;

  return (
    <Card className="max-sm:hidden">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-1.5 text-sm">
          <TrendingUp className="h-4 w-4 text-orange-600" aria-hidden /> {t("Margine")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {totali.costiCompleti ? (
          <div className={cn("inline-flex items-baseline gap-2 rounded-lg border px-3 py-2", colore ? COLORI[colore] : "border-slate-200 bg-slate-50 text-slate-700")}>
            <span className="text-lg font-bold tabular-nums">{totali.margineEur != null ? formatCurrency(totali.margineEur) : "—"}</span>
            {totali.marginePct != null && <span className="text-sm font-medium tabular-nums">({totali.marginePct.toFixed(0)}%)</span>}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {t(totali.righeSenzaCosto === 1 ? "Costi incompleti · {n} voce senza costo: il margine non si può calcolare." : "Costi incompleti · {n} voci senza costo: il margine non si può calcolare.", { n: totali.righeSenzaCosto })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default MargineComputo;
