import { formOptions } from "@/test/helpers/changeFormControl";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
const diritti = vi.hoisted(() => ({ esporta: true }));
vi.mock("@/hooks/useForecastReportsAuthorization", () => ({ useForecastReportsAuthorization: () => ({ forecast: true, scenarios: true, reports: true, reportDetail: true, reportExport: true, exportMovements: diritti.esporta }) }));
vi.mock("@/lib/csvExport", () => ({ exportToCSV: vi.fn() }));
vi.mock("recharts", () => {
  const Nothing = (): null => null;
  return {
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div>{children}</div>
    ),
    ComposedChart: ({
      onClick,
    }: {
      onClick?: (state: { activeTooltipIndex: number }) => void;
    }) => (
      <button onClick={() => onClick?.({ activeTooltipIndex: 0 })}>
        Grafico di verifica
      </button>
    ),
    Bar: Nothing,
    Area: Nothing,
    Line: Nothing,
    CartesianGrid: Nothing,
    ReferenceDot: Nothing,
    ReferenceLine: Nothing,
    ReferenceArea: Nothing,
    Tooltip: Nothing,
    XAxis: Nothing,
    YAxis: Nothing,
  };
});
import { ForecastWorkspace } from "@/components/forecast/ForecastWorkspace";
import { forecastFixture } from "@/test/fixtures/forecastDataset";
import { exportToCSV } from "@/lib/csvExport";
import type { ForecastDataset } from "@/hooks/useForecastLedger";
import { impostaLetturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
const click = (element: HTMLElement) => {
  fireEvent.mouseDown(element, { button: 0, ctrlKey: false });
  fireEvent.click(element);
};
function SearchSpy(): ReactNode {
  return <output data-testid="url">{useLocation().search}</output>;
}
const urlSearch = () => screen.getByTestId("url").textContent;
const advancedFilters = () =>
  click(screen.getByRole("button", { name: /Filtri avanzati/ }));
const mount = (data: ForecastDataset = forecastFixture, url = "/") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ForecastWorkspace data={data} onRefresh={vi.fn()} />
      <SearchSpy />
    </MemoryRouter>,
  );
const exported = (call = 0) => vi.mocked(exportToCSV).mock.calls[call][0];
const overdueSupplier = {
  id: "old-supplier",
  description: "Fornitore scaduto",
  counterparty: "",
  category: "fornitori" as const,
  direction: "out" as const,
  cents: 9_300_000,
  date: "2026-09-01",
  source: "Spesa registrata",
  href: "/azienda/costi",
  estimated: false,
};
beforeEach(() => {
  diritti.esporta = true;
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  impostaLetturaSenzaPrezzi(false);
});

describe("previsionale: schede e filtri comuni", () => {
  it("apre solo le stime incluse nel piano e conserva la vista di tutte le stime", () => {
    mount({
      ...forecastFixture,
      movements: [
        ...forecastFixture.movements,
        { ...overdueSupplier, id: "entro", description: "Stima inclusa", date: "2026-10-15", estimated: true },
        { ...overdueSupplier, id: "oltre", description: "Stima futura", date: "2027-01-15", estimated: true },
      ],
    }, "/?giorni=30");
    click(screen.getByRole("tab", { name: /Da sistemare/ }));
    click(screen.getByRole("button", { name: "Vedi Stime incluse" }));
    const fonti = () => screen.getAllByRole("link", { name: /Apri fonte:/ })
      .map((link) => link.getAttribute("aria-label"));
    expect(fonti()).toEqual(["Apri fonte: Stima inclusa"]);
    changeFormControl(screen.getByRole("combobox", { name: "Movimenti da mostrare" }), {
      target: { value: "stime" },
    });
    expect(fonti().sort()).toEqual(["Apri fonte: Stima futura", "Apri fonte: Stima inclusa"]);
  });
  it("opens and dismisses chart movements in a side panel", () => {
    mount();
    click(screen.getAllByRole("button", { name: "Grafico di verifica" })[0]);
    expect(
      screen.getByRole("dialog", { name: "Movimenti del periodo" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Apri fonte: Saldo materiali" }),
    ).toBeVisible();
    click(screen.getByRole("button", { name: "Chiudi il periodo" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("keeps advanced filters closed unless the URL contains advanced assumptions", () => {
    const view = mount();
    expect(
      screen.getByRole("button", { name: /Filtri avanzati/ }),
    ).toHaveAttribute("aria-expanded", "false");
    view.unmount();
    mount(forecastFixture, "/?categoria=clienti");
    expect(
      screen.getByRole("button", { name: /Filtri avanzati/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("combobox", { name: "Categoria" })).toHaveValue(
      "clienti",
    );
  });
  it("shows quality exclusions separately and opens the actual undated rows", () => {
    mount();
    // Il numero nel riepilogo porta alla scheda che li elenca (23/12/2026: niente più fascia gialla).
    click(screen.getByRole("button", { name: /^Da sistemare/ }));
    expect(
      screen.getByText(
        /Senza data, fuori piano: entrate 0,00.*uscite 500,00/,
      ),
    ).toBeVisible();
    click(screen.getByRole("button", { name: "Vedi Movimenti senza data" }));
    expect(screen.getByRole("tab", { name: "Movimenti" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("link", { name: "Apri fonte: Spesa senza scadenza" }),
    ).toBeVisible();
  });
  it("compares scenarios with an unavailable real delay and applies a simulation only", () => {
    const before = JSON.stringify(forecastFixture);
    mount(forecastFixture, "/?giorni=30");
    click(screen.getByRole("tab", { name: "Scenari" }));
    expect(
      screen.getByRole("button", { name: "Usa scenario Ritardo medio reale" }),
    ).toBeDisabled();
    expect(screen.getByText("Incassi oltre orizzonte")).toBeVisible();
    click(
      screen.getByRole("button", { name: "Usa scenario Incassi +30 giorni" }),
    );
    expect(urlSearch()).toContain("scenario=30");
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(JSON.stringify(forecastFixture)).toBe(before);
  });
  it("requires separate VAT opt-in and records the assumption in exports", () => {
    mount({
      ...forecastFixture,
      movements: [
        ...forecastFixture.movements,
        {
          ...forecastFixture.movements[0],
          id: "iva",
          estimated: true,
          source: "Stima IVA",
          description: "IVA preliminare",
        },
      ],
    });
    advancedFilters();
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported().find((r) => r.descrizione === "IVA preliminare")?.inclusione,
    ).toMatch(/Escluso/);
    click(
      screen.getByRole("button", { name: /Includi stima iva preliminare/i }),
    );
    expect(urlSearch()).toContain("iva-stimata=1");
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported(1).find((r) => r.descrizione === "IVA preliminare")?.inclusione,
    ).toBe("Incluso");
  });
  it("ignores invalid non-finite safety thresholds", () => {
    mount(forecastFixture, "/?soglia=Infinity");
    expect(
      screen.getByRole("spinbutton", { name: "Soglia di sicurezza in euro" }),
    ).toHaveValue(5000);
  });
  it("opens on the overview with every section in one bar", () => {
    mount();
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    for (const name of ["Scenari", "Settimane", "Movimenti", /Da sistemare/, "Incassato", "Fonti e ipotesi"])
      expect(screen.getByRole("tab", { name })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Marginalità" })).toBeNull();
    expect(screen.getByText("Ti mancano")).toBeVisible();
    expect(screen.getByText(/per restare sopra/)).toBeVisible();
    expect(screen.getByText("Incassi scaduti da sollecitare")).toBeVisible();
    expect(screen.getByText("Sotto la soglia dal 14 ott")).toBeVisible();
  });
  it("reads the tab and the filters from the URL and writes them back", () => {
    mount(forecastFixture, "/?scheda=settimane&giorni=30");
    expect(screen.getByRole("tab", { name: "Settimane" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("button", { name: "30 giorni" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    click(screen.getByRole("button", { name: "180 giorni" }));
    expect(urlSearch()).toContain("giorni=180");
    click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(urlSearch()).toBe("?scheda=settimane");
  });
  it("shows an unavailable opening balance instead of zero", () => {
    mount({
      ...forecastFixture,
      opening: { cents: null, source: "nessuna", updatedAt: null },
    });
    expect(
      screen.getAllByText("Non disponibile").length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByRole("link", { name: "Completa in Tesoreria" }),
    ).toHaveAttribute("href", "/azienda/tesoreria");
  });
  it("shows source failures in every tab with a retry, keeping the verdict", () => {
    const refresh = vi.fn();
    render(
      <MemoryRouter>
        <ForecastWorkspace
          data={{ ...forecastFixture, issues: ["F24", "Conti bancari"] }}
          onRefresh={refresh}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Previsione incompleta.");
    expect(screen.getByText("Sotto la soglia dal 14 ott")).toBeVisible();
    expect(
      screen.getByText(/Verifica prima di decidere: mancano F24/),
    ).toBeVisible();
    click(screen.getByRole("tab", { name: "Movimenti" }));
    // I motivi e «Riprova» si aprono toccando le parole accanto ai numeri (23/12/2026).
    click(screen.getByRole("button", { name: "Previsione incompleta." }));
    expect(screen.getByText(/Non si sono caricate: F24, Conti bancari/)).toBeVisible();
    click(screen.getByRole("button", { name: "Riprova il caricamento" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("dice a chi non vede i costi che gli acquisti senza fattura mancano dalle uscite", () => {
    const frase = /Gli acquisti ancora senza fattura non sono nelle uscite/;
    const view = mount();
    expect(screen.queryByText(frase)).toBeNull();
    view.unmount();
    impostaLetturaSenzaPrezzi(true);
    mount();
    // Il primo è quello del riepilogo, in cima; più sotto ce n'è uno anche nelle finestre di liquidità.
    click(screen.getAllByRole("button", { name: "Dati parziali" })[0]);
    expect(screen.getByText(frase)).toBeVisible();
  });
  it("exports the active scenario and declares excluded amounts", () => {
    mount();
    changeFormControl(
      screen.getByRole("combobox", { name: "Scenario incassi" }),
      {
        target: { value: "15" },
      },
    );
    click(screen.getByRole("button", { name: "Esporta piano" }));
    const rows = exported();
    expect(rows.find((r) => r.descrizione === "SAL commessa")).toMatchObject({
      data: "2026-10-31",
      ritardo_giorni: "15",
      importo: "15000.00",
      inclusione: "Incluso",
    });
    expect(
      rows.find((r) => r.descrizione === "Spesa senza scadenza")?.inclusione,
    ).toBe("Escluso: senza data");
    expect(
      rows.find((r) => r.descrizione === "Fattura scaduta")?.inclusione,
    ).toBe("Escluso: incasso scaduto da confermare");
  });
  it("uses the real average delay from the collected tab as a scenario", () => {
    mount({
      ...forecastFixture,
      collected: [
        { ...forecastFixture.collected[0], expectedDate: "2026-10-03" },
      ],
    });
    const option = formOptions().getByRole("option", {
      name: "Ritardo medio reale (10 giorni)",
    });
    expect(option).not.toBeDisabled();
    changeFormControl(
      screen.getByRole("combobox", { name: "Scenario incassi" }),
      {
        target: { value: "reale" },
      },
    );
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported().find((r) => r.descrizione === "SAL commessa"),
    ).toMatchObject({ data: "2026-10-26", ritardo_giorni: "10" });
  });
  it("requires an explicit assumption to include an overdue receipt", () => {
    mount();
    advancedFilters();
    click(screen.getByRole("button", { name: "Includi incassi scaduti" }));
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported().find((r) => r.descrizione === "Fattura scaduta"),
    ).toMatchObject({ data: "2026-10-14", inclusione: "Incluso" });
  });
  it("leaves overdue unpaid expenses out until the switch includes them", () => {
    mount({
      ...forecastFixture,
      movements: [...forecastFixture.movements, overdueSupplier],
    });
    advancedFilters();
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported().find((r) => r.descrizione === "Fornitore scaduto")?.inclusione,
    ).toBe("Escluso: uscita scaduta non segnata pagata");
    click(screen.getByRole("button", { name: "Includi uscite scadute" }));
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported(1).find((r) => r.descrizione === "Fornitore scaduto"),
    ).toMatchObject({ data: "2026-10-14", inclusione: "Incluso" });
  });
  it("lists what to fix and opens each list in Movimenti", () => {
    mount({
      ...forecastFixture,
      movements: [...forecastFixture.movements, overdueSupplier],
    });
    click(screen.getByRole("tab", { name: /Da sistemare/ }));
    expect(screen.getByText("Uscite scadute non segnate pagate")).toBeVisible();
    expect(screen.getByRole("link", { name: "Apri Spese" })).toHaveAttribute(
      "href",
      "/azienda/costi",
    );
    click(screen.getByRole("button", { name: "Vedi Movimenti senza data" }));
    expect(screen.getByRole("tab", { name: "Movimenti" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("link", { name: "Apri fonte: Spesa senza scadenza" }),
    ).toHaveAttribute("href", "/azienda/costi");
  });
  it("shows weeks below the threshold and opens that week's movements", () => {
    mount(forecastFixture, "/?scheda=settimane");
    const table = screen.getByRole("table", {
      name: "Piano settimanale con minimo giornaliero e saldo finale",
    });
    expect(within(table).getAllByText("sotto soglia").length).toBeGreaterThan(
      0,
    );
    click(screen.getByRole("button", { name: "Apri movimenti 14 ott" }));
    expect(screen.getByText(/Periodo 14 ott – 20 ott/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Apri fonte: SAL commessa" }),
    ).toHaveAttribute("href", "/azienda/ordini/example");
  });
  it("sorts the movements by amount", () => {
    mount(forecastFixture, "/?scheda=movimenti");
    changeFormControl(
      screen.getByRole("combobox", { name: "Ordina movimenti" }),
      {
        target: { value: "importo-desc" },
      },
    );
    const links = screen
      .getAllByRole("link", { name: /Apri fonte/ })
      .map((l) => l.getAttribute("aria-label"));
    expect(links[0]).toBe("Apri fonte: SAL commessa");
  });
  it("filters every tab by category from the common bar", () => {
    mount();
    advancedFilters();
    changeFormControl(screen.getByRole("combobox", { name: "Categoria" }), {
      target: { value: "clienti" },
    });
    expect(urlSearch()).toContain("categoria=clienti");
    expect(screen.getByText(/Vista filtrata/)).toBeVisible();
    click(screen.getByRole("tab", { name: "Movimenti" }));
    expect(
      screen.queryByRole("link", { name: "Apri fonte: Saldo materiali" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "Apri fonte: SAL commessa" }),
    ).toBeVisible();
  });
  it("moves a single receipt only in simulation and restores it", () => {
    mount(forecastFixture, "/?scheda=movimenti");
    const grid = screen.getByRole("region", { name: "Movimenti" });
    expect(grid).toHaveClass("overflow-x-auto");
    expect(within(grid).getByRole("table")).toHaveClass("whitespace-nowrap");
    for (const name of ["Controparte", "Commessa", "Fonte", "Stato", "Simulazione", "Note"]) {
      expect(within(grid).getByRole("columnheader", { name })).toBeVisible();
    }
    const row = screen.getByLabelText("Sposta incasso: SAL commessa").closest("tr")!;
    expect(row.cells).toHaveLength(within(grid).getAllByRole("columnheader").length);
    expect(row.querySelector("p, br")).toBeNull();
    changeFormControl(screen.getByLabelText("Sposta incasso: SAL commessa"), {
      target: { value: "2026-11-20" },
    });
    expect(screen.getByText("Data spostata")).toBeVisible();
    expect(
      JSON.parse(localStorage.getItem("forecast-spostamenti-v1:forecast-qa")!),
    ).toEqual({ customer: "2026-11-20" });
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(exported().find((r) => r.descrizione === "SAL commessa")?.data).toBe(
      "2026-11-20",
    );
    click(screen.getByRole("button", { name: "Ripristina" }));
    expect(screen.queryByText("Data spostata")).toBeNull();
  });
  it("conserva i filtri ma non esporta movimenti o piano quando il CSV è negato", () => {
    diritti.esporta = false;
    mount(forecastFixture, "/?scheda=movimenti");
    expect(screen.getByRole("combobox", { name: "Direzione movimenti" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Esporta piano" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Esporta vista" })).toBeNull();
    expect(exportToCSV).not.toHaveBeenCalled();
  });
  it("exports all filtered rows without changing the whole plan export", () => {
    mount(forecastFixture, "/?scheda=movimenti");
    changeFormControl(
      screen.getByRole("combobox", { name: "Direzione movimenti" }),
      { target: { value: "out" } },
    );
    click(screen.getByRole("button", { name: "Esporta vista" }));
    const filtered = exported();
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((r) => r.direzione === "Uscita")).toBe(true);
    click(screen.getByRole("button", { name: "Esporta piano" }));
    expect(
      exported(1).find((r) => r.descrizione === "SAL commessa"),
    ).toBeDefined();
  });
  it("stores the safety threshold separately for each company", () => {
    const first = mount();
    changeFormControl(
      screen.getByRole("spinbutton", { name: "Soglia di sicurezza in euro" }),
      { target: { value: "1200" } },
    );
    first.unmount();
    mount({ ...forecastFixture, companyId: "other-company" });
    expect(
      screen.getByRole("spinbutton", { name: "Soglia di sicurezza in euro" }),
    ).toHaveValue(5000);
    cleanup();
    mount();
    expect(
      screen.getByRole("spinbutton", { name: "Soglia di sicurezza in euro" }),
    ).toHaveValue(1200);
  });
  it("retains collected receipts and points margins to the jobs page", () => {
    mount(forecastFixture, "/?scheda=incassato");
    expect(
      screen.getByRole("link", { name: "Apri fonte: Incasso registrato" }),
    ).toHaveAttribute("href", "/azienda/prima-nota");
    click(screen.getByRole("tab", { name: "Fonti e ipotesi" }));
    expect(
      screen.getByRole("link", { name: "Commesse → Marginalità" }),
    ).toHaveAttribute("href", "/azienda/ordini?tab=marginalita");
  });
});

describe("Dashboard di cassa", () => {
  it("offre 365 giorni e confronta una spesa senza alterare dati o filtri", async () => {
    mount();
    click(screen.getByRole("button", { name: "365 giorni" }));
    expect(urlSearch()).toContain("giorni=365");
    click(screen.getByRole("button", { name: "Simula un pagamento" }));
    const dialog = within(await screen.findByRole("dialog"));
    const amount = dialog.getByRole("textbox", { name: /Importo/ });
    fireEvent.change(amount, { target: { value: "-100" } });
    expect(dialog.getByRole("alert")).toBeVisible();
    fireEvent.change(amount, { target: { value: "500,75" } });
    expect(
      dialog.getByRole("row", { name: /Saldo finale/ }).textContent,
    ).toContain("12.499,25");
    expect(
      dialog.getByRole("row", { name: /Ti mancano/ }).textContent,
    ).toContain("7.500,75");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(urlSearch()).toBe("?giorni=365");
    expect(
      screen.getByRole("button", { name: /^Saldo finale 13.000/ }),
    ).toBeVisible();
  });
  it("apre i movimenti dal calendario e naviga fra i mesi", async () => {
    mount();
    click(screen.getByRole("button", { name: "Mese successivo" }));
    expect(screen.getByText(/novembre 2026/i)).toBeVisible();
    click(screen.getByRole("button", { name: "Mese precedente" }));
    click(screen.getByRole("button", { name: /^14 ott 2026 Entrate/ }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(
      sheet.getByRole("link", { name: "Apri fonte: Saldo materiali" }),
    ).toBeVisible();
    expect(
      sheet.queryByRole("link", { name: "Apri fonte: SAL commessa" }),
    ).toBeNull();
  });
  it("isola i movimenti della commessa scelta e le sole entrate dal KPI", () => {
    mount({
      ...forecastFixture,
      movements: forecastFixture.movements.map((m, i) =>
        i === 0 ? { ...m, orderId: "ordine", orderLabel: "Cantiere Alfa" } : m,
      ),
    });
    click(screen.getByRole("button", { name: /^Cantiere Alfa/ }));
    expect(urlSearch()).toContain("commessa=ordine");
    expect(
      screen.getByRole("link", { name: "Apri fonte: Saldo materiali" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Apri fonte: SAL commessa" }),
    ).toBeNull();
    click(screen.getByRole("button", { name: "Azzera filtri" }));
    click(screen.getByRole("tab", { name: "Panoramica" }));
    click(screen.getByRole("button", { name: /^Entrate 15.000/ }));
    expect(
      screen.getByRole("link", { name: "Apri fonte: SAL commessa" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Apri fonte: Saldo materiali" }),
    ).toBeNull();
  });
});

it("distingue il rientro di oggi da un secondo calo e applica lo scenario prudente", () => {
  mount({
    ...forecastFixture,
    opening: { ...forecastFixture.opening, cents: -10000 },
    movements: forecastFixture.movements.slice(0, 2).map((m, i) => ({
      ...m,
      date: i === 1 ? "2026-10-14" : "2026-10-16",
    })),
  });
  expect(screen.getByText(/primo rientro previsto 14 ott/)).toBeVisible();
  click(screen.getByRole("tab", { name: "Scenari" }));
  click(screen.getByRole("button", { name: /^Prudente/ }));
  expect(urlSearch()).toContain("scenario=15");
  expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

it("il confronto a 60 giorni conserva la simulazione e la scheda Tesoreria",()=>{
 mount(forecastFixture,"/azienda/tesoreria?tab=previsioni");
 const panel=within(screen.getByRole("region",{name:"Simulazione liquidità"}));
 changeFormControl(screen.getByRole("combobox",{name:"Scenario incassi"}),{target:{value:"30"}});
 click(panel.getByText(/60 giorni/));
 expect(urlSearch()).toContain("tab=previsioni");
 expect(urlSearch()).toContain("scenario=30");
 expect(urlSearch()).toContain("giorni=60");
 expect(screen.getByRole("button",{name:"60 giorni"})).toHaveAttribute("aria-pressed","true");
});
