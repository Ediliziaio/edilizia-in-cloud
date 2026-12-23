/**
 * Le metriche di una dashboard (23/12/2026): numeri e grafici calcolati dal database, letti tutti
 * insieme e una volta sola. Si accende solo se ce n'è almeno una. Seguono il periodo della cornice;
 * un andamento mostra sempre dodici mesi.
 */
import { memo, useLayoutEffect, useMemo } from "react";
import { format } from "date-fns";
import { eAndamento } from "@/lib/cruscotto/blocchi";
import { finestraAndamento } from "@/lib/cruscotto/misure";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import type { DashboardWidget, ResolvedWidget, WidgetFilter } from "@/lib/dashboardBuilder/types";
import { useResolveLayoutLive } from "@/lib/dashboardBuilder/useResolveLayoutLive";
import { useWidgetArricchiti } from "@/lib/dashboardBuilder/useWidgetArricchiti";

const conLaSuaFinestra = (w: DashboardWidget): DashboardWidget => (eAndamento(w) && !w.config?.filter?.lockPeriod
  ? { ...w, config: { ...w.config, filter: { ...w.config?.filter, period: "custom", ...finestraAndamento(), lockPeriod: true } } }
  : w);

/** Ferma finché non cambiano le metriche: la dashboard che si ridisegna non la tocca. */
export const MotoreMetriche = memo(function MotoreMetriche({ widgets, pubblica }: {
  widgets: readonly DashboardWidget[];
  pubblica: (metriche: Record<string, ResolvedWidget>) => void;
}) {
  const { da, a } = usePeriodoCruscotti();
  // Date sole: il database chiude da sé l'ultimo giorno, e l'ora legale non sposta niente.
  const periodo = useMemo<WidgetFilter>(() => ({ period: "custom", from: format(da, "yyyy-MM-dd"), to: format(a, "yyyy-MM-dd") }), [da, a]);
  const layout = useMemo(() => ({ widgets: widgets.map(conLaSuaFinestra) }), [widgets]);
  const lette = useResolveLayoutLive({ layout, overrideFilters: periodo });
  const { widgets: complete } = useWidgetArricchiti({ layout, resolved: lette.widgets, overrideFilters: periodo });
  useLayoutEffect(() => { pubblica(complete ?? {}); });
  return null;
});
