import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrelieviCampoCard } from "@/components/warehouse/PrelieviCampoCard";

const state = vi.hoisted(() => ({
  prelievi: [] as Record<string, unknown>[],
  errore: null as unknown,
  /** Finché non si sblocca, l'elenco dei prelievi resta in lettura. */
  attesa: null as Promise<void> | null,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabella: string) => {
    const leggi = async () => {
      if (tabella !== "prelievi_campo") return { data: [] as unknown[], error: null as unknown };
      if (state.attesa) await state.attesa;
      return { data: state.errore ? null : state.prelievi, error: state.errore };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "order", "in"]) q[m] = () => q;
    q.then = (si: (r: unknown) => unknown, no: (e: unknown) => unknown) => leggi().then(si, no);
    return q;
  },
  rpc: vi.fn(async () => ({ data: null as unknown, error: null as unknown })),
} }));

const prelievo = () => ({
  id: "p1", data: "2026-12-23T08:00:00Z", note: null as string | null, order_id: null as string | null, operaio_id: null as string | null,
  righe: [{ stock_item_id: "s1", name: "Profilo in alluminio", quantita: 1012.5, unita: "m" }],
  stato: "richiesto", ddt_richiesto: false, documento_id: null as string | null, documento_numero: null as string | null,
});
const mostra = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PrelieviCampoCard /></QueryClientProvider>,
);

beforeEach(() => { state.prelievi = []; state.errore = null; state.attesa = null; });
afterEach(cleanup);

describe("Prelievi da cantiere (Magazzino)", () => {
  it("mentre l'elenco arriva non apre un riquadro vuoto, e se non c'è niente non compare", async () => {
    let sblocca = () => {};
    state.attesa = new Promise<void>((ok) => { sblocca = ok; });
    const { container } = mostra();
    expect(container).toBeEmptyDOMElement();
    sblocca();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByText("Prelievi da cantiere")).toBeNull();
  });

  it("un reso si riconosce, si conferma come rientro e lascia il prelievo com'era", async () => {
    state.prelievi = [prelievo(), { ...prelievo(), id: "p2", tipo: "reso" }];
    mostra();
    expect(await screen.findByText("Prelievi e resi da cantiere")).toBeInTheDocument();
    expect(screen.getAllByText("Torna in magazzino")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Approva" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma il rientro" })).toBeInTheDocument();
  });

  it("scrive la quantità all'italiana con la sua unità", async () => {
    state.prelievi = [prelievo()];
    mostra();
    expect(await screen.findByText("Profilo in alluminio")).toBeInTheDocument();
    expect(screen.getByText("× 1.012,5 m")).toBeInTheDocument();
  });

  it("un elenco non letto lo dice, e «Riprova» lo rilegge", async () => {
    state.errore = new Error("rete");
    mostra();
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare i prelievi.");
    state.errore = null; state.prelievi = [prelievo()];
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("Profilo in alluminio")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
