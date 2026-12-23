/**
 * Una dashboard può mescolare aree diverse: si accendono solo i motori che servono, ognuno legge i
 * suoi dati una volta sola, e se uno si rompe gli altri restano in piedi.
 */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreeInUso } from "@/components/dashboard/AreeInUso";
import type { AreaPronta } from "@/components/dashboard/areaPronta";
import type { Blocco } from "@/lib/cruscotto/blocchi";
import type { IdScheda } from "@/lib/cruscotto/pannelli";

type Motore = { incorporata?: boolean; children: (area: AreaPronta) => ReactNode };
const m = vi.hoisted(() => ({ permessi: {} as Record<string, boolean>, accesi: [] as string[], rotto: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/pages/azienda/CruscottoAziendale", () => ({
  AreaEconomico: function AreaEconomico({ children, incorporata }: Motore) {
    m.accesi.push(`economico${incorporata ? " incorporata" : ""}`);
    if (m.rotto) throw new Error("non va");
    return children({ pannelli: { soldi: <p>Soldi</p> }, numeri: {}, avviso: <p>Avviso soldi</p>, finestre: <p>Finestra soldi</p>, filtri: <p>Filtro soldi</p>, sopra: <p>Guida</p> });
  },
}));
vi.mock("@/pages/azienda/CompanyDashboard", () => ({ AreaOperativo: ({ children }: Motore) => { m.accesi.push("operativo"); return children({ pannelli: {}, numeri: {} }); } }));
vi.mock("@/pages/azienda/marketing/MarketingDashboard", () => ({
  AreaMarketing: function AreaMarketing({ children }: Motore) {
    const [n, setN] = useState(12);
    return children({ pannelli: {}, numeri: { lead: <button onClick={() => setN(n + 1)}>Lead {n}</button> } });
  },
}));
vi.mock("@/pages/azienda/CallCenterDashboard", () => ({ AreaCallCenter: ({ children }: Motore) => { m.accesi.push("call-center"); return children({ pannelli: {}, numeri: {} }); } }));

const area = (a: IdScheda, riquadro: string): Blocco => ({ tipo: "area", id: `${a}:${riquadro}`, area: a, riquadro });
const numero = (a: IdScheda, id: string): Blocco => ({ tipo: "numeri", id: "n", titolo: "", voci: [{ id: `${a}:${id}`, area: a, numero: id }] });
/** Un disegno minimo: cosa è pronto, e cosa sta ancora arrivando. */
const disegna = (chi: IdScheda[]) => (aree: Parameters<Parameters<typeof AreeInUso>[0]["children"]>[0]) => (
  <div data-testid="pagina">
    {chi.map((a) => <section key={a}>{a}: {aree.inArrivo(a) ? "in arrivo" : aree.pronte[a] ? "pronta" : "no"}{Object.values(aree.pronte[a]?.pannelli ?? {})}{Object.values(aree.pronte[a]?.numeri ?? {})}</section>)}
  </div>
);

beforeEach(() => {
  m.permessi = { isAdmin: false, isLoading: false, canViewCruscotto: true, canViewMarketingDashboard: true, canViewDashboard: false, canViewCallcenterDashboard: true };
  m.accesi = [];
  m.rotto = false;
});
afterEach(cleanup);

describe("le aree che servono a una dashboard", () => {
  it("si accendono solo quelle usate e che chi guarda può vedere", async () => {
    render(<AreeInUso blocchi={[area("economico", "soldi"), area("operativo", "programma")]}>{disegna(["economico", "operativo", "marketing"])}</AreeInUso>);
    expect(await screen.findByText("Soldi")).toBeInTheDocument();
    expect(screen.getByText(/operativo: no/)).toBeInTheDocument();
    expect(screen.getByText(/marketing: no/)).toBeInTheDocument();
    expect(new Set(m.accesi)).toEqual(new Set(["economico incorporata"]));
  });

  it("portano i loro avvisi e i loro popup, non i filtri e la guida della loro pagina", async () => {
    render(<AreeInUso blocchi={[area("economico", "soldi")]}>{disegna(["economico"])}</AreeInUso>);
    await screen.findByText("Soldi");
    const pagina = screen.getByTestId("pagina");
    expect(screen.getByText("Avviso soldi").compareDocumentPosition(pagina) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pagina.compareDocumentPosition(screen.getByText("Finestra soldi")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Filtro soldi")).not.toBeInTheDocument();
    expect(screen.queryByText("Guida")).not.toBeInTheDocument();
  });

  it("quando un'area rilegge i suoi dati la dashboard si aggiorna", async () => {
    render(<AreeInUso blocchi={[numero("marketing", "lead")]}>{disegna(["marketing"])}</AreeInUso>);
    fireEvent.click(await screen.findByRole("button", { name: "Lead 12" }));
    expect(screen.getByRole("button", { name: "Lead 13" })).toBeInTheDocument();
  });

  it("aggiungere un'area non fa ripartire quelle già accese, e togliendola il suo motore si spegne", async () => {
    const { rerender } = render(<AreeInUso blocchi={[numero("marketing", "lead")]}>{disegna(["marketing", "economico"])}</AreeInUso>);
    fireEvent.click(await screen.findByRole("button", { name: "Lead 12" }));
    rerender(<AreeInUso blocchi={[numero("marketing", "lead"), area("economico", "soldi")]}>{disegna(["marketing", "economico"])}</AreeInUso>);
    await screen.findByText("Soldi");
    expect(screen.getByRole("button", { name: "Lead 13" })).toBeInTheDocument();
    rerender(<AreeInUso blocchi={[numero("marketing", "lead")]}>{disegna(["marketing", "economico"])}</AreeInUso>);
    await waitFor(() => expect(screen.queryByText("Avviso soldi")).not.toBeInTheDocument());
    expect(screen.getByText(/economico: no/)).toBeInTheDocument();
  });

  it("nella sua pagina l'area è già lì: non si legge due volte", async () => {
    const propria: AreaPronta = { pannelli: { soldi: <p>Soldi di qui</p> }, numeri: {} };
    render(<AreeInUso blocchi={[area("economico", "soldi"), numero("marketing", "lead")]} proprie={{ economico: propria }}>{disegna(["economico", "marketing"])}</AreeInUso>);
    expect(screen.getByText("Soldi di qui")).toBeInTheDocument();
    await screen.findByRole("button", { name: "Lead 12" });
    expect(m.accesi).toEqual([]);
  });

  it("una che si rompe lo dice e si può riprovare; le altre restano", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rotto = true;
    render(<AreeInUso blocchi={[area("economico", "soldi"), numero("marketing", "lead")]}>{disegna(["economico", "marketing"])}</AreeInUso>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Economico");
    expect(await screen.findByRole("button", { name: "Lead 12" })).toBeInTheDocument();
    m.rotto = false;
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Riprova" })); });
    expect(await screen.findByText("Soldi")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
