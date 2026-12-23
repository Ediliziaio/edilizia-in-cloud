// src/components/orders/SpesoSuPrevisto.tsx
// Il numero in alto di una commessa interna: quanto hai speso su quanto pensavi di spendere.
// Il previsto è il budget scritto a mano; senza, il costo previsto dalle lavorazioni.
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBudgetInterna, useSpesoCommessa } from "@/hooks/useCommessaInterna";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { quotaSpesa } from "@/lib/orders/commessaInterna";
import { formattaEuro } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

export function SpesoSuPrevisto({ orderId, onApriCosti, onModificaBudget }: {
  orderId: string; onApriCosti: () => void; onModificaBudget?: () => void;
}) {
  const t = useT();
  const conto = useSpesoCommessa(orderId);
  const budget = useBudgetInterna(orderId, true);
  const daFasi = useCostoPrevistoCommessa(orderId, true);
  if (conto.isPending || budget.isPending) return <Skeleton className="h-20 w-full rounded-xl" />;
  const speso = conto.data?.consuntivo == null ? null : Number(conto.data.consuntivo);
  if (conto.isError || speso === null) return <p role="alert" className="rounded-xl border bg-card px-4 py-3 text-sm">{t("Non riesco a leggere quanto hai speso. Riprova tra poco.")}</p>;

  const scritto = budget.data != null;
  const previsto = budget.data ?? (daFasi.isLoading || daFasi.isError ? null : daFasi.costo || null);
  const quota = quotaSpesa(speso, previsto);
  return (
    <section aria-label={t("Speso su previsto")} className="rounded-xl border bg-card px-4 py-3 max-sm:px-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <button type="button" onClick={onApriCosti} className="min-w-0 text-left">
          <span className="block text-xs text-muted-foreground">{t("Speso")}</span>
          <span className="text-2xl font-bold tabular-nums max-sm:text-xl">{formattaEuro(speso)}</span>
          {previsto !== null && <span className="ml-1.5 text-sm text-muted-foreground">{t("su {importo} previsti", { importo: formattaEuro(previsto) })}</span>}
        </button>
        <div className="flex items-center gap-2 text-sm">
          {quota && <span className={cn("tabular-nums", quota.oltre > 0 ? "font-semibold text-red-700" : "text-muted-foreground")}>
            {quota.oltre > 0 ? t("{importo} oltre il previsto", { importo: formattaEuro(quota.oltre) }) : t("restano {importo}", { importo: formattaEuro(quota.resta) })}
          </span>}
          {onModificaBudget && <Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={onModificaBudget}>{scritto ? t("Cambia") : t("Scrivi il budget")}</Button>}
        </div>
      </div>
      {quota && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t("Speso su previsto")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, quota.percento)}>
          <div className={cn("h-full rounded-full", quota.oltre > 0 ? "bg-red-600" : quota.percento >= 90 ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(100, quota.percento)}%` }} />
        </div>
      )}
    </section>
  );
}
