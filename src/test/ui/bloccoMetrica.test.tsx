/** Numeri e grafici delle metriche, con lo stesso aspetto e le stesse regole dei riquadri delle quattro pagine. */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NumeroMetrica, RiquadroMetrica } from "@/components/dashboard/BloccoMetrica";
import type { BreakdownRow, DashboardWidget, ResolvedWidget, WidgetConfig, WidgetType } from "@/lib/dashboardBuilder/types";

const m = vi.hoisted(() => ({ permessi: { isAdmin: true } as Record<string, boolean>, riprova: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@tanstack/react-query", async (vera) => ({ ...(await vera<object>()), useQueryClient: () => ({ refetchQueries: m.riprova }) }));

const w = (type: WidgetType, config: WidgetConfig): DashboardWidget => ({ id: "w", type, x: 0, y: 0, w: 6, h: 4, config });
const ok = (value: number | null, breakdown: BreakdownRow[] = [], previous_value?: number | null): ResolvedWidget => ({
  status: "ok", value, breakdown, meta: { metric_id: "x", aggregation: "sum", breakdown_dim: "none", period_from: null, period_to: null, generated_at: "2026-12-23T10:00:00Z", ...(previous_value !== undefined ? { previous_value } : {}) },
});
const mostra = (ui: ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
const riga = (key: string, label: string, value: number) => ({ key, label, value });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 23, 12)); m.permessi = { isAdmin: true }; m.riprova.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("un numero", () => {
  it("ha il nome, gli euro, il periodo, l'IVA e quanto è cambiato", () => {
    mostra(<NumeroMetrica widget={w("kpi_card", { metric: "payments_real", compareTo: "prev_period" })} esito={ok(5100, [], 4000)} />);
    const link = screen.getByRole("link", { name: /Costi pagati/ });
    expect(link).toHaveAttribute("href", "/azienda/costi");
    expect(link).toHaveTextContent("5.100 €");
    expect(link).toHaveTextContent("Ultimi 30 giorni · IVA esclusa");
    // spendere di più non è una buona notizia
    expect(within(link).getByText(/27,5%/)).toHaveClass("text-red-700");
  });

  it("una fotografia di oggi non finge di seguire il periodo", () => {
    mostra(<NumeroMetrica widget={w("kpi_card", { metric: "orders_open", title: "Cantieri aperti" })} esito={ok(29)} />);
    expect(screen.getByRole("link", { name: /Cantieri aperti/ })).toHaveTextContent("29");
    expect(screen.getByText("A oggi")).toBeInTheDocument();
  });

  it("un dato che manca è un trattino, un dato non letto lo dice: mai uno zero", () => {
    const { rerender } = mostra(<NumeroMetrica widget={w("kpi_card", { metric: "ad_spend" })} esito={ok(null)} />);
    expect(screen.getByText("—")).toBeInTheDocument();
    rerender(<MemoryRouter><NumeroMetrica widget={w("kpi_card", { metric: "ad_spend" })} esito={{ status: "error", error: "timeout" }} /></MemoryRouter>);
    expect(screen.getByText("—")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Non letto/ }));
    expect(m.riprova).toHaveBeenCalled();
    rerender(<MemoryRouter><NumeroMetrica widget={w("kpi_card", { metric: "ad_spend" })} esito={{ status: "skipped", reason: "loading" }} /></MemoryRouter>);
    expect(screen.queryByText("—")).toBeNull();
    expect(screen.queryByText("0 €")).toBeNull();
  });

  it("con un obiettivo dice a che punto è", () => {
    mostra(<NumeroMetrica widget={w("progress", { metric: "contracts_value", target: 50000 })} esito={ok(36200)} />);
    expect(screen.getByText("72% di 50.000 €")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "72");
  });

  it("una formula di una dashboard vecchia resta com'era", () => {
    mostra(<NumeroMetrica widget={w("kpi_card", { formula: "{opportunities_won} / {leads_new} * 100", title: "Conversione", format: { suffix: "%", decimals: 1 } })} esito={ok(12.34)} />);
    expect(screen.getByText("Conversione")).toBeInTheDocument();
    expect(screen.getByText("12,3%")).toBeInTheDocument();
  });

  it("chi non può aprire la pagina delle righe vede il numero senza collegamento", () => {
    m.permessi = { isAdmin: false, canViewOrders: false };
    mostra(<NumeroMetrica widget={w("kpi_card", { metric: "orders_open" })} esito={ok(3)} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("3")).toBeInTheDocument();
  });
});

describe("un grafico", () => {
  it("mese per mese copre dodici mesi, anche quelli a zero", () => {
    mostra(<RiquadroMetrica widget={w("chart_bar", { metric: "contracts_value", breakdown: "month", title: "Contratti mese per mese" })} esito={ok(17, [riga("2026-10", "ott 26", 5000), riga("2026-12", "dic 26", 12000)])} />);
    const riquadro = screen.getByRole("region", { name: /Contratti mese per mese\s*·\s*ultimi 12 mesi, IVA esclusa/ });
    expect(within(riquadro).getAllByRole("row")).toHaveLength(13);
    expect(within(riquadro).getByRole("row", { name: /dic/ })).toHaveTextContent("12.000 €");
    expect(within(riquadro).getByRole("row", { name: /nov/ })).toHaveTextContent("0 €");
  });

  it("per categoria è un elenco di barre, dalla più grande; chi non ha un nome lo dice", () => {
    mostra(<RiquadroMetrica widget={w("chart_bar", { metric: "customers_top", breakdown: "customer", title: "Clienti" })} esito={ok(null, [riga("a", "Marco Bianchi", 3000), { key: null as unknown as string, label: "Cliente", value: 10000 }])} />);
    const voci = screen.getAllByRole("listitem");
    expect(voci[0]).toHaveTextContent("Senza cliente");
    expect(voci[0]).toHaveTextContent("10.000 €");
    expect(voci[1]).toHaveTextContent("Marco Bianchi");
  });

  it("ad anello mostra le parti, il totale e le altre insieme", () => {
    const righe = ["Uno", "Due", "Tre", "Quattro", "Cinque", "Sei", "Sette"].map((nome, i) => riga(nome, nome, 7 - i));
    mostra(<RiquadroMetrica widget={w("chart_pie", { metric: "contracts_signed", breakdown: "source", title: "Per fonte" })} esito={ok(28, righe)} />);
    expect(screen.getByRole("img")).toHaveAccessibleName(/28/);
    const voci = screen.getAllByRole("listitem");
    expect(voci).toHaveLength(6);
    expect(voci[0]).toHaveTextContent("Uno725%");
    expect(voci[5]).toHaveTextContent("Altre 23");
  });

  it("senza niente da contare lo dice; se la lettura non riesce si può riprovare", () => {
    const { rerender } = mostra(<RiquadroMetrica widget={w("chart_bar", { metric: "bank_inflows", breakdown: "month", title: "Banca" })} esito={ok(0, [])} />);
    expect(screen.getByText("Ancora nessun movimento negli ultimi 12 mesi")).toBeInTheDocument();
    rerender(<MemoryRouter><RiquadroMetrica widget={w("chart_bar", { metric: "ad_spend", breakdown: "source", title: "Banca" })} esito={{ status: "error", error: "timeout" }} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(m.riprova).toHaveBeenCalled();
  });

  it("una nota si legge come testo, senza eseguire quello che c'è scritto", () => {
    mostra(<RiquadroMetrica widget={w("text_markdown", { title: "Promemoria", markdown: "**Lunedì** riunione <img src=x onerror=alert(1)>" })} esito={undefined} />);
    expect(screen.getByRole("region", { name: "Promemoria" })).toHaveTextContent("Lunedì riunione");
    expect(document.querySelector("img")).toBeNull();
  });
});
