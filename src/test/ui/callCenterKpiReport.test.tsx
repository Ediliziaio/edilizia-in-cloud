/**
 * Report Call Center a schermo: senza dati si legge «—», mai «0%», e non c'è
 * colore di giudizio; la riga del team è sui totali.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { CallCenterKPISection } from "@/components/reporting/callcenter/CallCenterKPISection";
import { OperatoriRanking } from "@/components/reporting/callcenter/OperatoriRanking";
import { CallCenterInsights } from "@/components/reporting/callcenter/CallCenterInsights";
import { CallCenterTrendChart } from "@/components/reporting/callcenter/CallCenterTrendChart";
import { AdsCallCenterReportPanel } from "@/components/reporting/ads-callcenter/AdsCallCenterReportPanel";
import { aggregaKpiTeam } from "@/lib/reporting/callCenterNumeri";
import { summarizeAdsCallCenterReportRows } from "@/lib/reporting/adsCallCenterReport";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useAdsCallCenterReport", () => ({
  useAdsCallCenterReport: () => ({ rows: [] as unknown[], totals: summarizeAdsCallCenterReportRows([]), isLoading: false, error: null as string | null }),
}));

function operatore(parziale: Partial<CallCenterKPI>): CallCenterKPI {
  return {
    operatore_id: "op", nome_operatore: "Operatore", email_operatore: "",
    lead_assegnati: 0, lead_lavorati: 0, pct_lead_lavorati: null, lead_contattati: 0, tasso_contatto: null,
    tentativi_totali: 0, tentativi_per_contatto: null, avg_speed_to_lead_min: null, median_speed_to_lead_min: null,
    pct_entro_5min: null, pct_entro_1ora: null, pct_oltre_24ore: null, appuntamenti_fissati: 0,
    tasso_app_su_contattati: null, tasso_app_su_assegnati: null, show_up_count: 0, tasso_show_up: null,
    durata_media_min: null, chiamate_per_giorno: 0, giorni_lavorati: 0,
    ...parziale,
  };
}

const anna = operatore({
  operatore_id: "a", nome_operatore: "Anna Grande",
  lead_assegnati: 200, lead_lavorati: 180, lead_contattati: 90, tentativi_totali: 400, appuntamenti_fissati: 30, show_up_count: 24,
  pct_lead_lavorati: 90, tasso_contatto: 50, tentativi_per_contatto: 4.44, tasso_app_su_contattati: 33.3,
  tasso_app_su_assegnati: 15, tasso_show_up: 80, avg_speed_to_lead_min: 10, median_speed_to_lead_min: 6,
  pct_entro_5min: 40, durata_media_min: 4, chiamate_per_giorno: 40, giorni_lavorati: 20,
});
const bruno = operatore({
  operatore_id: "b", nome_operatore: "Bruno Piccolo",
  lead_assegnati: 4, lead_lavorati: 2, lead_contattati: 2, tentativi_totali: 2, appuntamenti_fissati: 2, show_up_count: 0,
  pct_lead_lavorati: 50, tasso_contatto: 100, tentativi_per_contatto: 1, tasso_app_su_contattati: 100,
  tasso_app_su_assegnati: 50, tasso_show_up: 0, avg_speed_to_lead_min: 300, median_speed_to_lead_min: 300,
  pct_entro_5min: 0, durata_media_min: 10, chiamate_per_giorno: 1, giorni_lavorati: 2,
});
// Lead assegnati ma nessuno lavorato: quasi tutti i tassi non hanno divisore.
const fermo = operatore({ operatore_id: "c", nome_operatore: "Carla Ferma", lead_assegnati: 5, pct_lead_lavorati: 0 });

/** La scheda che contiene un titolo. */
function scheda(titolo: string) {
  return screen.getByText(titolo).closest(".dato") as HTMLElement;
}

describe("callCenterKpi a schermo: schede del report", () => {
  it("senza appuntamenti lo show-up è «—», senza rosso", () => {
    render(<CallCenterKPISection kpi={fermo} isLoading={false} />);
    const showUp = scheda("Show-Up Rate");
    expect(within(showUp).getByText("—")).toBeInTheDocument();
    expect(within(showUp).queryByText("0%")).toBeNull();
    expect(showUp).not.toHaveAttribute("data-tono");

    const contatto = scheda("Contatto sui lead lavorati");
    expect(within(contatto).getByText("—")).toBeInTheDocument();
    expect(contatto).not.toHaveAttribute("data-tono");

    // Zero lavorati su 5 assegnati è uno zero vero: resta rosso.
    const lavorati = scheda("Lead Lavorati");
    expect(within(lavorati).getByText("0%")).toBeInTheDocument();
    expect(lavorati).toHaveAttribute("data-tono", "urgente");
  });

  it("il contatto dice su cosa è calcolato e dà anche quello sui lead", () => {
    render(<CallCenterKPISection kpi={anna} isLoading={false} />);
    const contatto = scheda("Contatto sui lead lavorati");
    expect(within(contatto).getByText("50%")).toBeInTheDocument();
    fireEvent.click(within(contatto).getByRole("button", { name: /^Note su/ }));
    expect(screen.getAllByText(/90 contattati su 180 lavorati · 45% dei lead assegnati/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Tasso di Contatto")).toBeNull();
  });

  it("le schede del team mostrano i tassi sui totali", () => {
    render(<CallCenterKPISection kpi={aggregaKpiTeam([anna, bruno])} isLoading={false} />);
    expect(within(scheda("Show-Up Rate")).getByText("75%")).toBeInTheDocument(); // 24 su 32, non (80+0)/2
    expect(within(scheda("Contatto sui lead lavorati")).getByText("50,5%")).toBeInTheDocument();
  });
});

describe("callCenterKpi a schermo: classifica operatori", () => {
  it("la riga del team è sui totali e chi non ha dati mostra «—»", () => {
    render(<OperatoriRanking kpiList={[anna, bruno, fermo]} isLoading={false} />);
    const team = screen.getByText("Totale team").closest("tr") as HTMLElement;
    const celle = within(team).getAllByRole("cell").map((c) => c.textContent);
    expect(celle[2]).toBe("209"); // lead sommati
    expect(celle[4]).toBe("50.5%"); // 92 contattati su 182 lavorati; la media dei tassi darebbe 75%
    expect(celle[10]).toBe("75%"); // show-up 24 su 32
    expect(screen.queryByText("Media Team")).toBeNull();

    const riga = screen.getAllByText("Carla Ferma").map((n) => n.closest("tr")).find(Boolean) as HTMLElement;
    const ferma = within(riga).getAllByRole("cell").map((c) => c.textContent);
    expect(ferma[4]).toBe("—"); // contatto
    expect(ferma[10]).toBe("—"); // show-up
    expect(riga.innerHTML).not.toContain("null");
    expect(within(riga).getAllByRole("cell")[4].innerHTML).not.toContain("red");
  });
});

describe("callCenterKpi a schermo: insight, trend e campagne", () => {
  it("nessun allarme né elogio su tassi che non esistono", () => {
    const { container } = render(<CallCenterInsights kpi={operatore({ lead_assegnati: 3, appuntamenti_fissati: 0 })} />);
    expect(container.textContent ?? "").not.toMatch(/Show-Up|contatto|appuntament/i);
  });

  it("il trend chiama il tasso col suo universo: risposte sulle chiamate", () => {
    render(
      <CallCenterTrendChart
        isLoading={false}
        data={[
          { giorno: "2026-12-01", giorno_label: "01/12", giorno_settimana: "Tue", nr_chiamate: 10, nr_contatti: 0, nr_appuntamenti: 0, tasso_contatto: 0, tasso_appuntamento: null },
          { giorno: "2026-12-02", giorno_label: "02/12", giorno_settimana: "Wed", nr_chiamate: 0, nr_contatti: 0, nr_appuntamenti: 0, tasso_contatto: null, tasso_appuntamento: null },
        ]}
      />,
    );
    expect(screen.getByText("Risposte ogni 100 chiamate")).toBeInTheDocument();
    expect(screen.queryByText("Tasso di contatto")).toBeNull();
    const riga = screen.getByText("01/12").closest("tr") as HTMLElement;
    const celle = within(riga).getAllByRole("cell");
    expect(celle[5].textContent).toBe("0%"); // dieci chiamate, nessuna risposta: zero vero
    expect(celle[6].textContent).toBe("—"); // nessuna risposta: appuntamenti su risposte non esiste
    expect(celle[6].className).not.toContain("red");
  });

  it("senza lead dalle campagne il pannello non scrive 0% né 0 min", () => {
    const { container } = render(<AdsCallCenterReportPanel provider="all" daysBack={31} />);
    const testo = container.textContent ?? "";
    expect(testo).not.toContain("(0%)"); // «Lead chiamati 0 (0%)» senza lead era falso
    expect(testo).not.toContain("0 min");
    expect(testo).toContain("Speed to lead —");
    expect(testo).toContain("% App. su lead —");
  });
});
