import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { TabDashboard } from "@/components/controllo-gestione/tabs/TabDashboard";

const varianti = vi.hoisted(() => ({ attesa: false, rinnovo: false, avvio: vi.fn(), erroreCassa: false, parziale: false, riprova: vi.fn(), altre: vi.fn(), grafico: vi.fn() }));
const q = <T,>(data: T) => ({ data, isLoading: false, isFetching: varianti.rinnovo, isError: false, refetch: varianti.altre });
const voce = (codice: string, valore: number) => ({ codice, label: codice, tipo: "voce", valore });

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/controlloGestione/useCEriclassificato", () => ({
  useCEriclassificato: (anno: number) => varianti.attesa ? { ...q(undefined), isLoading: true } : anno === 2025
    ? q({ meta: {}, voci: [voce("01", 4000000), voce("E", 400000), voce("L", 200000)] })
    : q({ meta: {}, voci: [voce("01", 4655616.76), voce("A", 4655616.76), voce("E", 530795.43), voce("F", 460255.63), voce("L", 287444.44)] }),
  useBEP: (...args: unknown[]) => { varianti.avvio("useBEP", args.at(-1)); return q({ gia_raggiunto: true, bep_data: "2026-09-03", giorni_residui: -48, ricavi_consuntivi: 4200000, bep_fatturato_minimo: 3500000 }); },
  useCEMensileDettaglio: (_anno:number, attivo:boolean) => { varianti.grafico(attivo); return q({mesi:[]}); },
}));
vi.mock("@/hooks/controlloGestione/useStatoPatrimoniale", () => ({
  useStatoPatrimoniale: (...args: unknown[]) => { varianti.avvio("useStatoPatrimoniale", args.at(-1)); return q({ quadratura: { quadrato: false, differenza: 1346331.55 } }); },
  useRating: (...args: unknown[]) => { varianti.avvio("useRating", args.at(-1)); return q({ anno: 2026, classe: "AAA", score: 95, attendibile: false, motivi: ["Stato patrimoniale non riconciliato: differenza 1346331.55 €"], indicatori: [] }); },
}));
vi.mock("@/hooks/controlloGestione/useCashFlow", () => ({
  useCashFlow: (...args: unknown[]) => { varianti.avvio("useCashFlow", args.at(-1)); return varianti.erroreCassa ? { ...q(undefined), isError: true, refetch: varianti.riprova } : q({ meta: { fonti_non_lette: varianti.parziale ? ["prova"] : [], saldo_apertura: 250111.8, saldo_chiusura: 120000 }, mesi: [{ mese: 11, saldo_fine: 180000, sotto_zero: false }, { mese: 12, saldo_fine: 120000, sotto_zero: false }] }); },
}));
vi.mock("@/hooks/controlloGestione/usePFN", () => ({ usePFN: () => q({ pfn: -6611.8 }) }));
vi.mock("@/hooks/controlloGestione/useIndiciAvanzati", () => ({ useIndiciAvanzati: () => q({ altman: { classe: "safe" }, dscr: { valore: null, classe: "na" } }) }));
vi.mock("@/hooks/controlloGestione/useMarginalitaCommesse", () => ({
  useMarginalitaCommesse: (...args: unknown[]) => { varianti.avvio("useMarginalitaCommesse", args.at(-1)); return q({ righe: [{}], kpi: { n_in_perdita: 10, n_in_corso: 5, n_completate: 3, margine_atteso_totale: 1000 } }); },
}));
vi.mock("@/hooks/controlloGestione/useBudget", () => ({ useBudgetConfronto: () => q({ haBudget: false, righe: [] }) }));
vi.mock("recharts", () => ({
  ResponsiveContainer: (): null => null, ComposedChart: (): null => null, Line: (): null => null, Area: (): null => null,
  Bar: (): null => null, XAxis: (): null => null, YAxis: (): null => null, Tooltip: (): null => null,
  CartesianGrid: (): null => null, ReferenceLine: (): null => null,
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  varianti.attesa = false;
  varianti.rinnovo = false;
  varianti.erroreCassa = false;
  varianti.parziale = false;
  vi.clearAllMocks();
});

describe("Dashboard del controllo di gestione", () => {
  it("i riquadri mostrano importi interi e leggibili, con il valore pieno nel tooltip", () => {
    render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
    const ricavi = screen.getByText("4,66 Mln €");
    expect(ricavi.closest(".dato")).toHaveAttribute("title", expect.stringContaining("4.655.616,76"));
    expect(screen.getByText("530.795 €")).toBeInTheDocument();
    expect(screen.getByText("Margine 11,4%")).toBeInTheDocument();
    expect(screen.queryByText(/del PIL/)).not.toBeInTheDocument();
  });

  it("il banner dei dati da riconciliare scrive gli importi all'italiana", () => {
    render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
    const banner = screen.getAllByRole("alert").find((el) => el.textContent?.includes("Dati da riconciliare"))!;
    expect(banner).toHaveTextContent("1.346.331,55 €");
    expect(banner).not.toHaveTextContent("1346331.55");
  });

  it("le commesse in perdita dicono cosa contano", () => {
    render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
    expect(screen.getByText(/10 commesse stimate in perdita a fine lavori \(margine atteso sotto zero, aperte e chiuse\)/)).toBeInTheDocument();
  });

  it("i ricavi si confrontano con lo stesso periodo dell'anno prima; EBITDA e utile dell'anno in corso no", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 21, 12));
    render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
    // 4.655.616,76 contro 4.000.000 → +16,4%, verde.
    const pillola = screen.getByText(/\+16,4%/);
    expect(pillola).toHaveAttribute("title", expect.stringMatching(/^Rispetto al 1° gennaio–\d+ \w+ 2025$/));
    expect(pillola.className).toContain("emerald");
    // EBITDA 530.795 contro 400.000 sarebbe +32,7%: per l'anno in corso non si mostra.
    expect(screen.queryByText(/32,7%/)).not.toBeInTheDocument();
  });

  it("senza budget l'obiettivo è il fatturato per andare in pari, con la barra", () => {
    render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
    expect(screen.getByText("Fatturato per andare in pari")).toBeInTheDocument();
    // 4,2 Mln su 3,5 Mln = 120%: raggiunto, barra piena.
    expect(screen.getByText("120%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText(/Pareggio raggiunto il 3 settembre 2026/)).toBeInTheDocument();
  });
});

it("un errore di cassa non equivale a una cassa vuota e riprova solo la fonte fallita", () => {
  varianti.erroreCassa = true;
  render(<MemoryRouter><TabDashboard anno={new Date().getFullYear()} /></MemoryRouter>);
  expect(screen.queryByText("Nessuna criticità rilevata. Tutti gli indicatori in range.")).toBeNull();
  expect(screen.queryByText("Assistente CFO")).toBeNull();
  fireEvent.click(screen.getByText("Riprova indicatori"));
  expect(varianti.riprova).toHaveBeenCalledTimes(1);
  expect(varianti.altre).not.toHaveBeenCalled();
});

it("rinvia la serie mensile quando i grafici sono chiusi", () => {
  render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
  expect(varianti.grafico).toHaveBeenCalledWith(false);
});

it("distingue la quadratura da verificare da un errore di rete e consente di aggiornare", () => {
  render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
  expect(screen.getByText(/Fonti e aggiornamenti/)).toHaveTextContent("Dati da riconciliare");
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
  expect(varianti.altre).toHaveBeenCalledWith({ cancelRefetch: false });
});

it("se il registro di cassa ha fonti mancanti segnala dati parziali", () => {
  varianti.parziale = true;
  render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
  expect(screen.getByText(/Fonti e aggiornamenti/)).toHaveTextContent("Dati parziali");
  expect(screen.queryByText("Assistente CFO")).toBeNull();
});

it("dà precedenza al CE e sblocca le letture secondarie dopo i primi KPI", () => {
  varianti.attesa = true;
  varianti.avvio.mockClear();
  const pagina = <MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>;
  const { rerender } = render(pagina);
  for (const nome of ["useStatoPatrimoniale", "useRating", "useBEP", "useCashFlow", "useMarginalitaCommesse"]) {
    expect(varianti.avvio).toHaveBeenCalledWith(nome, false);
  }
  expect(varianti.avvio).not.toHaveBeenCalledWith(expect.anything(), true);
  varianti.attesa = false;
  varianti.rinnovo = false;
  rerender(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
  expect(varianti.avvio).toHaveBeenCalledWith("useCashFlow", true);
  expect(varianti.avvio).toHaveBeenCalledWith("useRating", true);
});

it("il rinnovo automatico conserva gli avvisi di riconciliazione e impedisce richieste doppie", () => {
  varianti.rinnovo = true;
  render(<MemoryRouter><TabDashboard anno={2026} /></MemoryRouter>);
  expect(screen.queryByText("Aggiornamento in corso")).toBeNull();
  expect(screen.getByText("Aggiorna").closest("button")).toBeDisabled();
  expect(screen.getByText("4,66 Mln €")).toBeVisible();
});
