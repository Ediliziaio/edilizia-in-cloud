import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ rpc: vi.fn(), filtri: [] as unknown[][], canEdit: true, userId: "user", articolo: "stock" as string | null, posizioni: "lette" as "lette" | "rotte", riprova: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.userId } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: state.canEdit, solaLettura: false }) }));
vi.mock("@/components/ddt/NewDDTDialog", () => ({ NewDDTDialog: ({ onOpenChange, prefillPurchaseOrderId }: { onOpenChange: (v: boolean) => void; prefillPurchaseOrderId: string }) => <section aria-label="DDT integrato">Ordine {prefillPurchaseOrderId}<button onClick={() => onOpenChange(false)}>Torna alla ricezione</button></section> }));
vi.mock("@/hooks/useArrivoPosizioni", () => ({ useElencoArrivo: () => ({ data: state.posizioni === "rotte" ? undefined : { posizioni: [] as never[] }, isLoading: false, isSuccess: state.posizioni === "lette", isError: state.posizioni === "rotte", refetch: state.riprova }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc: state.rpc,
 from: (table: string) => {
  const data = table === "purchase_order_items" ? [{ id: "item", description: "Cemento", sku: "CEM", unit_of_measure: "pz", quantity: 10, quantity_received: 0, stock_item_id: state.articolo }]
   : table === "purchase_orders" ? { oda_number: "ODA-1", order_id: null as null, ticket_id: null as null, supplier: null as null, commessa: null as null }
   : table === "warehouse_stock" ? [{ id: "stock", name: "Cemento", internal_code: "CEM", barcode: null as null }] : [] as never[];
  const q = { select: () => q, eq: (k: string, v: unknown) => { state.filtri.push([table,k,v]); return q; }, order: () => q, limit: () => Promise.resolve({ data, error: null }), maybeSingle: () => Promise.resolve({ data, error: null }), then: (r: (v: unknown) => void) => Promise.resolve({ data, error: null }).then(r) };
  return q;
 },
} }));
import { OdaArrivoMerceSheet } from "@/components/warehouse/OdaArrivoMerceSheet";

beforeEach(() => { state.rpc.mockReset(); state.filtri.length = 0; state.canEdit = true; state.userId = "user"; state.articolo = "stock"; state.posizioni = "lette"; state.riprova.mockReset(); sessionStorage.clear(); });
afterEach(cleanup);
function apri() {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" /></QueryClientProvider></MemoryRouter>);
}
it("conferma la ricezione senza creare un DDT e filtra gli articoli per deposito", async () => {
 state.rpc.mockResolvedValue({ data: { shipped_items: 1, oda_now_complete: true }, error: null });
 apri();
 const conferma = await screen.findByRole("button", { name: "Conferma ricezione senza bolla" });
 await waitFor(() => expect(conferma).toBeEnabled());
 fireEvent.click(conferma);
 await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
 expect(state.rpc).toHaveBeenCalledWith("warehouse_receive_oda_autonoma", expect.objectContaining({ p_oda_id: "oda", p_warehouse_id: "warehouse", p_request_id: expect.any(String), p_scans: [{ oda_item_id: "item", stock_item_id: "stock", quantity: 10, expected_received: 0, serial_numbers: [], arrivo_distinto: false }] }));
 expect(state.filtri).toContainEqual(["warehouse_stock", "warehouse_id", "warehouse"]);
 expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:user")).toBeNull();
});
it("mostra il ripristino delle quantità solo dopo una modifica parziale", async () => {
 apri();
 const quantita = await screen.findByRole("textbox", { name: /Quantità arrivata/ });
 expect(screen.queryByRole("button", { name: "È arrivato tutto" })).not.toBeInTheDocument();
 fireEvent.change(quantita, { target: { value: "4" } });
 fireEvent.click(screen.getByRole("button", { name: "È arrivato tutto" }));
 expect(quantita).toHaveValue("10");
 expect(screen.queryByRole("button", { name: "È arrivato tutto" })).not.toBeInTheDocument();
});
it("apre il percorso DDT o i documenti collegati senza registrare la ricezione", async () => {
 const registraDdt = vi.fn(), mostraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={registraDdt} onShowDdt={mostraDdt} /></QueryClientProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "Registra bolla" }));
 fireEvent.click(screen.getByRole("button", { name: "Vedi bolle collegate" }));
 expect(registraDdt).toHaveBeenCalledOnce();
 expect(mostraDdt).toHaveBeenCalledOnce();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("nel popup avvia il DDT senza registrare un arrivo e mantiene il percorso senza bolla", async () => {
 const registraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline popup onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={registraDdt} /></QueryClientProvider></MemoryRouter>);
 expect(await screen.findByRole("dialog", { name: "Registra arrivo merce" })).toBeVisible();
 fireEvent.click(await screen.findByRole("button", { name: "Carica o compila bolla" }));
 expect(registraDdt).not.toHaveBeenCalled();
 expect(screen.getAllByRole("dialog")).toHaveLength(1);
 expect(screen.getByRole("region", { name: "DDT integrato" })).toHaveTextContent("Ordine oda");
 expect(screen.queryByRole("button", { name: "Conferma ricezione senza bolla" })).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button", { name: "Torna alla ricezione" }));
 expect(screen.getByRole("button", { name: "Conferma ricezione senza bolla" })).toBeInTheDocument();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("dopo risposta interrotta riprende la stessa richiesta senza generarne un'altra", async () => {
 state.rpc.mockResolvedValueOnce({ data: null, error: { code: "NETWORK", message: "timeout" } }).mockResolvedValueOnce({ data: { shipped_items: 1, oda_now_complete: true }, error: null });
 apri();
 fireEvent.click(await screen.findByRole("button", { name: "Conferma ricezione senza bolla" }));
 const riprendi = await screen.findByRole("button", { name: "Verifica la ricezione precedente" });
 fireEvent.click(riprendi);
 await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
 expect(state.rpc.mock.calls[0][1].p_request_id).toBe(state.rpc.mock.calls[1][1].p_request_id);
 await waitFor(() => expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:user")).toBeNull());
});
it("impedisce il comando a un ruolo senza permesso di magazzino", async () => {
 state.canEdit = false; apri();
 expect(await screen.findByRole("button", { name: "Conferma ricezione senza bolla" })).toBeDisabled();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("non usa il vecchio ingresso non idempotente quando viene indicato un DDT", async () => {
 apri();
 fireEvent.change(await screen.findByLabelText("Numero bolla"), { target: { value: "DDT-42" } });
 expect(await screen.findByRole("alert")).toHaveTextContent("Documenti in ingresso");
 expect(screen.getByRole("button", { name: "Conferma ricezione senza bolla" })).toBeDisabled();
 expect(state.rpc).not.toHaveBeenCalled();
});
it("isola le richieste incerte per utente senza cancellare quelle dell'altro profilo", async () => {
 sessionStorage.setItem("eic:ricezione-oda:company:oda:altro", JSON.stringify({ id: "vecchia", contenuto: "{}" }));
 apri();
 const pulsante = await screen.findByRole("button", { name: "Conferma ricezione senza bolla" });
 await waitFor(() => expect(pulsante).toBeEnabled());
 expect(sessionStorage.getItem("eic:ricezione-oda:company:oda:altro")).not.toBeNull();
});
// 23/12/2026 — Senza un articolo di magazzino collegato la ricezione senza DDT non può riuscire: si
// compilava tutto e l'invio falliva. Ora l'unica strada che c'è si propone da sola.
it("nel popup, se nessun articolo è collegato al magazzino, si apre subito la bolla e chiuderla chiude tutto", async () => {
 state.articolo = null;
 const chiudi = vi.fn(), registraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline popup onOpenChange={chiudi} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={registraDdt} /></QueryClientProvider></MemoryRouter>);
 expect(await screen.findByRole("region", { name: "DDT integrato" })).toHaveTextContent("Ordine oda");
 expect(screen.queryByRole("button", { name: "Conferma ricezione senza bolla" })).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button", { name: "Torna alla ricezione" }));
 expect(chiudi).toHaveBeenCalledWith(false);
 expect(state.rpc).not.toHaveBeenCalled();
});
// Le posizioni su misura si spuntano una per una: se non si sa quali sono, la bolla da sola le salterebbe.
it("se non si leggono le posizioni su misura non passa alla bolla da sola: lo dice e fa riprovare", async () => {
 state.articolo = null; state.posizioni = "rotte";
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline popup onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId="warehouse" mostraDocumento={false} onOpenDdt={vi.fn()} /></QueryClientProvider></MemoryRouter>);
 const avviso = await screen.findByText(/quali posizioni sono su misura/);
 expect(screen.queryByRole("region", { name: "DDT integrato" })).not.toBeInTheDocument();
 fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
 expect(state.riprova).toHaveBeenCalledOnce();
});
it("senza magazzini dice cosa manca e porta alla bolla, senza il modulo che non può riuscire", async () => {
 const registraDdt = vi.fn();
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<MemoryRouter><QueryClientProvider client={client}><OdaArrivoMerceSheet open inline onOpenChange={vi.fn()} odaId="oda" companyId="company" warehouseId={null} mostraDocumento={false} onOpenDdt={registraDdt} /></QueryClientProvider></MemoryRouter>);
 fireEvent.click(await screen.findByRole("button", { name: "Registra la bolla" }));
 expect(registraDdt).toHaveBeenCalledOnce();
 expect(screen.getByRole("listitem")).toHaveTextContent("Cemento");
 expect(screen.queryByLabelText(/Quantità arrivata/)).not.toBeInTheDocument();
 expect(screen.queryByRole("button", { name: "Conferma ricezione senza bolla" })).not.toBeInTheDocument();
});
it("dal magazzino, senza articoli collegati, rimanda all'ordine già aperto sull'arrivo", async () => {
 state.articolo = null; apri();
 expect(await screen.findByRole("link", { name: "Registra la bolla" })).toHaveAttribute("href", "/azienda/ordini-acquisto/oda?arrivo=1");
});
