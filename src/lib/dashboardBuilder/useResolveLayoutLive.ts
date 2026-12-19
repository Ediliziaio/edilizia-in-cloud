/**
 * useResolveLayoutLive — preview live in-memory durante l'editing.
 *
 * Legge il valore di ogni widget con `get_metric`, così la preview si aggiorna in tempo
 * reale anche su dashboard NON salvate. Per dashboard salvate c'è `useResolveDashboard`
 * (batch RPC `resolve_dashboard`), che è più efficiente.
 *
 * Le letture passano da `richiesteCondivise`: la chiave è la richiesta, non il widget.
 * Dieci widget sulla stessa metrica, con lo stesso periodo, fanno UNA chiamata; e la stessa
 * chiamata serve anche alla formula che usa quella metrica come operando.
 */

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { chiaveRichiesta, opzioniRichiesta, pianiDelLayout, richiesteDeiValori } from "./richiesteCondivise";
import type {
  DashboardLayout,
  ResolvedWidget,
  WidgetFilter,
} from "./types";

interface Args {
  layout: DashboardLayout;
  /** Override globale (es. period selector nell'header builder). */
  overrideFilters?: WidgetFilter | null;
  /** Disabilita la risoluzione (utile in edit mode pre-hydrate). */
  enabled?: boolean;
}

interface Result {
  /** Mappa widget.id -> ResolvedWidget (ok/error/skipped). */
  widgets: Record<string, ResolvedWidget>;
  /** True se almeno una query è in corso. */
  isLoading: boolean;
  isFetching: boolean;
}

export function useResolveLayoutLive({
  layout,
  overrideFilters,
  enabled = true,
}: Args): Result {
  const widgets = layout?.widgets ?? [];

  const piani = useMemo(() => pianiDelLayout(layout, overrideFilters), [layout, overrideFilters]);
  const richieste = useMemo(() => richiesteDeiValori(piani), [piani]);

  const results = useQueries({ queries: richieste.map((r) => opzioniRichiesta(r, enabled)) });

  const perChiave = new Map(richieste.map((r, i) => [chiaveRichiesta(r), results[i]] as const));
  const basePerWidget = new Map(piani.map((p) => [p.widget.id, p.base] as const));

  const map: Record<string, ResolvedWidget> = {};
  widgets.forEach((w) => {
    const cfg = w.config ?? {};
    const isStatic = w.type === "text_markdown" || w.type === "divider";
    if (isStatic) {
      map[w.id] = { status: "skipped", reason: "static_widget" };
      return;
    }
    if (!cfg.metric) {
      map[w.id] = { status: "skipped", reason: "no_metric" };
      return;
    }
    const base = basePerWidget.get(w.id);
    const q = base ? perChiave.get(chiaveRichiesta(base)) : undefined;
    if (q?.data) {
      map[w.id] = { status: "ok", value: q.data.value, breakdown: q.data.breakdown, meta: q.data.meta };
    } else if (q?.error) {
      map[w.id] = { status: "error", error: (q.error as Error).message, metric: cfg.metric };
    } else if (q?.isLoading) {
      map[w.id] = { status: "skipped", reason: "loading" };
    } else {
      map[w.id] = { status: "skipped", reason: "pending" };
    }
  });

  return {
    widgets: map,
    isLoading: results.some((q) => q.isLoading),
    isFetching: results.some((q) => q.isFetching),
  };
}
