/**
 * Dashboard Studio — soglie e obiettivo sulle schede montate davvero, e nel pannello.
 *  - il colore del numero segue la fascia; in fascia «male» c'è icona + testo, non solo colore;
 *  - un valore assente o un errore restano neutri: nessun colore, nessun avviso, nessuna barretta;
 *  - una scheda senza i campi nuovi esce identica a prima;
 *  - il pannello scrive solo campi opzionali e li toglie quando si svuotano.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { DashboardWidget, ResolvedWidget, WidgetConfig } from "@/lib/dashboardBuilder/types";

// «Come si calcola» apre un popover che qui non serve.
vi.mock("@/components/dashboardBuilder/widgets/SpiegazioneMetrica", () => ({
  ComeSiCalcola: (): null => null,
  NotaValore: (): null => null,
  Variazione: (): null => null,
}));

import { KpiCard } from "@/components/dashboardBuilder/widgets/KpiCard";
import { StatTileWidget } from "@/components/dashboardBuilder/widgets/StatTileWidget";
import { ConfigSoglie } from "@/components/dashboardBuilder/builder/ConfigSoglie";

const ok = (value: number | null): ResolvedWidget => ({ status: "ok", value, breakdown: [], meta: {} as never });
const widget = (type: "kpi_card" | "stat_tile", config: WidgetConfig): DashboardWidget => ({ id: "w", type, x: 0, y: 0, w: 3, h: 2, config });
const COLORI = /emerald|amber|rose|green|red/;

afterEach(cleanup);

describe("scheda KPI", () => {
  const soglie = { low: 10, high: 25 };

  it("fascia bene: numero verde, nessun avviso", () => {
    const { container } = render(<KpiCard widget={widget("kpi_card", { title: "Margine", thresholds: soglie })} resolved={ok(30)} />);
    expect(screen.getByText("30").className).toMatch(/emerald/);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).toContain("In fascia buona");
  });

  it("fascia attenzione: numero ambra, detto anche a parole", () => {
    const { container } = render(<KpiCard widget={widget("kpi_card", { title: "Margine", thresholds: soglie })} resolved={ok(15)} />);
    expect(screen.getByText("15").className).toMatch(/amber/);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).toContain("In fascia di attenzione");
  });

  it("fascia male: numero rosso e avviso con icona e testo", () => {
    render(<KpiCard widget={widget("kpi_card", { title: "Margine", thresholds: soglie, format: { suffix: "%" } })} resolved={ok(4)} />);
    expect(screen.getByText("4%").className).toMatch(/rose/);
    const avviso = screen.getByRole("status");
    expect(avviso).toHaveTextContent("Sotto la soglia di 10%");
    expect(avviso.querySelector("svg")).not.toBeNull();
  });

  it("più basso è meglio: sopra la seconda soglia è male, con la soglia giusta nel testo", () => {
    render(<KpiCard widget={widget("kpi_card", { title: "Costo per contatto", thresholds: { low: 20, high: 40, lowerIsBetter: true } })} resolved={ok(55)} />);
    expect(screen.getByText("55").className).toMatch(/rose/);
    expect(screen.getByRole("status")).toHaveTextContent("Oltre la soglia di 40");
  });

  it("obiettivo: percentuale e barretta, neutre senza soglie", () => {
    const { container } = render(<KpiCard widget={widget("kpi_card", { title: "Venduto", target: 50000, format: { currency: "EUR", decimals: 0 } })} resolved={ok(41000)} />);
    expect(container.textContent).toContain("82% dell'obiettivo");
    expect(container.textContent).toContain("€ 50.000");
    const barra = screen.getByRole("progressbar");
    expect(barra).toHaveAttribute("aria-valuenow", "82");
    expect((barra.firstElementChild as HTMLElement).style.width).toBe("82%");
    expect(barra.innerHTML).not.toMatch(COLORI);
    expect(screen.getByText("€ 41.000").className).not.toMatch(COLORI);
  });

  it("oltre l'obiettivo la barretta si ferma a 100, la percentuale no", () => {
    const { container } = render(<KpiCard widget={widget("kpi_card", { title: "Venduto", target: 100 })} resolved={ok(130)} />);
    expect(container.textContent).toContain("130% dell'obiettivo");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("obiettivo zero: nessuna percentuale inventata", () => {
    const { container } = render(<KpiCard widget={widget("kpi_card", { title: "Venduto", target: 0 })} resolved={ok(130)} />);
    expect(container.textContent).not.toMatch(/obiettivo|Infinity|NaN/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("valore assente: «—» neutro, nessun avviso né barretta", () => {
    const { container } = render(
      <KpiCard widget={widget("kpi_card", { title: "Margine", target: 100, thresholds: soglie })} resolved={ok(null)} />,
    );
    const numero = screen.getByText("—");
    expect(numero.className).not.toMatch(COLORI);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(container.textContent).not.toMatch(/soglia|obiettivo|fascia/i);
  });

  it("in caricamento (nessun esito): come il valore assente", () => {
    render(<KpiCard widget={widget("kpi_card", { title: "Margine", target: 100, thresholds: soglie })} resolved={undefined} />);
    expect(screen.getByText("—").className).not.toMatch(COLORI);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("errore: nessun avviso di soglia, nessuna barretta", () => {
    const { container } = render(
      <KpiCard widget={widget("kpi_card", { title: "Margine", target: 100, thresholds: soglie })} resolved={{ status: "error", error: "Non riesco a leggere questo dato." }} />,
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(container.textContent).not.toMatch(/soglia|obiettivo/i);
  });

  it("senza i campi nuovi la scheda esce identica", () => {
    const base = render(<KpiCard widget={widget("kpi_card", { title: "Contatti" })} resolved={ok(100)} />).container.innerHTML;
    cleanup();
    const vuoti = render(<KpiCard widget={widget("kpi_card", { title: "Contatti", thresholds: undefined, target: undefined })} resolved={ok(100)} />).container.innerHTML;
    expect(vuoti).toBe(base);
    expect(base).not.toMatch(/progressbar|role="status"|data-fascia/);
    expect(base).toContain('class="text-2xl font-bold tabular-nums leading-tight tracking-tight"');
  });
});

describe("riquadro numero", () => {
  it("la fascia decide il tono del riquadro e l'avviso", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Scaduto", metric: "overdue_receivables", thresholds: { low: 10000, high: 50000 } })} resolved={ok(90000)} />);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/rose/);
    expect(screen.getByRole("status")).toHaveTextContent("Oltre la soglia di 50.000");
  });

  it("tono scelto a mano: il riquadro resta suo, la fascia la dice il numero", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Margine", tone: "info", thresholds: { low: 10, high: 25 } })} resolved={ok(30)} />);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/sky/);
    expect(screen.getByText("30").className).toMatch(/emerald/);
  });

  it("valore assente: riquadro neutro anche con soglie e obiettivo", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Margine", target: 10, thresholds: { low: 10, high: 25 } })} resolved={ok(null)} />);
    expect(container.innerHTML).not.toMatch(COLORI);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("il vecchio tono dal rapporto valore/obiettivo resta com'era", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Venduto", target: 100 })} resolved={ok(120)} />);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/emerald/);
  });

  it("più basso è meglio con il solo obiettivo: niente verde per chi lo supera", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Costi", target: 100, thresholds: { lowerIsBetter: true } })} resolved={ok(120)} />);
    expect((container.firstElementChild as HTMLElement).className).not.toMatch(COLORI);
    expect(container.textContent).toContain("120% dell'obiettivo");
  });

  it("senza i campi nuovi il riquadro non ha righe in più", () => {
    const { container } = render(<StatTileWidget widget={widget("stat_tile", { title: "Cassa" })} resolved={ok(5)} />);
    expect(container.innerHTML).not.toMatch(/progressbar|role="status"|data-fascia/);
  });
});

describe("pannello", () => {
  function Banco({ iniziale, onCfg }: { iniziale: WidgetConfig; onCfg: (c: WidgetConfig) => void }) {
    const [cfg, setLocale] = useState(iniziale);
    return (
      <ConfigSoglie
        cfg={cfg}
        setCfg={(patch) => { const nuovo = { ...cfg, ...patch }; setLocale(nuovo); onCfg(nuovo); }}
      />
    );
  }
  const scrivi = (etichetta: string, valore: string) => fireEvent.change(screen.getByLabelText(etichetta), { target: { value: valore } });

  it("scrive soglie e obiettivo, e li toglie quando si svuotano", () => {
    const onCfg = vi.fn();
    render(<Banco iniziale={{ metric: "revenue_real" }} onCfg={onCfg} />);
    expect(screen.getByText("Senza soglie il numero resta del colore normale.")).toBeInTheDocument();

    scrivi("Male sotto", "10");
    expect(onCfg).toHaveBeenLastCalledWith({ metric: "revenue_real", thresholds: { low: 10 } });
    expect(screen.getByRole("alert")).toHaveTextContent(/tutte e due/);

    scrivi("Bene da", "25");
    expect(onCfg).toHaveBeenLastCalledWith({ metric: "revenue_real", thresholds: { low: 10, high: 25 } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("soglie-riepilogo")).toHaveTextContent("Male sotto 10");

    scrivi("Bene da", "5");
    expect(screen.getByRole("alert")).toHaveTextContent(/più bassa della seconda/);

    scrivi("Male sotto", "");
    scrivi("Bene da", "");
    expect(onCfg.mock.lastCall![0].thresholds).toBeUndefined();

    scrivi("Obiettivo", "5000");
    expect(onCfg.mock.lastCall![0]).toMatchObject({ target: 5000, thresholds: { lowerIsBetter: false } });
    scrivi("Obiettivo", "0");
    expect(screen.getByRole("alert")).toHaveTextContent(/maggiore di zero/);
    scrivi("Obiettivo", "");
    expect(onCfg.mock.lastCall![0].target).toBeUndefined();
  });

  it("il verso nasce dal senso della metrica e si può cambiare", () => {
    const onCfg = vi.fn();
    render(<Banco iniziale={{ metric: "overdue_receivables" }} onCfg={onCfg} />);
    const interruttore = screen.getByRole("switch", { name: "Più basso è meglio" });
    expect(interruttore).toBeChecked();
    expect(screen.getByLabelText("Bene fino a")).toBeInTheDocument();
    expect(screen.getByLabelText("Male sopra")).toBeInTheDocument();

    fireEvent.click(interruttore);
    expect(onCfg).toHaveBeenLastCalledWith({ metric: "overdue_receivables", thresholds: { lowerIsBetter: false } });
    expect(screen.getByLabelText("Male sotto")).toBeInTheDocument();
  });
});
