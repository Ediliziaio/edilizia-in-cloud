import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { OrderFinancialOverview } from "@/components/orders/OrderFinancialOverview";
const state = vi.hoisted(() => ({
  pending: false, error: false, costs: 400, margin: 600, pct: 60, commissions: 0, revenue: 1000, variazioni: 0, hook: vi.fn(),
  previsto: { costo: 300, lavorazioni: 3, lavorazioniSenzaPrevisto: 0, isLoading: false, isError: false },
  daPagare: 150,
  impegno: 0,
}));
vi.mock('@/hooks/useImpegniAcquisti', () => ({ useImpegniAcquisti: () => ({ data: { impegno: state.impegno }, isSuccess: true, isError: false }) }));
vi.mock("@/hooks/useOrderEconomicsBase", () => ({ useOrderEconomicsBase: (...args: unknown[]) => {
  state.hook(...args);
  const canShowMargin = state.costs > 0 && state.revenue > 0;
  return {
    isPending: state.pending,
    isError: state.error,
    actual: { costs: state.costs, margin: state.margin, marginPct: state.pct, commissions: state.commissions,
      revenue: state.revenue, approvedVariations: state.variazioni,
      purchases: 250, warehouseMaterials: 0, labor: 150, directCosts: 0, errors: 0, mileageReimbursements: 0 },
    quality: {
      canShowMargin,
      status: canShowMargin ? "ready" : "missing",
      label: canShowMargin ? "Dati attendibili" : "Dati da completare",
      issues: canShowMargin ? [] : [{ code: "no_registered_costs", label: "Nessun costo registrato" }],
    },
  };
} }));
vi.mock("@/hooks/useCostoPrevistoCommessa", () => ({ useCostoPrevistoCommessa: () => state.previsto }));
afterEach(cleanup);
beforeEach(() => {
  Object.assign(state, { pending: false, error: false, costs: 400, margin: 600, pct: 60, commissions: 0, daPagare: 150, revenue: 1000, variazioni: 0, impegno: 0,
    previsto: { costo: 300, lavorazioni: 3, lavorazioniSenzaPrevisto: 0, isLoading: false, isError: false } });
  state.hook.mockClear();
});
function mount(extra: Partial<ComponentProps<typeof OrderFinancialOverview>> = {}) {
  const props: ComponentProps<typeof OrderFinancialOverview> = { salConfermato: 500, quadro: { pagato: 270, daPagare: state.daPagare, pagamentoScaduto: 0 }, orderId: "order", totalAmount: 1000, vatRate: 22, items: [], installments: [], collectedGross: 200, cashTotalGross: 1220, canViewAmounts: true, canViewMargins: true, onOpenEconomics: vi.fn(), onOpenPayments: vi.fn(), ...extra };
  render(<OrderFinancialOverview {...props} />);
  return props;
}
const cella = (nome: string) => {
  const cash = ["Incassato","Pagato","Saldo di cassa","Da incassare su fatture"].includes(nome);
  const toggle = screen.queryByRole("button",{name:cash ? /^Cassa/ : "Economia",pressed:false});
  if(toggle) fireEvent.click(toggle);
  return screen.getByRole("cell", { name: `Apri dettagli: ${{ 'Costi sostenuti': 'Costi registrati', 'Margine reale': 'Margine su SAL' }[nome] ?? nome}` });
};

describe("La commessa in numeri: previsto e reale", () => {
  it("mostra il lordo dalle quote e le due aliquote nel riepilogo del contratto", () => {
    mount({ totalAmount: 495432.79, vatRate: 14.7336, totalePattuitoConIvaMista: 568428 });
    expect(cella("Contratto")).toHaveTextContent("568.428,00");
    expect(cella("Contratto")).toHaveTextContent("IVA mista 10% e 22%");
  });

  it("previsto: contratto IVA inclusa, costo e margine previsti dalle lavorazioni", () => {
    mount();
    expect(cella("Contratto")).toHaveTextContent("1.220,00");
    expect(cella("Contratto")).toHaveTextContent("IVA inclusa 1.220,00");
    expect(cella("Costo previsto")).toHaveTextContent("300,00");
    expect(cella("Margine previsto")).toHaveTextContent("700,00");
    expect(cella("Margine previsto")).toHaveTextContent("70,0%");
  });

  it("reale: costi sostenuti col da pagare, margine reale con lo scarto sul previsto, incassato", () => {
    const props = mount();
    expect(cella("Costi sostenuti")).toHaveTextContent("400,00");
    expect(cella("Pagato")).toHaveTextContent("Da pagare 150,00");
    expect(cella("Margine reale")).toHaveTextContent("100,00");
    expect(cella("Margine reale")).toHaveTextContent("20,0%");
    expect(cella("Costi sostenuti")).toHaveTextContent("Oltre il previsto di 100,00");
    expect(screen.queryByText(/A fine lavori/)).toBeNull();
    expect(cella("Incassato")).toHaveTextContent("200,00");
    expect(cella("Incassato")).toHaveTextContent("Residuo contratto 1.020,00");
    fireEvent.click(cella("Margine reale"));
    expect(props.onOpenEconomics).toHaveBeenCalledOnce();
    fireEvent.click(cella("Incassato"));
    expect(props.onOpenPayments).toHaveBeenCalledOnce();
  });

  it("UX-26: i costi restano visibili anche senza un ricavo definito", () => {
    state.revenue = 0; state.costs = 570;
    mount({ totalAmount: 0, cashTotalGross: 0 });
    expect(cella("Costi sostenuti")).toHaveTextContent("570,00");
    expect(cella("Costi sostenuti")).toHaveTextContent("Sui costi registrati");
    expect(cella("Margine reale")).toHaveTextContent("—");
  });

  it("le provvigioni entrano nel previsto (si conoscono alla firma)", () => {
    state.commissions = 50;
    mount();
    expect(cella("Costo previsto")).toHaveTextContent("350,00");
  });

  it("a costi registrati zero mostra l’assenza dei dati, senza segnare tutto pagato", () => {
    state.costs = 0;
    state.daPagare = 0;
    mount();
    expect(cella("Costi sostenuti")).toHaveTextContent("Nessun costo registrato");
    expect(cella("Costi sostenuti")).not.toHaveTextContent("Tutto pagato");
  });

  it("previsto parziale: lo dice, e senza lavorazioni con un costo non inventa un margine", () => {
    state.previsto = { ...state.previsto, lavorazioniSenzaPrevisto: 2 };
    mount();
    expect(cella("Costo previsto")).toHaveTextContent("Budget incompleto · 2 di 3 lavorazioni da verificare");
    cleanup();
    state.previsto = { ...state.previsto, costo: 0 };
    mount();
    expect(cella("Margine previsto")).toHaveTextContent("—");
    expect(cella("Margine reale")).not.toHaveTextContent("A fine lavori");
  });

  it("a metà lavori: quanto previsto è già speso e il margine stimato a fine lavori", () => {
    state.costs = 120; state.margin = 880; state.pct = 88;
    mount();
    expect(cella("Costi sostenuti")).toHaveTextContent("Speso il 40% del previsto · restano 180,00");
    expect(screen.getByRole("progressbar", { name: "Previsto già speso" })).toHaveAttribute("aria-valuenow", "40");
    expect(cella("Margine reale")).toHaveTextContent("380,00");
    expect(screen.queryByText(/A fine lavori/)).toBeNull();
  });

  it("di cosa sono fatti i costi sostenuti", () => {
    mount();
    expect(cella("Costi sostenuti")).toHaveTextContent("400,00");
    expect(cella("Saldo di cassa")).toHaveTextContent("-70,00");
  });

  it("le varianti approvate entrano nel ricavo di previsto e stima, come nel margine reale", () => {
    state.revenue = 1200; state.variazioni = 200; state.margin = 800;
    mount();
    expect(cella("Contratto")).toHaveTextContent("varianti +200,00");
    expect(cella("Margine previsto")).toHaveTextContent("900,00");
    expect(screen.queryByText(/A fine lavori/)).toBeNull();
  });

  it("niente da pagare: lo dice", () => {
    state.daPagare = 0;
    mount();
    expect(cella("Pagato")).toHaveTextContent("Da pagare 0,00");
  });

  it.each(["loading", "error", "missing"] as const)("non mostra margini reali falsi: %s", condition => {
    state.pending = condition === "loading"; state.error = condition === "error"; state.costs = condition === "missing" ? 0 : 400;
    mount();
    expect(cella("Margine reale")).toHaveTextContent("—");
    expect(cella("Margine reale")).not.toHaveTextContent("60%");
  });

  it("senza permesso sui margini: niente costi né margini, query spente", () => {
    mount({ canViewMargins: false });
    expect(screen.queryByRole("cell", { name: "Apri dettagli: Margine su SAL" })).toBeNull();
    expect(screen.queryByRole("cell", { name: "Apri dettagli: Costo previsto" })).toBeNull();
    expect(state.hook).toHaveBeenCalledWith("order", 1000, [], false);
    expect(screen.queryByText("Pagato")).toBeNull();
  });
  it('distingue i costi registrati dagli impegni già inclusi nel margine', () => {
    state.impegno = 100;
    mount();
    expect(cella("Costi registrati")).toHaveTextContent("300,00");
    expect(screen.getByRole("button",{name:/Ordini aperti/})).toHaveTextContent("100,00");
    expect(cella("Margine su SAL")).toHaveTextContent("200,00");
  });

  it("non trasforma il contratto in ricavo maturato e separa il credito dalle rate", () => {
    state.previsto.lavorazioniSenzaPrevisto = 1;
    mount({salConfermato:null, fatture:{fatturato:350,incassato:200,residuo:150}});
    expect(cella("Margine previsto")).toHaveTextContent("—");
    expect(cella("Margine su SAL")).toHaveTextContent("—");
    expect(cella("Da incassare su fatture")).toHaveTextContent("150,00");
    expect(cella("Incassato")).toHaveTextContent("1.020,00");
    expect(screen.queryByText(/Oltre il previsto/)).toBeNull();
  });

  it("col permesso sui margini ma non sui costi: niente «da pagare»", () => {
    mount({ canViewCosts: false });
    expect(cella("Costi e impegni")).not.toHaveTextContent("Da pagare");
    expect(screen.queryByText("Pagato")).toBeNull();
  });

  it("senza permesso sugli importi: niente contratto né incassi", () => {
    mount({ canViewAmounts: false });
    expect(screen.queryByRole("cell", { name: "Apri dettagli: Incassato" })).toBeNull();
    expect(screen.queryByRole("cell", { name: "Apri dettagli: Contratto" })).toBeNull();
  });

  it("non monta la fascia per un ruolo senza visibilità finanziaria", () => {
    mount({ canViewAmounts: false, canViewMargins: false });
    expect(screen.queryByRole("region", { name: "Riepilogo economico commessa" })).toBeNull();
  });

  it.each([{ installmentsLoading: true }, { installmentsError: true }])("non dichiara incassi prima di caricarli", s => {
    mount(s);
    expect(screen.queryByRole("progressbar", { name: "Percentuale incassata" })).toBeNull();
    expect(cella("Incassato")).not.toHaveTextContent("Da incassare");
  });

  it("apre lavorazioni, acquisti, SAL e pagamenti fornitori dalla rispettiva cella", () => {
    state.impegno=10;
    const azioni = {onOpenBudget:vi.fn(), onOpenOrders:vi.fn(), onOpenSal:vi.fn(), onOpenCosts:vi.fn()};
    mount({...azioni,rateSal:{incassato:200,residuo:410}});
    expect(cella("Ultimo SAL confermato")).toHaveTextContent("410,00");
    fireEvent.click(screen.getByRole("button",{name:/Ordini aperti/}));
    for (const nome of ["Costo previsto","Ultimo SAL confermato","Pagato"]) fireEvent.click(cella(nome));
    for (const apri of Object.values(azioni)) expect(apri).toHaveBeenCalledOnce();
  });

  it("sospende il saldo se il fatturato netto non quadra con incassi e residui", () => {
    mount({fatture:{fatturato:2259169.87,incassato:2600698.79,residuo:120471.08}});
    expect(cella("Incassato")).toHaveTextContent("462.000,00");
    expect(cella("Saldo di cassa")).toHaveTextContent("—");
  });

  it("non mostra un saldo quando il quadro dei pagamenti è assente", () => {
    mount({quadro:null});
    expect(cella("Saldo di cassa")).toHaveTextContent("—");
    expect(cella("Pagato")).toHaveTextContent("—");
  });

  it("non trasforma IVA zero in 22%", () => {
    mount({ vatRate: 0, cashTotalGross: 1000 });
    expect(cella("Contratto")).toHaveTextContent("1.000,00");
  });
});

// 18/12/2026, ORD-2026-001 di Demo 2: +4.699,80 € (16,8%) in testata con un subappalto da 28.000 €
// a contratto e maturato zero, mentre la previsione a fine lavori in Economia diceva sotto −23.000 €.
describe("subappalti a contratto non ancora maturati", () => {
  const demo = () => { state.revenue = 28000; state.costs = 23300.2; state.margin = 4699.8; state.pct = 16.8; };

  it("budget completo ma già sforato dal firmato: sotto il margine previsto scrive dove si arriva a fine lavori", () => {
    demo(); state.previsto = { ...state.previsto, costo: 23300.2 };
    const props = mount({ totalAmount: 28000, subappaltiNonMaturati: 28000 });
    expect(cella("Margine previsto")).toHaveTextContent("4.699,80");
    expect(cella("Margine previsto")).toHaveTextContent("A fine lavori ≈ -23.300,20 € · -83,2%");
    expect(cella("Margine previsto")).toHaveTextContent("Contati 28.000,00 € di subappalti a contratto non ancora maturati");
    expect(cella("Margine previsto")).not.toHaveTextContent("Se i costi restano quelli previsti");
    fireEvent.click(cella("Margine previsto"));
    expect(props.onOpenEconomics).toHaveBeenCalledOnce();
  });

  it("budget incompleto: non promette un margine, dice «al massimo» e rimanda a Economia", () => {
    demo(); state.previsto = { ...state.previsto, costo: 5000, lavorazioniSenzaPrevisto: 2 };
    const props = mount({ totalAmount: 28000, subappaltiNonMaturati: 28000, onOpenBudget: vi.fn() });
    expect(cella("Margine previsto")).toHaveTextContent("—");
    expect(cella("Margine previsto")).toHaveTextContent("A fine lavori al massimo -23.300,20 € · -83,2%");
    expect(cella("Margine previsto")).toHaveTextContent("Completa il budget nelle lavorazioni");
    fireEvent.click(cella("Margine previsto"));
    expect(props.onOpenEconomics).toHaveBeenCalledOnce();
    expect(props.onOpenBudget).not.toHaveBeenCalled();
  });

  it("nessuna lavorazione con un costo previsto: «al massimo» anche senza previsto", () => {
    demo(); state.previsto = { ...state.previsto, costo: 0 };
    mount({ totalAmount: 28000, subappaltiNonMaturati: 28000 });
    expect(cella("Margine previsto")).toHaveTextContent("A fine lavori al massimo -23.300,20 €");
  });

  it("il firmato che sta dentro il previsto non cambia niente: è già nel budget", () => {
    state.costs = 120; state.margin = 880;
    mount({ subappaltiNonMaturati: 100 });
    expect(cella("Margine previsto")).toHaveTextContent("Se i costi restano quelli previsti");
    expect(screen.queryByText(/A fine lavori/)).toBeNull();
  });

  it("senza permesso sui costi il dato non entra nella stima", () => {
    demo(); state.previsto = { ...state.previsto, costo: 23300.2 };
    mount({ totalAmount: 28000, subappaltiNonMaturati: 28000, canViewCosts: false });
    expect(screen.queryByText(/A fine lavori/)).toBeNull();
  });
});

it("mostra due righe senza espansioni e separa cassa ed economia", () => {
  mount({canViewCosts:true});
  expect(document.querySelector("details")).toBeNull();
  expect(screen.getAllByRole("row")).toHaveLength(2);
  expect(screen.getByText("Reale")).toBeVisible();
  expect(screen.getAllByText("Imponibile")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button",{name:"Cassa"}));
  expect(screen.getAllByRole("row")).toHaveLength(2);
  expect(screen.getAllByText("IVA inclusa")).toHaveLength(2);
  expect(screen.getByText("Saldo di cassa")).toBeVisible();
});
it("non considera finale un SAL parziale su cantiere chiuso", () => {
  mount({chiusa:true,canViewCosts:true,salConfermato:500});
  expect(cella("Margine finale")).toHaveTextContent("Verifica SAL finale e costi");
});
