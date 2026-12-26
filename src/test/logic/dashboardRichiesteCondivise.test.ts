/**
 * Dashboard Studio — quante richieste partono (tappa 8).
 *
 * Tiene fermo che:
 *  - N widget sulla stessa metrica, con lo stesso periodo, fanno UNA richiesta;
 *  - la formula che usa una metrica già a schermo non la rilegge;
 *  - due confronti uguali partono una volta, e quello di un widget in errore non parte;
 *  - il periodo bloccato si rilegge solo se chi guarda ne ha scelto uno diverso;
 *  - se il batch del database restituisce già confronti e operandi (`extra`), dopo il batch
 *    non parte nessuna richiesta; se non li restituisce (funzione di oggi) partono le singole
 *    e i numeri sono gli stessi.
 */
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DashboardLayout, DashboardWidget, ResolvedWidget, WidgetFilter } from "@/lib/dashboardBuilder/types";

type Lettura = { metricId: string; filters?: Record<string, unknown>; aggregation?: string | null; breakdown?: string };

const stato = vi.hoisted(() => ({
  letture: [] as Lettura[],
  batch: [] as Array<{ dashboardId: string; overrideFilters?: unknown; richieste?: Array<{ k: string; m: string; f: Record<string, unknown> }> }>,
  layout: null as unknown,
  conExtra: false,
  negate: new Set<string>(),
  nascoste: new Set<string>(),
}));

/** Periodo in corso → primo numero; periodo di confronto (date esplicite) → secondo. */
const VALORI: Record<string, [number, number]> = {
  leads_new: [100, 80],
  opportunities_won: [6, 8],
  revenue_real: [52000, 40000],
};
const MOMENTO_BATCH = "2026-12-18T10:00:00+00:00";
const valoreDi = (metrica: string, filtri?: Record<string, unknown>) =>
  (VALORI[metrica] ?? [0, 0])[filtri?.period === "custom" ? 1 : 0];

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/lib/dashboardBuilder/api", () => ({
  getMetric: vi.fn(async (args: Lettura) => {
    stato.letture.push(args);
    if (stato.negate.has(args.metricId)) throw Object.assign(new Error("permesso negato"), { code: "42501" });
    return {
      value: stato.nascoste.has(args.metricId) ? null : valoreDi(args.metricId, args.filters), breakdown: [],
      meta: { metric_id: args.metricId, aggregation: "sum", breakdown_dim: "none", period_from: null as string | null, period_to: null as string | null, generated_at: new Date().toISOString() },
    };
  }),
  getDashboard: vi.fn(async () => ({ dashboard: { id: "d1" }, version: { version: 1, layout: stato.layout }, can_edit: false })),
  resolveDashboard: vi.fn(async (args: (typeof stato.batch)[number]) => {
    stato.batch.push(args);
    const meta = (m: string) => ({ metric_id: m, aggregation: "sum", breakdown_dim: "none", period_from: null as string | null, period_to: null as string | null, generated_at: MOMENTO_BATCH });
    const widgets: Record<string, ResolvedWidget> = {};
    for (const w of (stato.layout as DashboardLayout).widgets) {
      const m = w.config?.metric;
      widgets[w.id] = m
        ? { status: "ok", value: valoreDi(m), breakdown: [], meta: meta(m) }
        : { status: "skipped", reason: "no_metric" };
    }
    const extra = stato.conExtra
      ? Object.fromEntries((args.richieste ?? []).map((r) => [r.k, { status: "ok", value: valoreDi(r.m, r.f), breakdown: [] as unknown[], meta: meta(r.m) }]))
      : undefined;
    return { dashboard_id: "d1", version: 1, resolved_at: MOMENTO_BATCH, widgets, applied_filters: { global: {}, override: {} }, extra };
  }),
}));

import { useResolveDashboard } from "@/lib/dashboardBuilder/hooks";
import { useResolveLayoutLive } from "@/lib/dashboardBuilder/useResolveLayoutLive";
import { useWidgetArricchiti } from "@/lib/dashboardBuilder/useWidgetArricchiti";
import { costiInScadenza } from "@/hooks/useCruscottoData";
import {
  chiaveRichiesta,
  pianiDelLayout,
  richiesteDeiValori,
  richiesteInPiu,
} from "@/lib/dashboardBuilder/richiesteCondivise";

const kpi = (id: string, config: DashboardWidget["config"]): DashboardWidget =>
  ({ id, type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config }) as DashboardWidget;

function conClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

/** L'editor: anteprima più arricchimento, come in DashboardBuilder. */
function montaEditor(layout: DashboardLayout) {
  const { wrapper } = conClient();
  return renderHook(() => {
    const base = useResolveLayoutLive({ layout });
    return useWidgetArricchiti({ layout, resolved: base.widgets });
  }, { wrapper });
}

/** Una dashboard salvata: batch più arricchimento, come in DashboardView. */
function montaVista(layout: DashboardLayout, override: WidgetFilter | null = null) {
  stato.layout = layout;
  const { wrapper } = conClient();
  return renderHook(() => {
    const batch = useResolveDashboard("d1", override);
    return useWidgetArricchiti({ layout, resolved: batch.data?.widgets, overrideFilters: override });
  }, { wrapper });
}

const fermo = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  stato.letture = [];
  stato.batch = [];
  stato.conExtra = false;
  stato.negate = new Set();
  stato.nascoste = new Set();
});
afterEach(cleanup);

describe("la chiave è la richiesta, non il widget", () => {
  it("N widget sulla stessa metrica = una richiesta", () => {
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: ["a", "b", "c", "d", "e"].map((id) => kpi(id, { metric: "leads_new" })),
    };
    expect(richiesteDeiValori(pianiDelLayout(layout))).toHaveLength(1);
  });

  it("l'ordine delle chiavi del filtro non conta; periodo o metrica diversi sì", () => {
    const base = { metric: "leads_new", aggregation: null as null, breakdown: "none" as const };
    expect(chiaveRichiesta({ ...base, filters: { period: "custom", from: "2026-01-01", to: "2026-01-31" } }))
      .toBe(chiaveRichiesta({ ...base, filters: { to: "2026-01-31", from: "2026-01-01", period: "custom" } }));
    expect(chiaveRichiesta({ ...base, filters: { period: "this_month" } }))
      .not.toBe(chiaveRichiesta({ ...base, filters: { period: "last_month" } }));
    expect(chiaveRichiesta({ ...base, filters: { period: "this_month" } }))
      .not.toBe(chiaveRichiesta({ ...base, filters: { period: "this_month" }, confronto: "prev_period" }));
  });

  it("due confronti e due operandi uguali si chiedono una volta", () => {
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [
        kpi("a", { metric: "leads_new", compareTo: "prev_period" }),
        kpi("b", { metric: "leads_new", compareTo: "prev_period" }),
        kpi("f1", { formula: "{opportunities_won} / {leads_new} * 100" }),
        kpi("f2", { formula: "{leads_new} - {opportunities_won}" }),
      ],
    };
    // un confronto (leads_new) e due operandi (leads_new, opportunities_won)
    expect(richiesteInPiu(pianiDelLayout(layout))).toHaveLength(3);
  });

  it("il periodo bloccato si rilegge solo se chi guarda ne sceglie uno diverso", () => {
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [kpi("anno", { metric: "revenue_real", filter: { period: "this_year", lockPeriod: true } })],
    };
    expect(richiesteInPiu(pianiDelLayout(layout, null))).toHaveLength(0);
    expect(richiesteInPiu(pianiDelLayout(layout, { period: "this_year" }))).toHaveLength(0);
    const diverso = richiesteInPiu(pianiDelLayout(layout, { period: "last_month" }));
    expect(diverso).toHaveLength(1);
    expect(diverso[0].filters.period).toBe("this_year");
  });
});

describe("nell'editor", () => {
  it("cinque widget sulla stessa metrica e una formula che la usa: una lettura sola di quella metrica", async () => {
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [
        ...["a", "b", "c", "d", "e"].map((id) => kpi(id, { metric: "leads_new" })),
        kpi("conv", { formula: "{opportunities_won} / {leads_new} * 100" }),
      ],
    };
    const { result } = montaEditor(layout);
    await waitFor(() => expect(result.current.widgets?.conv?.status).toBe("ok"));
    await fermo();
    expect(stato.letture.filter((l) => l.metricId === "leads_new")).toHaveLength(1);
    expect(stato.letture).toHaveLength(2);
    for (const id of ["a", "b", "c", "d", "e"]) expect(result.current.widgets?.[id]?.value).toBe(100);
    expect(result.current.widgets?.conv?.value).toBe(6);
  });

  it("due widget con lo stesso confronto: un valore e un confronto, e il numero di prima arriva a tutti e due", async () => {
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [
        kpi("a", { metric: "leads_new", compareTo: "prev_period" }),
        kpi("b", { metric: "leads_new", compareTo: "prev_period" }),
      ],
    };
    const { result } = montaEditor(layout);
    await waitFor(() => expect(result.current.widgets?.b?.meta?.previous_value).toBe(80));
    await fermo();
    expect(stato.letture).toHaveLength(2);
    expect(result.current.widgets?.a?.meta?.previous_value).toBe(80);
    expect(result.current.widgets?.a?.meta?.previous_from).toBeTruthy();
  });

  it("una formula con un importo che chi guarda non può vedere dice quello, non «divisione per zero»", async () => {
    stato.nascoste.add("revenue_total");
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [kpi("nascosta", { formula: "{revenue_total} / {opportunities_won}" }), kpi("impossibile", { formula: "{opportunities_won} / {quotes_count}" })],
    };
    const { result } = montaEditor(layout);
    await waitFor(() => expect(result.current.widgets?.impossibile?.status).toBe("ok"));
    await waitFor(() => expect(result.current.widgets?.nascosta?.status).toBe("ok"));
    expect(result.current.widgets?.nascosta).toMatchObject({ value: null, nonDisponibile: "Importi non visibili con i tuoi permessi" });
    expect(result.current.widgets?.impossibile?.value).toBeNull();
    expect(result.current.widgets?.impossibile?.nonDisponibile).toMatch(/divisione per zero/);
  });

  it("il confronto di un widget in errore non si chiede", async () => {
    stato.negate.add("leads_new");
    const layout: DashboardLayout = {
      globalFilters: { period: "this_month" },
      widgets: [kpi("a", { metric: "leads_new", compareTo: "prev_period" })],
    };
    const { result } = montaEditor(layout);
    await waitFor(() => expect(result.current.widgets?.a?.status).toBe("error"));
    await fermo();
    // Il confronto parte insieme al valore (non lo aspetta), quindi al più una volta; mai dopo l'errore.
    const dopoErrore = stato.letture.length;
    await fermo();
    expect(stato.letture.length).toBe(dopoErrore);
    expect(dopoErrore).toBeLessThanOrEqual(2);
  });
});

describe("su una dashboard salvata", () => {
  const layout: DashboardLayout = {
    globalFilters: { period: "this_month" },
    widgets: [
      kpi("lead", { metric: "leads_new", compareTo: "prev_period" }),
      kpi("lead2", { metric: "leads_new", compareTo: "prev_period" }),
      kpi("conv", { formula: "{opportunities_won} / {leads_new} * 100", compareTo: "prev_period" }),
    ],
  };

  it("le letture in più viaggiano col batch, senza doppioni", async () => {
    stato.conExtra = true;
    const { result } = montaVista(layout);
    await waitFor(() => expect(result.current.widgets?.conv?.status).toBe("ok"));
    expect(stato.batch).toHaveLength(1);
    // operandi: opportunities_won, leads_new; confronti: leads_new, opportunities_won
    expect(stato.batch[0].richieste).toHaveLength(4);
    const confronti = stato.batch[0].richieste!.filter((r) => r.f.period === "custom");
    expect(confronti).toHaveLength(2);
    for (const c of confronti) expect(typeof c.f.from === "string" && typeof c.f.to === "string").toBe(true);
  });

  it("se il database le restituisce, dopo il batch non parte nessuna richiesta", async () => {
    stato.conExtra = true;
    const { result } = montaVista(layout);
    await waitFor(() => expect(result.current.widgets?.conv?.meta?.previous_value).toBe(10));
    await fermo();
    expect(stato.letture).toHaveLength(0);
    expect(stato.batch).toHaveLength(1);
    expect(result.current.widgets?.lead?.meta?.previous_value).toBe(80);
    expect(result.current.widgets?.lead2?.meta?.previous_value).toBe(80);
    expect(result.current.widgets?.conv?.value).toBe(6);
  });

  it("con la funzione di oggi (niente `extra`) partono le singole, una per lettura, e i numeri sono gli stessi", async () => {
    const { result } = montaVista(layout);
    await waitFor(() => expect(result.current.widgets?.conv?.meta?.previous_value).toBe(10));
    await fermo();
    expect(stato.batch).toHaveLength(1);
    expect(stato.letture).toHaveLength(4);
    expect(result.current.widgets?.lead?.meta?.previous_value).toBe(80);
    expect(result.current.widgets?.lead2?.meta?.previous_value).toBe(80);
    expect(result.current.widgets?.conv?.value).toBe(6);
  });

  it("niente parte prima che il batch sia arrivato", async () => {
    stato.conExtra = true;
    const { result } = montaVista(layout);
    expect(stato.letture).toHaveLength(0);
    await waitFor(() => expect(result.current.widgets?.lead?.status).toBe("ok"));
    expect(stato.letture).toHaveLength(0);
  });
});

describe("Cruscotto: «da pagare nei prossimi 7 giorni» dai costi già letti", () => {
  it("stesse righe della richiesta di prima: non pagati con scadenza nella finestra, estremi compresi, in ordine di scadenza", () => {
    const costi = [
      { id: "c", due_date: "2026-12-24" },
      { id: "a", due_date: "2026-12-18" },
      { id: "ieri", due_date: "2026-12-17" },
      { id: "dopo", due_date: "2026-12-25" },
      { id: "senza", due_date: null },
      { id: "b", due_date: "2026-12-18" },
    ];
    expect(costiInScadenza(costi, "2026-12-18", "2026-12-24").map((c) => c.id)).toEqual(["a", "b", "c"]);
  });
});
