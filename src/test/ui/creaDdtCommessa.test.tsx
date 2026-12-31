import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

/** DDT fatto dalla commessa: peso e colli sono quelli scritti, o non ci sono (23/12/2026). */
const m = vi.hoisted(() => ({ crea: vi.fn(), errore: vi.fn(), rpc: vi.fn(), vai: vi.fn(), scarico: true, uscite: [] as unknown[], scorte: [] as unknown[], movimenti: [] as unknown[] }));
vi.mock("react-router-dom", async (vero) => ({ ...(await vero<typeof import("react-router-dom")>()), useNavigate: () => m.vai }));
vi.mock("@/hooks/useMagazzinoAuthorization", () => ({ useMagazzinoAuthorization: () => ({ scarico: m.scarico }) }));
vi.mock("sonner", () => ({ toast: { error: m.errore, success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useCreateDocumento: () => ({ mutate: m.crea, isPending: false }) }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useLinkFatturaOrdine: () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: m.rpc,
    from: (tabella: string) => {
      const righe = tabella === "order_items" ? [
        { id: "a", name: "Gres", description: null as null, quantity: 62.5, unita_misura: "mq", unit_price: 0, vat_rate: 22, discount_percent: 0, position: 0, stock_item_id: "s1", fulfillment_status: "received", warehouse_reserved_quantity: 20 },
        { id: "b", name: "Colla", description: null as null, quantity: 1250, unita_misura: "kg", unit_price: 0, vat_rate: 22, discount_percent: 0, position: 1, stock_item_id: "s2", fulfillment_status: null as string | null, warehouse_reserved_quantity: null as number | null },
      ] : tabella === "warehouse_stock" ? m.scorte : tabella === "warehouse_uscite" ? m.uscite : tabella === "warehouse_movements" ? m.movimenti : [];
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "in", "is", "or", "not", "limit", "order"]) q[k] = () => q;
      q.then = (si: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: righe, error: null as null }).then(si, no);
      q.maybeSingle = () => Promise.resolve({ data: null as null, error: null as null });
      return q;
    },
  },
}));
import { CreaDDTDialog } from "@/components/orders/CreaDDTDialog";

const apri = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CreaDDTDialog open onOpenChange={vi.fn()} orderId="o" orderCode="O-1" orderDescription="Bagno" totalAmount={0} vatRate={22} customerId={null} customerName="Famiglia Demo" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findAllByText("Gres");
  await waitFor(() => expect(screen.getByRole("group", { name: "Magazzino" })).toBeInTheDocument());
  const [colli, peso] = screen.getAllByPlaceholderText("0") as HTMLInputElement[];
  return { colli, peso, crea: () => fireEvent.click(screen.getByRole("button", { name: /^Crea bolla/ })) };
};
beforeEach(() => { for (const f of [m.crea, m.errore, m.rpc, m.vai]) f.mockReset(); m.scarico = true; m.uscite = []; m.movimenti = []; m.scorte = []; });
afterEach(cleanup);

it("«1.250,5» sono 1.250,5 chili, e i colli sono quelli scritti", async () => {
  const f = await apri();
  fireEvent.change(f.peso, { target: { value: "1.250,5" } });
  fireEvent.change(f.colli, { target: { value: "4" } });
  f.crea();
  expect(m.crea.mock.calls[0][0]).toMatchObject({ ddt_peso: 1250.5, ddt_numero_colli: 4 });
});

it("un peso che non si legge ferma il documento invece di sparire", async () => {
  const f = await apri();
  fireEvent.change(f.peso, { target: { value: "12 circa" } });
  f.crea();
  expect(m.crea).not.toHaveBeenCalled();
  expect(m.errore).toHaveBeenCalledWith("Peso non leggibile", expect.anything());
});

it("senza colli né peso non li inventa sommando metri e chili", async () => {
  const f = await apri();
  f.crea();
  expect(m.crea).toHaveBeenCalledOnce();
  expect(m.crea.mock.calls[0][0]).not.toHaveProperty("ddt_numero_colli");
  expect(m.crea.mock.calls[0][0]).not.toHaveProperty("ddt_peso");
  expect(document.body.innerHTML).not.toContain("1312.5");
});

describe("il magazzino della bolla", () => {
  const scorte = [
    { id: "s1", name: "Gres 60x60", unita_misura: "mq", tracking_mode: "fungible", quantity_available: 50, warehouses: { name: "Sede" } },
    { id: "s2", name: "Colla grigia", unita_misura: "sacchi", tracking_mode: "fungible", quantity_available: 90, warehouses: { name: "Sede" } },
  ];
  beforeEach(() => { m.scorte = scorte; m.crea.mockImplementation((_d: unknown, o: { onSuccess: (doc: { id: string }) => void }) => o.onSuccess({ id: "doc1" })); });

  it("propone lo scarico: il proprio prenotato conta, l'unità diversa si lascia vuota, il già uscito si toglie", async () => {
    m.movimenti = [{ stock_item_id: "s1", movement_type: "scarico", quantity: 10, rientro_commessa: false }];
    m.rpc.mockResolvedValue({ data: { uscite: [{ numero: "U-1" }] }, error: null });
    const f = await apri();
    expect(screen.getByLabelText("Quantità di Gres 60x60")).toHaveValue("52,5");
    expect(screen.getByLabelText("Quantità di Colla grigia")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Quantità di Gres 60x60"), { target: { value: "70,5" } });
    expect(screen.getByRole("button", { name: /^Crea bolla/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Quantità di Gres 60x60"), { target: { value: "12,5" } });
    f.crea();
    await waitFor(() => expect(m.vai).toHaveBeenCalledWith("/azienda/documenti/doc1?ordine_link=o"));
    expect(m.rpc).toHaveBeenCalledWith("bolla_scarica_magazzino", { p_documento_id: "doc1", p_righe: [{ stock_item_id: "s1", order_item_id: "a", quantity: 12.5 }], p_request_id: expect.any(String) });
  });

  it("se lo scarico non riesce la bolla resta e si riprova la stessa richiesta, senza farne un'altra", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "Giacenza insufficiente" } }).mockResolvedValue({ data: { uscite: [{ numero: "U-1" }] }, error: null });
    const f = await apri();
    f.crea();
    expect(await screen.findByText(/magazzino non è stato aggiornato/)).toHaveTextContent("Giacenza insufficiente");
    expect(m.vai).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(m.vai).toHaveBeenCalled());
    expect(m.crea).toHaveBeenCalledOnce();
    expect(m.rpc.mock.calls[1]).toEqual(m.rpc.mock.calls[0]);
  });

  it("con un'uscita già registrata propone di collegarla, non di scaricare di nuovo", async () => {
    m.uscite = [{ id: "u7", numero: "U-7", data: "2026-12-30", righe: [{}] }];
    m.rpc.mockResolvedValue({ data: { uscite: [{ numero: "U-7" }] }, error: null });
    const f = await apri();
    expect(screen.getByRole("radio", { name: "Collega un'uscita già registrata" })).toBeChecked();
    f.crea();
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("bolla_collega_uscita", { p_documento_id: "doc1", p_uscita_id: "u7" }));
  });

  it("chi sceglie di non scaricare, o non può, viene avvisato", async () => {
    let f = await apri();
    fireEvent.click(screen.getByRole("radio", { name: "Non scaricare" }));
    expect(screen.getByText(/Questa bolla non scarica il magazzino/)).toBeInTheDocument();
    f.crea();
    await waitFor(() => expect(m.vai).toHaveBeenCalled());
    cleanup();
    m.scarico = false;
    f = await apri();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText(/Questa bolla non scarica il magazzino/)).toBeInTheDocument();
    f.crea();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
