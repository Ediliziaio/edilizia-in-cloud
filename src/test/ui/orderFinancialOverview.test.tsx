import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { OrderFinancialOverview } from "@/components/orders/OrderFinancialOverview";
const state = vi.hoisted(() => ({
  controlli: [] as { codice: string; ids: string[]; frase: string; spiegazione: string }[],
  budgetAssente:false, pending: false, error: false, costs: 400, margin: 600, pct: 60, commissions: 0, revenue: 1000, variazioni: 0, hook: vi.fn(),
  previsto: { senzaBudgetPersonale: undefined as number | undefined, costo: 300, lavorazioni: 3, lavorazioniSenzaPrevisto: 0, isLoading: false, isError: false, perLavorazione: [] as { id: string; nome: string }[] },
  daPagare: 150,
  impegno: 0,
}));
vi.mock('@/hooks/useImpegniAcquisti', () => ({ useImpegniAcquisti: () => ({ data: { impegno: state.impegno, registrato: 250 - state.impegno }, isSuccess: true, isError: false }) }));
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
      status: state.budgetAssente ? "partial" : canShowMargin ? "ready" : "missing",
      label: canShowMargin ? "Dati attendibili" : "Dati da completare",
      issues: state.budgetAssente ? [{code:"labor_without_budget",label:"Manodopera senza costo previsto"}] : canShowMargin ? [] : [{ code: "no_registered_costs", label: "Nessun costo registrato" }],
    },
  };
} }));
vi.mock("@/hooks/useCostoPrevistoCommessa", () => ({ useCostoPrevistoCommessa: () => state.previsto }));
vi.mock("@/hooks/useAffidabilitaConto", () => ({ useAffidabilitaConto: () => ({ esito: { controlli: state.controlli, nonControllati: [] as never[] } }) }));
vi.mock("@/hooks/useMerceDaFatturare", () => ({ useMerceDaFatturare: () => ({ data: { bolle: 1, importo: 110, importoFuori: 0 } }) }));
afterEach(cleanup);
beforeEach(() => {
  Object.assign(state, { budgetAssente:false, pending: false, error: false, costs: 400, margin: 600, pct: 60, commissions: 0, daPagare: 150, revenue: 1000, variazioni: 0, impegno: 0,
    previsto: { costo: 300, lavorazioni: 3, lavorazioniSenzaPrevisto: 0, isLoading: false, isError: false } });
  state.controlli = [];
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
    state.revenue = 495432.79;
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
    expect(cella("Margine reale")).toHaveTextContent("Da calcolare");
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
    expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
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

  it("«Con IVA» cambia contratto e SAL, non costi e margini, e resta scelto", () => {
    localStorage.removeItem("commessa-numeri-con-iva");
    mount();
    const costi = cella("Costi registrati").textContent;
    const margine = cella("Margine previsto").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Con IVA" }));
    expect(screen.getByRole("button", { name: "Con IVA" })).toHaveAttribute("aria-pressed", "true");
    expect(cella("Contratto con IVA")).toHaveTextContent("1.220,00");
    expect(cella("Contratto con IVA")).toHaveTextContent("Imponibile 1.000,00");
    expect(cella("Costi registrati").textContent).toBe(costi);
    expect(cella("Margine previsto").textContent).toBe(margine);
    expect(screen.getAllByText("Costi e margini senza IVA")).toHaveLength(2);
    expect(localStorage.getItem("commessa-numeri-con-iva")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Senza IVA" }));
    expect(cella("Contratto")).toHaveTextContent("IVA inclusa 1.220,00");
  });

  it("di cosa sono fatti i costi sostenuti", () => {
    mount();
    expect(cella("Costi sostenuti")).toHaveTextContent("400,00");
    expect(cella("Saldo di cassa")).toHaveTextContent("-70,00");
  });

  it("le varianti approvate entrano nel ricavo di previsto e stima, come nel margine reale", () => {
    state.revenue = 1200; state.variazioni = 200; state.margin = 800;
    mount();
    expect(cella("Contratto")).toHaveTextContent("lavori extra +200,00");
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
    // Mentre carica o se la lettura fallisce resta il trattino: «da calcolare» sarebbe un'altra cosa.
    expect(cella("Margine reale")).toHaveTextContent(condition === "missing" ? "Da calcolare" : "—");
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
    expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
    expect(cella("Margine su SAL")).toHaveTextContent("Da calcolare");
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
    expect(cella("Saldo di cassa")).toHaveTextContent("Da riconciliare");
  });

  it("non mostra un saldo quando il quadro dei pagamenti è assente", () => {
    mount({quadro:null});
    expect(cella("Saldo di cassa")).toHaveTextContent("—");
    expect(cella("Pagato")).toHaveTextContent("—");
  });

  it("commessa senza importo e senza budget: dice cosa fare e il clic ci porta", () => {
    state.revenue = 0; state.costs = 0; state.previsto = { ...state.previsto, costo: 0, lavorazioniSenzaPrevisto: 3 };
    const onSetAmount = vi.fn(); const onOpenBudget = vi.fn();
    const props = mount({ totalAmount: 0, cashTotalGross: 0, salConfermato: null, salAssenti: true, fattureAssenti: true, puoCompletare: true, onSetAmount, onOpenBudget });
    expect(cella("Contratto")).toHaveTextContent("Importo da definire");
    expect(cella("Contratto")).not.toHaveTextContent("0,00");
    fireEvent.click(cella("Contratto"));
    expect(onSetAmount).toHaveBeenCalledOnce();
    expect(props.onOpenPayments).not.toHaveBeenCalled();
    expect(cella("Costo previsto")).toHaveTextContent("Completa il budget");
    fireEvent.click(cella("Costo previsto"));
    expect(onOpenBudget).toHaveBeenCalledOnce();
    expect(cella("Ultimo SAL confermato")).toHaveTextContent("Nessun SAL");
    expect(cella("Costi registrati")).toHaveTextContent("0,00");
    expect(screen.getByRole("table")).not.toHaveTextContent("—");
  });

  it("chi non può modificare legge che manca, senza un invito che non può seguire", () => {
    state.revenue = 0; state.previsto = { ...state.previsto, costo: 0, lavorazioniSenzaPrevisto: 3 };
    const props = mount({ totalAmount: 0, cashTotalGross: 0 });
    expect(cella("Contratto")).toHaveTextContent("Importo da definire");
    expect(cella("Contratto")).not.toHaveTextContent("Inserisci il totale");
    fireEvent.click(cella("Contratto"));
    expect(props.onOpenPayments).toHaveBeenCalledOnce();
    expect(cella("Costo previsto")).toHaveTextContent("Da completare");
    expect(cella("Costo previsto")).not.toHaveTextContent("Completa il budget");
  });

  it("un SAL non confermato o fatture non leggibili non diventano «Nessuno»", () => {
    mount({ salConfermato: null, fatture: null });
    expect(cella("Ultimo SAL confermato")).toHaveTextContent("—");
    expect(cella("Da incassare su fatture")).not.toHaveTextContent("Nessuna fattura");
  });

  it("fuori dalla Panoramica è una riga sola: si apre con un clic e resta aperto", () => {
    const props: ComponentProps<typeof OrderFinancialOverview> = { salConfermato: 500, quadro: { pagato: 270, daPagare: 0, pagamentoScaduto: 0 }, orderId: "order", totalAmount: 1000, vatRate: 22, items: [], installments: [], collectedGross: 200, cashTotalGross: 1220, canViewAmounts: true, canViewMargins: true, onOpenEconomics: vi.fn(), onOpenPayments: vi.fn() } satisfies ComponentProps<typeof OrderFinancialOverview>;
    const vista = render(<OrderFinancialOverview {...props} suUnaRiga />);
    expect(screen.getAllByRole("cell")).toHaveLength(6);
    expect(screen.getByRole("cell", { name: "Apri dettagli: Contratto" })).toHaveTextContent("1.000,00");
    expect(screen.queryByText("La commessa in numeri")).not.toBeInTheDocument();
    const apri = screen.getByRole("button", { name: "Espandi: Riepilogo economico commessa" });
    expect(apri).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(apri);
    expect(screen.getByText("La commessa in numeri")).toBeVisible();
    expect(screen.getByRole("button", { name: "Riduci: Riepilogo economico commessa" })).toHaveFocus();
    // Passando dalla Panoramica (sempre intero, senza pulsante) la scelta resta.
    vista.rerender(<OrderFinancialOverview {...props} suUnaRiga={false} />);
    expect(screen.queryByRole("button", { name: /^(Riduci|Espandi)/ })).not.toBeInTheDocument();
    vista.rerender(<OrderFinancialOverview {...props} suUnaRiga />);
    expect(screen.getByRole("button", { name: /^Riduci/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("costi registrati: la stessa percentuale intera o su una riga, e gli ordini aperti restano a parte", () => {
    state.costs = 210; state.impegno = 60;
    for (const suUnaRiga of [false, true]) {
      mount({ suUnaRiga });
      expect(screen.getByRole("cell", { name: "Apri dettagli: Costi registrati" })).toHaveTextContent("50%");
      cleanup();
    }
    mount();
    // 150 € su 300 €: restano 150 €. I 60 € già ordinati si leggono in testata.
    expect(cella("Costi registrati")).toHaveTextContent("Speso il 50% del previsto · restano 150,00");
    expect(screen.getByRole("button", { name: /Ordini aperti/ })).toHaveTextContent("60,00");
    // In «Cassa» si parla di soldi mossi: gli ordini aperti non c'entrano.
    fireEvent.click(screen.getByRole("button", { name: /^Cassa/ }));
    expect(screen.queryByRole("button", { name: /Ordini aperti/ })).not.toBeInTheDocument();
  });

  it("su una riga il reale sta sotto il suo previsto, con la quota della cifra che si legge", () => {
    state.costs = 210; state.impegno = 60;
    mount({ suUnaRiga: true });
    const righe = screen.getAllByRole("row").map((r) => [...r.children].map((c) => c.firstElementChild?.textContent));
    expect(righe).toEqual([["Contratto", "Costo previsto", "Margine previsto"], ["Ultimo SAL confermato", "Costi registrati", "Margine su SAL"]]);
    expect(cella("Ultimo SAL confermato")).toHaveTextContent("50%");
    // 150 € registrati su 300 € previsti: gli ordini aperti (60 €) non entrano nella percentuale accanto.
    expect(cella("Costi registrati")).toHaveTextContent("50%");
    expect(cella("Costo previsto")).not.toHaveTextContent("%");
    expect(cella("Margine previsto")).toHaveTextContent("70,0%");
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
    expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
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

describe("margine finale e IVA del SAL", () => {
  it("chiusa senza SAL: il margine finale c'è solo se è fatturata per intero e senza ordini aperti", () => {
    const chiusa = { chiusa: true, canViewCosts: true, salConfermato: null as number | null, salAssenti: true };
    mount({ ...chiusa, fatturataPerIntero: true });
    expect(cella("Margine finale")).toHaveTextContent("600,00");
    expect(cella("Margine finale")).toHaveTextContent("Contratto fatturato meno costi registrati");
    cleanup(); mount(chiusa);
    expect(cella("Margine finale")).toHaveTextContent("Da calcolare");
    cleanup(); state.impegno = 100; mount({ ...chiusa, fatturataPerIntero: true });
    expect(cella("Margine finale")).toHaveTextContent("Ordini aperti");
    expect(cella("Margine finale")).toHaveTextContent("Da calcolare");
  });
  it("il contratto non diventa margine finché la commessa è aperta", () => {
    mount({ salConfermato: null, fatturataPerIntero: true });
    expect(cella("Margine su SAL")).toHaveTextContent("Da calcolare");
  });
  it("con l'IVA mista il SAL «Con IVA» usa la media del contratto; le rate dicono che l'IVA è inclusa", () => {
    localStorage.setItem("commessa-numeri-con-iva", "1");
    mount({ totalePattuitoConIvaMista: 1150 });
    expect(cella("SAL confermato con IVA")).toHaveTextContent("575,00");
    expect(cella("SAL confermato con IVA")).toHaveTextContent("IVA alla media del contratto");
    cleanup(); localStorage.removeItem("commessa-numeri-con-iva");
    mount({ rateSal: { incassato: 200, residuo: 410 } });
    expect(cella("Ultimo SAL confermato")).toHaveTextContent("Rate SAL IVA inclusa");
  });
});

describe("Panoramica con verifiche", () => {
  const letturaConto = { stato: "pronto" as const, aggiorna: vi.fn(async () => {}) };
  it("distingue la stima da un SAL mancante e non somma la bolla", () => {
    Object.assign(state, { costs: 1424, impegno: 200, revenue: 12600 });
    mount({ andamento: true, letturaConto, canViewCosts: true, avanzamentoPct: 30, salConfermato: null });
    expect(screen.getByText(/2.556,00/)).toBeVisible();
    expect(screen.getByText(/DDT da verificare/)).toHaveTextContent("110,00");
    fireEvent.click(screen.getByText("Aggiorna"));
    expect(letturaConto.aggiorna).toHaveBeenCalledOnce();
  });
  it.each(["attesa", "errore", "offline"] as const)("sospende gli importi in stato %s", stato => {
    mount({ andamento: true, canViewCosts: true, letturaConto: { ...letturaConto, stato }, avanzamentoPct: 30 });
    expect(screen.getByRole("status")).toBeVisible();
    expect(screen.queryByText(/€/)).toBeNull();
  });
  it("nasconde stima e documenti senza accesso ai costi", () => {
    mount({ andamento: true, canViewCosts: false, canViewMargins: false, letturaConto, avanzamentoPct: 30 });
    expect(screen.queryByText(/DDT da verificare|Margine stimato/)).toBeNull();
  });
});

it("espone insieme imponibile, imposta e lordo con aliquote diverse sul SAL", () => {
  mount({ andamento: true, canViewCosts: true, letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) },
    suUnaRiga: true, salIvato: 550, totalePattuitoConIvaMista: 1150 });
  const righe = screen.getByRole("region", { name: "Importi" });
  expect(righe).toHaveTextContent("1.000,00");
  expect(righe).toHaveTextContent("150,00");
  expect(righe).toHaveTextContent("1.150,00");
  expect(righe).toHaveTextContent("550,00");
  expect(righe).not.toHaveTextContent("575,00");
});

it("su desktop affianca IVA e lordo al contratto e al SAL senza raddoppiare i riquadri", () => {
  mount({ andamento: true, canViewCosts: true, letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) },
    salIvato: 550, totalePattuitoConIvaMista: 1150 });
  expect(cella("Contratto")).toHaveTextContent("IVA 150,00");
  expect(cella("Contratto")).toHaveTextContent("1.150,00");
  expect(cella("Ultimo SAL confermato")).toHaveTextContent("IVA 50,00");
  expect(cella("Ultimo SAL confermato")).toHaveTextContent("Con IVA 550,00");
  expect(screen.getAllByText(/1\.150,00/)).toHaveLength(1);
});

vi.mock("@/hooks/controlloGestione/useCompanyStructure", () => ({ useCompanyStructure: () => ({ isSuccess: false }) }));
vi.mock("@/hooks/useStimeAFinire", () => ({ useStimeAFinire: () => ({ isSuccess: true, data: { companyId: "a", stime: {} } }) }));
vi.mock("@/hooks/useConsumiOrdine", () => ({ useConsumiOrdine: () => ({ attivo: false, lettura: {} }) }));

it("mantiene aperta la simulazione dopo la rilettura, ricalcola con i nuovi costi e isola le commesse", () => {
  const foto = {
    acquisti: { dettaglio: [], impegno: 0, rientri: 0 },
    quadro: { oggi: "2027-01-01", rate: [], uscite: [] },
  } as unknown as import("@/hooks/useFotografiaConto").Fotografia;
  const vista = (stato: "attesa" | "pronto", ordine = "o") => <OrderFinancialOverview
    orderId={ordine} totalAmount={1000} vatRate={22} items={[]} installments={[]} collectedGross={200} cashTotalGross={1220}
    canViewAmounts canViewCosts canViewMargins andamento avanzamentoPct={50} onOpenEconomics={vi.fn()} onOpenPayments={vi.fn()}
    onOpenStatement={vi.fn()} proiezione={{ azienda: "a", inizio: null, fine: null, cassa: false }}
    letturaConto={{ foto, stato, ambitoEconomico: "a1", aggiorna: vi.fn(async () => {}) }} />;
  const { rerender } = render(vista("pronto"));
  expect(screen.queryByText("Previsione a fine lavori")).toBeNull();
  expect(screen.getByRole("button", { name: "Conto economico" }).nextElementSibling)
    .toBe(screen.getByRole("button", { name: "Simulazione" }));
  fireEvent.click(screen.getByRole("button", { name: "Simulazione" }));
  fireEvent.change(within(screen.getByRole("dialog")).getByLabelText(/Ricavi/), { target: { value: "500" } });
  expect(within(screen.getByRole("dialog")).getByText(/700,00/)).toBeVisible();
  const dialogo = screen.getByRole("dialog");
  state.costs = 450;
  rerender(vista("attesa"));
  expect(screen.queryByText(/Aggiornamento in corso/)).toBeNull();
  expect(screen.getByRole("dialog")).toBe(dialogo);
  expect(within(dialogo).getByText(/700,00/)).toBeVisible();
  rerender(vista("pronto"));
  expect(within(screen.getByRole("dialog")).getByLabelText(/Ricavi/)).toHaveValue("500");
  expect(within(screen.getByRole("dialog")).getByText(/600,00/)).toBeVisible();
  rerender(vista("pronto", "altro"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Simulazione" }));
  expect(within(screen.getByRole("dialog")).getByLabelText(/Ricavi/)).toHaveValue("");
});

it("elenca solo le lavorazioni indicate dal controllo sul previsto", () => {
  state.previsto.perLavorazione = [{ id: "a", nome: "Posa serramenti" }, { id: "b", nome: "Demolizioni" }];
  state.controlli = [{ codice: "lavorazioni_senza_previsto", ids: ["a"], frase: "Da verificare", spiegazione: "Completa le lavorazioni" }];
  mount({ andamento: true, canViewCosts: true, letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) } });
  fireEvent.click(screen.getByText("Completa le lavorazioni").closest("details")!.querySelector("summary")!);
  expect(screen.getByText("Posa serramenti")).toBeVisible();
  expect(screen.queryByText("Demolizioni")).toBeNull();
});

it("un solo avviso chiuso, con le due destinazioni e il costo parziale senza margine", () => {
  state.previsto = { ...state.previsto, costo: 4912, senzaBudgetPersonale: 4, lavorazioniSenzaPrevisto: 3 };
  const props = mount({ andamento: true, canViewCosts: true, puoCompletare: true, onOpenLabor: vi.fn(), onOpenBudget: vi.fn(),
    letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) } });
  expect(cella("Costo previsto")).toHaveTextContent("4.912,00 € · Parziale");
  expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
  const avviso = screen.getByText(/Budget da completare/);
  expect(avviso.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(avviso);
  expect(screen.getByText(/4 assegnazioni di manodopera/)).toBeVisible();
  fireEvent.click(screen.getByText("Completa manodopera"));
  fireEvent.click(screen.getByText("Completa lavorazioni"));
  expect(props.onOpenLabor).toHaveBeenCalledOnce();
  expect(props.onOpenBudget).toHaveBeenCalledOnce();
});

it("anche una sola assegnazione scoperta rende il previsto parziale, senza invitare chi può solo leggere", () => {
  state.previsto.senzaBudgetPersonale = 1;
  mount({ andamento: true, canViewCosts: true, onOpenLabor: vi.fn(),
    letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) } });
  expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
  fireEvent.click(screen.getByText(/Budget da completare/));
  expect(screen.getByText("Vedi manodopera")).toBeVisible();
  expect(screen.queryByText("Completa manodopera")).toBeNull();
});

it("quando il budget è completo l'avviso scompare", () => {
  state.previsto.senzaBudgetPersonale = 0;
  mount({ andamento: true, canViewCosts: true, letturaConto: { stato: "pronto", aggiorna: vi.fn(async () => {}) } });
  expect(screen.queryByText(/Budget da completare/)).toBeNull();
});

it("mantiene la tabella durante le riletture e la rimuove al cambio di ambito o in errore", () => {
  const vista = (stato: "attesa" | "pronto" | "errore" | "offline", ambitoEconomico = "a") =>
    <OrderFinancialOverview orderId="o" totalAmount={1000} vatRate={22} items={[]} installments={[]}
      collectedGross={200} cashTotalGross={1220} canViewAmounts canViewCosts canViewMargins
      onOpenEconomics={vi.fn()} onOpenPayments={vi.fn()}
      letturaConto={{ stato, ambitoEconomico, aggiorna: vi.fn(async () => {}) }} />;
  const { rerender } = render(vista("pronto"));
  const tabella = screen.getByRole("table");
  for (const costs of [425, 450, 480]) {
    state.costs = costs;
    rerender(vista("attesa"));
    expect(screen.getByRole("table")).toBe(tabella);
    expect(cella("Costi registrati")).toHaveTextContent("400,00");
  }
  rerender(vista("pronto"));
  expect(cella("Costi registrati")).toHaveTextContent("480,00");
  rerender(vista("attesa", "b"));
  expect(screen.queryByRole("table")).toBeNull();
  for (const stato of ["errore", "offline"] as const) {
    rerender(vista("pronto"));
    rerender(vista(stato));
    expect(screen.queryByRole("table")).toBeNull();
    rerender(vista("attesa"));
    expect(screen.queryByRole("table")).toBeNull();
  }
});

it("in Lavorazioni conserva la riga se la quadratura di cassa cambia durante il controllo", () => {
  const vista = (stato: "attesa" | "pronto", cassa?: boolean, ambitoEconomico = "a") =>
    <OrderFinancialOverview orderId="o" totalAmount={1000} vatRate={22} items={[]} installments={[]}
      suUnaRiga andamento={false} collectedGross={200} cashTotalGross={1220} canViewAmounts canViewCosts canViewMargins
      onOpenEconomics={vi.fn()} onOpenPayments={vi.fn()}
      proiezione={cassa == null ? undefined : { azienda: "a", inizio: null, fine: null, cassa }}
      letturaConto={{ stato, ambitoEconomico, aggiorna: vi.fn(async () => {}) }} />;
  const { rerender } = render(vista("pronto", true));
  const riga = document.querySelector(".commessa-financial-overview");
  expect(riga).toBeTruthy();
  for (const cassa of [false, undefined, true]) {
    rerender(vista("attesa", cassa));
    expect(screen.queryByText(/Aggiornamento in corso/)).toBeNull();
    expect(document.querySelector(".commessa-financial-overview")).toBe(riga);
  }
  rerender(vista("attesa", true, "permessi cambiati"));
  expect(document.querySelector(".commessa-financial-overview")).toBeNull();
});

it("a cantiere chiuso senza piano mostra il diretto sui costi registrati senza certificare il finale",()=>{
  state.budgetAssente = true;
  mount({chiusa:true,canViewCosts:true,salConfermato:1000});
  expect(cella("Margine diretto")).toHaveTextContent("600,00");
  expect(cella("Margine diretto")).toHaveTextContent("Sui costi registrati");
  expect(screen.queryByRole("cell",{name:"Apri dettagli: Margine finale"})).toBeNull();
});
