import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

/** 30/12/2026 — «Rendi» sulla consegna confermata e matricole nella conferma della bolla. */
type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  righe: [] as Riga[], consegne: [] as Riga[], resi: [] as Riga[], stock: [] as Riga[], unita: [] as Riga[],
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuthUser: () => ({ user: { id: "utente" } }) }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: [{ id: "w1" }], isLoading: false, isFetched: true, error: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canEditOrders: true, canManagePurchasing: true, canEditWarehouse: true }) }));
vi.mock("@/hooks/useConsegneDDT", () => ({ useConsegneDDT: () => ({ data: m.consegne, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useQuoteRicezioniDDT", () => ({ useQuoteRicezioniDDT: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({ useDDTRighe: () => ({ data: m.righe, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useControlloOrdiniDDT", () => ({
  useControlloOrdiniDDT: () => ({ data: { ordini: [] as unknown[], righe: [] as unknown[], manuali: [] as unknown[], bolle: [] as unknown[] }, isLoading: false, isError: false, refetch: vi.fn() }),
  useResiduiDestinazioni: () => ({ data: {}, isError: false }),
}));
vi.mock("@/components/listino/MaterialeRicevutoListino", () => ({ MaterialeRicevutoListino: (): null => null }));
vi.mock("@/lib/ddt/documentiPersistenti", () => {
  const catena = (tabella: string) => {
    const dati = () => ({ data: tabella === "ddt_consegne" ? m.resi : tabella === "warehouse_stock" ? m.stock : tabella === "stock_units" ? m.unita : [], error: null as null });
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "order"]) q[k] = () => q;
    q.range = () => Promise.resolve(dati());
    q.then = (si: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(dati()).then(si, no);
    return q;
  };
  return { documentiDb: { rpc: m.rpc, from: catena } };
});
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: (): null => null }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
import { ConsegneDDTCard } from "@/components/ddt/ConsegneDDTCard";

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ConsegneDDTCard ddt={{ id: "d", company_id: "az", supplier_id: "f", destinazione: "magazzino", order_id: null, warehouse_id: "w1" } as never} /></MemoryRouter>
  </QueryClientProvider>,
);
const riga = { id: "r1", descrizione: "Caldaia", quantita: 3, unita_misura: "pz", prezzo_unitario: null as number | null, purchase_order_item_id: null as string | null as string | null, order_item_id: null as string | null, stock_item_id: "art", movimento_id: null as string | null, arrivo_registrato_il: null as string | null };
const consegna = { id: "c1", riga_id: "r1", quantita: 3, tipo: "ingresso", destinazione: "magazzino", order_id: null as string | null, warehouse_id: "w1", stock_item_id: "art", purchase_order_item_id: null as string | null as string | null, unita_misura: "pz", created_at: "2026-12-30", warehouses: { name: "Principale" } };
const inviata = async () => {
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(1));
  return (m.rpc.mock.calls[0][1] as { p_righe: Riga[] }).p_righe[0];
};

beforeEach(() => {
  localStorage.clear();
  m.rpc.mockReset().mockResolvedValue({ data: { righe: 1 }, error: null });
  m.righe = [riga];
  m.consegne = [consegna];
  m.resi = [{ consegna_origine_id: "c1", quantita: 1 }];
  m.stock = [{ id: "art", name: "Caldaia", warehouse_id: "w1", unita_misura: "pz", quantity: 10, quantity_reserved: 0, tracking_mode: "quantity" }];
  m.unita = [];
});
afterEach(cleanup);

describe("Rendi sulla consegna confermata", () => {
  it("non rende più del ricevuto, contando i resi già fatti", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Rendi Caldaia" }));
    const campo = screen.getByRole("textbox", { name: "Quantità da rendere" });
    expect(campo).toHaveValue("2");
    fireEvent.change(campo, { target: { value: "3" } });
    expect(screen.getByRole("button", { name: "Conferma reso" })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "2" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Conferma reso" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Conferma reso" }));
    expect(await inviata()).toMatchObject({ tipo: "reso", consegna_origine_id: "c1", quantita: 2, residuo_atteso: 0, destinazione: "magazzino", warehouse_id: "w1" });
  });

  it("non rende la giacenza prenotata", async () => {
    m.stock = [{ ...m.stock[0], quantity: 5, quantity_reserved: 5 }];
    apri();
    expect(await screen.findByText("Niente da rendere: giacenza prenotata o già uscita")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rendi Caldaia" })).toBeNull();
  });

  it("per un articolo a matricola fa scegliere i pezzi", async () => {
    m.stock = [{ ...m.stock[0], tracking_mode: "serialized" }];
    m.unita = [{ serial_number: "SN-1" }, { serial_number: "SN-2" }];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Rendi Caldaia" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "SN-2" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma reso" }));
    expect(await inviata()).toMatchObject({ quantita: 1, serial_numbers: ["SN-2"] });
  });
});

describe("Matricole nella conferma della bolla", () => {
  it("chiede una matricola diversa per ogni pezzo e le manda al server", async () => {
    m.consegne = [];
    m.stock = [{ ...m.stock[0], tracking_mode: "serialized" }];
    apri();
    await waitFor(() => expect(screen.getByRole("button", { name: "Seleziona tutte e proponi" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Seleziona tutte e proponi" }));
    const campo = await screen.findByRole("textbox", { name: "Matricole di Caldaia" });
    fireEvent.change(campo, { target: { value: "SN-1\nSN-2\nSN-2" } });
    expect(screen.getByRole("checkbox", { name: /Ho controllato quantità/ })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "SN-1\nSN-2, SN-3" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Ho controllato quantità/ }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma 1 consegna" }));
    expect(await inviata()).toMatchObject({ stock_item_id: "art", serial_numbers: ["SN-1", "SN-2", "SN-3"] });
  });
});
