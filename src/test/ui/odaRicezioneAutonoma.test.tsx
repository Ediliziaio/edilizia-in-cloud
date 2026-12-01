import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ rpc: vi.fn(), filtri: [] as unknown[][], canEdit: true, userId: "user" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.userId } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: state.canEdit, solaLettura: false }) }));
vi.mock("@/components/ddt/NewDDTDialog", () => ({ NewDDTDialog: ({ onOpenChange, prefillPurchaseOrderId }: { onOpenChange: (v: boolean) => void; prefillPurchaseOrderId: string }) => <section aria-label="DDT integrato">Ordine {prefillPurchaseOrderId}<button onClick={() => onOpenChange(false)}>Torna alla ricezione</button></section> }));
vi.mock("@/hooks/useArrivoPosizioni", () => ({ useElencoArrivo: () => ({ data: { posizioni: [] as never[] } }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc: state.rpc,
 from: (table: string) => {
  const data = table === "purchase_order_items" ? [{ id: "item", description: "Cemento", sku: "CEM", unit_of_measure: "pz", quantity: 10, quantity_received: 0, stock_item_id: "stock" }]
   : table === "purchase_orders" ? { oda_number: "ODA-1", order_id: null as null, ticket_id: null as null, supplier: null as null, commessa: null as null }
   : table === "warehouse_stock" ? [{ id: "stock", name: "Cemento", internal_code: "CEM", barcode: null as null }] : [] as never[];
  const q = { select: () => q, eq: (k: string, v: unknown) => { state.filtri.push([table,k,v]); return q; }, order: () => q, limit: () => Promise.resolve({ data, error: null }), maybeSingle: () => Promise.resolve({ data, error: null }), then: (r: (v: unknown) => void) => Promise.resolve({ data, error: null }).then(r) };
  return q;
 },
} }));
import { OdaArrivoMerceSheet } from "@/components/warehouse/OdaArrivoMerceSheet";

beforeEach(() => { state.rpc.mockReset(); state.filtri.length = 0; state.canEdit = true; state.userId = "user"; sessionStorage.clear(); });
afterEach(cleanup);
function apri() {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" /></QueryClientProvider></MemoryRouter>);
}
it("conferma la ricezione senza creare un DDT e filtra gli articoli per deposito", async () => {
 state.rpc.mockResolvedValue({ data: { shipped_items: 1, oda_now_complete: true }, error: null });
 apri();
 const conferma = await screen.findByRole("button", { name: "Conferma ricezione senza DDT" });
 await waitFor(() => expect(conferma).toBeEnabled());
 fireEvent.click(conferma);
 await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
 expect(state.rpc).toHaveBeenCalledWith("warehouse_receive_oda_autonoma", expect.objectContaining({ p_oda_id: "oda", p_warehouse_id: "warehouse", p_request_id: expect.any(String), p_scans: [{ oda_item_id: "item", stock_item_id: "stock", quantity: 10, expected_received: 0, serial_numbers: [] }] }));
 expect(state.filtri).toContainEqual(["warehouse_stock", "warehouse_id", "warehouse"]);
 expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:user")).toBeNull();
});
it("mostra il ripristino delle quantità solo dopo una modifica parziale", async () => {
 apri();
 const quantita = await screen.findByRole("spinbutton", { name: /Quantità arrivata/ });
 expect(screen.queryByRole("button", { name: "È arrivato tutto" })).not.toBeInTheDocument();
 fireEvent.change(quantita, { target: { value: "4" } });
 fireEvent.click(screen.getByRole("button", { name: "È arrivato tutto" }));
 expect(quantita).toHaveValue(10);
 expect(screen.queryByRole("button", { name: "È arrivato tutto" })).not.toBeInTheDocument();
});
it("apre il percorso DDT o i documenti collegati senza registrare la ricezione", async () => {
 const registraDdt = vi.fn(), mostraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={registraDdt} onShowDdt={mostraDdt} /></QueryClientProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "Registra DDT" }));
 fireEvent.click(screen.getByRole("button", { name: "Vedi DDT collegati" }));
 expect(registraDdt).toHaveBeenCalledOnce();
 expect(mostraDdt).toHaveBeenCalledOnce();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("nel popup avvia il DDT senza registrare un arrivo e mantiene il percorso senza bolla", async () => {
 const registraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline popup onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={registraDdt} /></QueryClientProvider></MemoryRouter>);
 expect(await screen.findByRole("dialog", { name: "Registra arrivo merce" })).toBeVisible();
 fireEvent.click(await screen.findByRole("button", { name: "Carica o compila DDT" }));
 expect(registraDdt).not.toHaveBeenCalled();
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 expect(screen.getByRole("region", { name: "DDT integrato" })).toHaveTextContent("Ordine oda");
 expect(screen.queryByRole("button", { name: "Conferma ricezione senza DDT" })).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button", { name: "Torna alla ricezione" }));
 expect(screen.getByRole("button", { name: "Conferma ricezione senza DDT" })).toBeInTheDocument();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("dopo risposta interrotta riprende la stessa richiesta senza generarne un'altra", async () => {
 state.rpc.mockResolvedValueOnce({ data: null, error: { code: "NETWORK", message: "timeout" } }).mockResolvedValueOnce({ data: { shipped_items: 1, oda_now_complete: true }, error: null });
 apri();
 fireEvent.click(await screen.findByRole("button", { name: "Conferma ricezione senza DDT" }));
 const riprendi = await screen.findByRole("button", { name: "Verifica la ricezione precedente" });
 fireEvent.click(riprendi);
 await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
 expect(state.rpc.mock.calls[0][1].p_request_id).toBe(state.rpc.mock.calls[1][1].p_request_id);
 await waitFor(() => expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:user")).toBeNull());
});
it("impedisce il comando a un ruolo senza permesso di magazzino", async () => {
 state.canEdit = false; apri();
 expect(await screen.findByRole("button", { name: "Conferma ricezione senza DDT" })).toBeDisabled();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("non usa il vecchio ingresso non idempotente quando viene indicato un DDT", async () => {
 apri();
 fireEvent.change(await screen.findByLabelText("Numero bolla"), { target: { value: "DDT-42" } });
 expect(await screen.findByRole("alert")).toHaveTextContent("Documenti in ingresso");
 expect(screen.getByRole("button", { name: "Conferma ricezione senza DDT" })).toBeDisabled();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("isola le richieste incerte per utente senza cancellare quelle dell'altro profilo", async () => {
 sessionStorage.setItem("eic:ricezione-oda:company:oda:altro", JSON.stringify({ id: "vecchia", contenuto: "{}" }));
 apri();
 const pulsante = await screen.findByRole("button", { name: "Conferma ricezione senza DDT" });
 await waitFor(() => expect(pulsante).toBeEnabled());
 expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:altro")).not.toBeNull();
});
