import * as autorizzazioni from "@/hooks/useForecastReportsAuthorization";
/** Chi non ha «Importi di vendita» vede «—» e il motivo: mai zero, mai un totale a metà (24/12/2026). */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GraficoEntrateUscite } from "@/components/charts/grafici/GraficoEntrateUscite";
import { AndamentoAnno } from "@/components/cruscotto/economico/AndamentoAnno";
import { SoldiInArrivo } from "@/components/cruscotto/economico/SoldiInArrivo";
import { altriNumeri } from "@/components/cruscotto/economico/altriNumeri";
import { NumeroMetrica, RiquadroMetrica } from "@/components/dashboard/BloccoMetrica";
import { ForecastWorkspace } from "@/components/forecast/ForecastWorkspace";
import { IncassiPerSettimanaVista } from "@/components/scadenzario/IncassiPerSettimana";
import { RiepilogoPeriodo } from "@/components/scadenzario/RiepilogoPeriodo";
import { StrisciaMesi } from "@/components/scadenzario/StrisciaMesi";
import { italiano } from "@/lib/campo/lingua/traduttore";
import type { ColonnaSoldi } from "@/lib/cruscotto/soldiInArrivo";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";
import type { ForecastDataset } from "@/lib/finance/caricaPrevisionale";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";
import type { RiepilogoPeriodo as Riepilogo } from "@/lib/finance/riepilogoPeriodoTipi";
import { numeriInCima } from "@/pages/azienda/ComeStiamoAndando";
import { forecastFixture } from "@/test/fixtures/forecastDataset";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false, canViewForecast: true }) }));
const previsione = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@/hooks/useForecastLedger", () => ({ useForecastLedger: () => ({ data: previsione.data, isPending: false, isError: false }) }));
vi.mock("@tanstack/react-query", async (vera) => ({ ...(await vera<object>()), useQueryClient: () => ({ refetchQueries: vi.fn() }) }));

afterEach(cleanup);
const MOTIVO = "Importi non visibili con i tuoi permessi";
const nel = (ui: ReactNode) => <MemoryRouter>{ui}</MemoryRouter>;
const niente = (): void => {};
/** Nessuno zero in euro sullo schermo: è l'errore che questa prova tiene fuori. */
const senzaZeri = () => expect(document.body.textContent).not.toMatch(/(^|[^\d.,])0(,00)?\s*€/);

describe("Cruscotto economico", () => {
  it("in cima: incassato «—» col motivo, lo scaduto dice quante rate e non quanto", () => {
    render(nel(Object.entries(numeriInCima({
      t: italiano,
      dati: { finance: { revenueThisMonth: 0, revenuePrevMonth: 0, collectedInPeriod: null, collectedPrevPeriod: null }, financeError: null, vendutoError: null, companyTargets: null, isLoading: false } as never,
      periodo: "Ultimi 30 giorni", scaduto: { totale: null, quanti: 3, caricando: false, fontiMancanti: [] },
      margini: { dati: null, caricando: false, errore: false }, conAcquisito: false, conMargini: false, onAcquisito: niente,
    })).map(([id, numero]) => <div key={id}>{numero}</div>)));
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(new RegExp(MOTIVO)).length).toBeGreaterThanOrEqual(2);
    senzaZeri();
  });

  it("l'anno: senza nessuna cifra visibile una frase, non un grafico piatto", () => {
    render(nel(<AndamentoAnno mesi={[{ key: "2026-11", mese: "nov", acquisito: 0, incassato: null }, { key: "2026-12", mese: "dic", acquisito: 0, incassato: null }]} conAcquisito={false} attesa={false} errore={false} onRiprova={niente} />));
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    senzaZeri();
  });

  it("soldi in arrivo: quello che esce resta, quello che entra è «—»", () => {
    const colonne: ColonnaSoldi[] = [{ id: "30", entrate: null, uscite: 400, resta: null, saldo: null }];
    render(nel(<><SoldiInArrivo colonne={colonne} attesa={false} nonLetto={false} onRiprova={niente} />
      {Object.entries(altriNumeri({ t: italiano, colonne, attesa: false, nonLette: false, fatture: false })).map(([id, n]) => <div key={id} data-testid={id}>{n}</div>)}</>));
    expect(screen.getByTestId("entrate-30")).toHaveTextContent(new RegExp(`—.*${MOTIVO}`));
    // non «Serve il saldo del conto in banca»: non manca niente da inserire
    expect(screen.getByTestId("saldo-30")).toHaveTextContent(new RegExp(`—.*${MOTIVO}`));
    expect(screen.getByTestId("uscite-30")).toHaveTextContent("400 €");
    expect(screen.getAllByText(MOTIVO).length).toBeGreaterThanOrEqual(3);
    senzaZeri();
  });
});

describe("Previsionale di cassa", () => {
  const rata = (id: string, date: string | null): ForecastMovement => ({
    id: `rata:${id}`, description: `Rata ${id}`, counterparty: "Marco Bianchi", category: "clienti", direction: "in", cents: 0, importoNascosto: true,
    date, source: "Rata commessa", href: "/azienda/ordini/o1", estimated: false,
  });
  const dati: ForecastDataset = {
    ...forecastFixture, importiNascosti: true, issues: ["Rate da incassare"],
    nascosti: { movements: [rata("A", "2026-09-01"), rata("B", null), rata("C", "2026-10-20")], collected: [] },
  };
  const apri = (url: string) => render(<MemoryRouter initialEntries={[url]}><ForecastWorkspace data={dati} onRefresh={niente} /></MemoryRouter>);

  it("«Da sistemare»: le rate si contano, il totale che le comprende è «—»", () => {
    apri("/?scheda=da-sistemare");
    const riga = (nome: string) => screen.getByRole("button", { name: `Vedi ${nome}` }).parentElement!.parentElement!;
    expect(riga("Incassi scaduti")).toHaveTextContent("Incassi scaduti · 2 · —");
    // una spesa e una rata senza data
    expect(riga("Movimenti senza data")).toHaveTextContent("Movimenti senza data · 2 · —");
    expect(screen.getByRole("button", { name: /^Da sistemare/ })).toHaveTextContent("2");
    // in cima: quanti movimenti sì, quanto no
    expect(screen.getByRole("button", { name: /^Entrate/ })).toHaveTextContent(new RegExp(`—\\s*2 movimenti · ${MOTIVO}`));
    // un elenco vuoto vale zero per tutti
    expect(riga("Stime incluse")).toHaveTextContent(/Stime incluse · 0 · 0,00\s€/);
  });

  it("nell'elenco la rata c'è con la sua data e «—»; le uscite restano com'erano", () => {
    apri("/?scheda=movimenti");
    const riga = (nome: string) => screen.getByRole("link", { name: nome }).closest("tr")!;
    expect(riga("Rata C")).toHaveTextContent(/20 ott 2026.*—/);
    expect(riga("Saldo materiali")).toHaveTextContent(/−12\.000,00/);
    expect(screen.getByText("Entrate:").closest("span")).toHaveTextContent("Entrate: —");
    expect(screen.getByText("Uscite:").closest("span")).toHaveTextContent(/12\.000,00/);
    senzaZeri();
  });

  it("una revoca degli scenari vale anche per il collegamento diretto con importi nascosti", () => {
    const permessi = vi.spyOn(autorizzazioni, "useForecastReportsAuthorization").mockReturnValue({
      forecast: true, scenarios: false, reports: false, reportDetail: false, reportExport: false, exportMovements: false,
    });
    try {
      apri("/?scheda=scenari");
    } finally {
      permessi.mockRestore();
    }
    expect(screen.getByRole("tab", { name: /Panoramica/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("rowheader", { name: /^Incassi puntuali/ })).toBeNull();
    expect(screen.queryByRole("tab", { name: /Scenari/ })).toBeNull();
    expect(screen.queryByText("Confronta scenari")).toBeNull();
  });

  it("scenari e settimane: saldi e fabbisogno «—», non «Non disponibile»", () => {
    apri("/?scheda=scenari");
    // saldo minimo, fabbisogno, saldo finale e incassi oltre orizzonte
    expect(within(screen.getByRole("rowheader", { name: /^Incassi puntuali/ }).closest("tr")!).getAllByText("—").length).toBeGreaterThanOrEqual(4);
    cleanup();
    apri("/?scheda=settimane");
    expect(screen.queryByText("Non disponibile")).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThan(5);
  });

  it("incassi per settimana: la rata è nel suo gruppo, senza cifra e senza un parziale", () => {
    previsione.data = dati;
    render(nel(<IncassiPerSettimanaVista />));
    const gruppo = screen.getByRole("link", { name: "Rata B" }).closest("details")!;
    expect(gruppo).toHaveTextContent(/1 incasso/);
    expect(gruppo).toHaveTextContent(/^Senza data.*Rata B.*—/);
    expect(document.body.textContent).not.toMatch(/Già fatturato|Rate non fatturate/);
    senzaZeri();
  });
});

describe("Scadenzario", () => {
  const s = (n: number, importo: number | null) => ({ n, importo });
  const riepilogo: Riepilogo = {
    entrate: { totale: s(4, null), saldato: s(0, 0), aperto: s(4, null), scaduto: s(1, null) },
    uscite: { totale: s(2, 500), saldato: s(1, 100), aperto: s(1, 400), scaduto: s(0, 0) },
    arretrato: { entrate: s(2, null), uscite: s(1, 90) },
    linguette: { aperte: 5, tutte: 6, da_incassare: 4, da_pagare: 1, scadute: 1, pagate: 1 },
    troncato: false,
  };

  it("i riquadri: da incassare e saldo «—», da pagare con la cifra; si filtrano lo stesso", () => {
    render(<RiepilogoPeriodo riepilogo={riepilogo} attivo={null} conArretrato onScegli={niente} settimana={{ incassare: s(1, null), pagare: s(1, 70), troncato: false, oggi: 0 }} />);
    const bottone = (nome: RegExp) => screen.getByRole("button", { name: nome });
    expect(bottone(/^Da incassare/)).toHaveTextContent(new RegExp(`—.*${MOTIVO}`));
    expect(bottone(/^Da pagare/)).toHaveTextContent("400 €");
    expect(bottone(/^Saldo netto atteso/)).toHaveTextContent("—");
    expect(bottone(/^Arretrato/)).toHaveTextContent(/—.*90/);
    // sul telefono l'importo ha il segno davanti: senza importo, niente «+—»
    expect(bottone(/^Arretrato/).textContent).not.toMatch(/\+[^\d]*—/);
    expect(bottone(/^Questa settimana/)).toHaveTextContent(/—.*70/);
    for (const nome of [/^Da incassare/, /^Saldo netto atteso/, /^Arretrato/, /^Questa settimana/]) expect(bottone(nome)).toBeEnabled();
    senzaZeri();
  });

  it("la striscia dei mesi e il grafico non chiamano zero quello che non si vede", () => {
    const mesi = Array.from({ length: 12 }, (_, i) => ({ entrate: i === 11 ? null : 0, uscite: i === 11 ? 2500 : 0 }));
    render(<StrisciaMesi anno={2026} mesi={mesi} meseScelto={12} annoScelto={false} onMese={niente} onAnno={niente} onCambiaAnno={niente} />);
    expect(screen.getByRole("button", { name: new RegExp(`^Dicembre 2026: entrate —, uscite 2\\.?500,00.*${MOTIVO}`) })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Tutto il 2026: entrate —, uscite 2\.?500,00/ })).toBeEnabled();
    cleanup();
    render(<GraficoEntrateUscite dati={[{ month: "nov", entrate: null, uscite: 100 }, { month: "dic", entrate: null, uscite: 2500 }]} />);
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(document.body.textContent).toMatch(/2\.?600/);
    senzaZeri();
  });
});

describe("Dashboard personali", () => {
  it("un numero che non si può vedere è «—» col motivo; uno zero vero resta zero col suo periodo", () => {
    const widget: DashboardWidget = { id: "w", type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config: { metric: "revenue_total", title: "Venduto" } };
    const esito = (value: number | null): ResolvedWidget => ({
      status: "ok", value, breakdown: [],
      meta: { metric_id: "revenue_total", aggregation: "sum", breakdown_dim: "none", period_from: null, period_to: null, generated_at: "2026-12-24T10:00:00Z" },
    });
    render(nel(<NumeroMetrica widget={widget} esito={esito(null)} />));
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    senzaZeri();
    cleanup();
    render(nel(<NumeroMetrica widget={widget} esito={esito(0)} />));
    expect(document.body.textContent).toMatch(/0(,00)?\s*€/);
    expect(screen.queryByText(MOTIVO)).toBeNull();
  });

  it("un grafico di soli importi nascosti dice perché, non «nessun movimento»", () => {
    const widget: DashboardWidget = { id: "w", type: "chart_bar", x: 0, y: 0, w: 6, h: 4, config: { metric: "customers_top", breakdown: "customer", title: "Clienti" } };
    const esito: ResolvedWidget = {
      status: "ok", value: null, breakdown: [{ key: "a", label: "Marco Bianchi", value: null }, { key: "b", label: "Anna Verdi", value: null }],
      meta: { metric_id: "customers_top", aggregation: "sum", breakdown_dim: "customer", period_from: null, period_to: null, generated_at: "2026-12-24T10:00:00Z" },
    };
    render(nel(<RiquadroMetrica widget={widget} esito={esito} />));
    expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    senzaZeri();
  });
});
