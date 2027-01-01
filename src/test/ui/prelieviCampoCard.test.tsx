import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ResiConfermati } from "@/components/warehouse/ResiConfermati";
import { PrelieviCampoCard } from "@/components/warehouse/PrelieviCampoCard";

const state = vi.hoisted(() => ({
  prelievi: [] as Record<string, unknown>[],
  errore: null as unknown,
  articoli: [] as Record<string, unknown>[],
  rpc: vi.fn(),
  esito: null as unknown,
  /** Finché non si sblocca, l'elenco dei prelievi resta in lettura. */
  attesa: null as Promise<void> | null,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" } }) }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: [{ id: "d1", name: "Deposito", type: "main", is_default: true }], isLoading: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabella: string) => {
    const leggi = async () => {
      if (tabella === "warehouse_stock") return { data: state.articoli, error: null as unknown };
      if (tabella !== "prelievi_campo") return { data: [] as unknown[], error: null as unknown };
      if (state.attesa) await state.attesa;
      return { data: state.errore ? null : state.prelievi, error: state.errore };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or", "order", "in", "neq", "range", "limit"]) q[m] = () => q;
    q.then = (si: (r: unknown) => unknown, no: (e: unknown) => unknown) => leggi().then(si, no);
    return q;
  },
  rpc: async (...a: unknown[]) => { state.rpc(...a); return { data: state.esito, error: null as unknown }; },
} }));

const prelievo = () => ({
  id: "p1", data: "2026-12-23T08:00:00Z", note: null as string | null, order_id: null as string | null, operaio_id: null as string | null,
  righe: [{ stock_item_id: "s1", name: "Profilo in alluminio", quantita: 1012.5, unita: "m" }],
  stato: "richiesto", ddt_richiesto: false, documento_id: null as string | null, documento_numero: null as string | null,
});
const mostra = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PrelieviCampoCard /></QueryClientProvider>,
);

beforeEach(() => { state.prelievi = []; state.errore = null; state.attesa = null; state.articoli = []; state.esito = null; state.rpc.mockClear(); });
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

  it("la merce mai passata dal magazzino aspetta un articolo: proposto se c'è, nuovo, o non arrivata", async () => {
    state.articoli = [{ id: "a1", name: "COLLANTE C2", unita_misura: "sacchi", internal_code: null, barcode: null, tracking_mode: "fungible", warehouses: { name: "Deposito" } }];
    state.prelievi = [{ ...prelievo(), tipo: "reso", righe: [
      { stock_item_id: "s1", name: "Profilo", quantita: 2, unita: "m" },
      { stock_item_id: null, chiave: "b:1", origine: "cantiere", name: "Collante C2", quantita: 10, unita: "sacchi" },
      { stock_item_id: null, origine: "altro", name: "Assi da ponteggio", quantita: 6, unita: "pz" },
      { stock_item_id: null, origine: "altro", name: "Secchio", quantita: 1, unita: "pz" },
    ] }];
    mostra();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Articolo per Collante C2" })).toHaveTextContent("COLLANTE C2"));
    const conferma = screen.getByRole("button", { name: "Conferma il rientro" });
    expect(conferma).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button", { name: "Nuovo articolo" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Non è arrivato: Secchio" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Quantità di Collante C2" }), { target: { value: "9" } });
    fireEvent.click(conferma);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("reso_campo_conferma", { p_prelievo_id: "p1", p_destinazioni: {
      1: { stock_item_id: "a1", quantita: 9 }, 2: { warehouse_id: "d1", quantita: 6 }, 3: { escludi: true } } }));
  });

  it("dice che il costo segue la merce, e cosa è successo davvero", async () => {
    state.prelievi = [{ ...prelievo(), tipo: "reso", righe: [{ stock_item_id: null, chiave: "b:1", origine: "cantiere", name: "Rasante", quantita: 10, unita: "sacchi" }] }];
    state.esito = { stato: "consegnato", costo: "in_attesa" };
    mostra();
    expect(await screen.findByText(/passa dalla commessa al magazzino, anche se la fattura arriva dopo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo articolo" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma il rientro" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Reso confermato: materiale di nuovo in giacenza",
      { description: "Il costo passerà dalla commessa al magazzino quando arrivano la fattura e il prezzo." }));
  });

  it("ogni avanzo è riutilizzabile, finché non si sceglie recupero senza valore", async () => {
    state.prelievi = [{ ...prelievo(), tipo: "reso", righe: [
      { stock_item_id: "s1", name: "Profilo", quantita: 2, unita: "m" }, { stock_item_id: "s2", name: "Cavo", quantita: 5, unita: "m" },
      { stock_item_id: null, chiave: "b:1", origine: "cantiere", name: "Rasante", quantita: 10, unita: "sacchi" }] }];
    mostra();
    const scegli = (nome: string) => within(screen.getByRole("group", { name: `Valore di ${nome}` })).getByRole("button", { name: "Recupero senza valore" });
    await screen.findByText("Cavo");
    expect(scegli("Cavo")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(scegli("Cavo"));
    expect(scegli("Cavo")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Nuovo articolo" }));
    fireEvent.click(scegli("Rasante"));
    expect(screen.getAllByText("Entra a 0 €: il costo resta alla commessa.")).toHaveLength(2);
    expect(screen.queryByText(/passa dalla commessa al magazzino/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Conferma il rientro" }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("reso_campo_conferma", { p_prelievo_id: "p1", p_destinazioni: {
      1: { senza_valore: true }, 2: { warehouse_id: "d1", quantita: 10, senza_valore: true } } }));
  });

  it("un reso confermato si può ancora correggere", async () => {
    state.prelievi = [{ ...prelievo(), tipo: "reso", stato: "consegnato", righe: [{ stock_item_id: "s1", name: "Cavo", quantita: 5, unita: "m", movimenti: ["m1"], senza_valore: false }] }];
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ResiConfermati /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Resi dal cantiere confermati" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recupero senza valore" }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith("reso_campo_cambia_valore", { p_prelievo_id: "p1", p_indice: 0, p_senza_valore: true }));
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
