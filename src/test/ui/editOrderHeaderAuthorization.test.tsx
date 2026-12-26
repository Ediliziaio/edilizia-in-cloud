import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditOrder from "@/pages/azienda/EditOrder";

const m = vi.hoisted(() => ({
  legacyEdit: false, scoped: true, moneyScoped: false, moneyFull: true, itemsPending: false, from: vi.fn(), rpc: vi.fn(),
  loadDraft: vi.fn((): null => null), saveDraft: vi.fn(), clearDraft: vi.fn(), success: vi.fn(), error: vi.fn(),
  setDraftRestored: vi.fn(), dateToIso: vi.fn((): null => null), isoToDate: vi.fn((): undefined => undefined),
  items: [] as Record<string, unknown>[],
}));
const A = "a0000000-0000-4000-8000-000000000001", O = "ff210000-0000-4000-8000-000000000001", C = "ff270000-0000-4000-8000-000000000001";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "office" }, effectiveCompany: { id: A } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: m.legacyEdit, canViewOrderAmounts: false, canViewCosts: false, onlyAssignedWork: false }) }));
vi.mock("@/hooks/useOrderAuthorization", () => ({ useOrderAuthorization: () => ({ scoped: m.scoped, read: true, edit: true, customer: false, assign: false }) }));
vi.mock("@/hooks/useOrderMoneyAuthorization", () => ({ useOrderMoneyAuthorization: () => ({ scoped: m.moneyScoped, full: m.moneyFull }) }));
vi.mock("@/hooks/useOrderDraft", () => ({ useOrderDraft: () => ({ loadDraft: m.loadDraft, saveDraft: m.saveDraft, clearDraft: m.clearDraft, draftRestored: false, setDraftRestored: m.setDraftRestored, dateToIso: m.dateToIso, isoToDate: m.isoToDate }) }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: [{ id: C, first_name: "Synthetic", last_name: "Customer" }], isLoading: false }) }));
vi.mock("@/hooks/useBonusFiscaliFlags", () => ({ useBonusFiscaliFlags: () => ({ bonusMultipli: false }) }));
vi.mock("@/hooks/useRiferimentiPaCommessa", () => ({ useRiferimentiPaCommessa: () => ({}), useClientePa: () => ({ data: false }), salvaRiferimentiPa: vi.fn() }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useFattureByOrdine: () => ({ data: [] as unknown[], isError: false }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string) => text, dateFnsCampo: (): undefined => undefined }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from, rpc: m.rpc } }));
vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error } }));
vi.mock("@/components/marketing/preventivi/ui/builderUI", () => ({
  QuotePageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
  QuoteCard: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  QuotePrimaryButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
}));
vi.mock("@/components/orders/CreateCustomerDialog", () => ({ CreateCustomerDialog: (): null => null }));
vi.mock("@/components/orders/OrderAttachments", () => ({ OrderAttachments: () => <div data-testid="attachments" /> }));
vi.mock("@/components/orders/FinancialSummary", () => ({ FinancialSummary: (): null => null }));
vi.mock("@/components/orders/ScegliPianoPagamento", () => ({ ScegliPianoPagamento: (): null => null }));
vi.mock("@/components/orders/AssignedToSelect", () => ({ AssignedToSelect: (): null => null }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: (): null => null }));
vi.mock("@/components/salespeople/SalespersonSelect", () => ({ SalespersonSelect: () => <div data-testid="salesperson" /> }));
vi.mock("@/components/orders/riferimentiPa/SezioneRiferimentiPa", () => ({ SezioneRiferimentiPa: (): null => null }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (): null => null }));
vi.mock("@/components/orders/OrderItemsList", () => ({ OrderItemsList: ({ items, onItemsChange, editable }: { items: unknown[]; onItemsChange: (items: unknown[]) => void; editable: boolean }) =>
  <div data-testid="items">{items.length} articoli<button type="button" disabled={!editable} onClick={() => onItemsChange([])}>Rimuovi articoli</button></div> }));

const order: Record<string, string | number | boolean | null> = {
  id: O, company_id: A, customer_id: C, version: 3, updated_at: "2026-12-05T12:00:00Z", description: "Synthetic job", order_code: "LAB",
  internal_notes: "Original notes", total_amount: null, vat_rate: null, financing_cost: null, payment_type: "standard", has_building_bonus: false,
  deposit_amount: null, deposit_2_amount: null, financing_amount: null, balance_amount: null,
  deposit_paid: false, deposit_2_paid: false, financing_paid: false, balance_paid: false,
  assigned_to: null, destination_warehouse_id: null, workflow_kind: "commessa", order_type: "cliente",
  expected_date: null, warehouse_arrival_date: null, work_start_date: null, work_end_date: null,
};
let qc: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();m.legacyEdit = false;m.scoped = true;m.moneyScoped = false;m.moneyFull = true;m.itemsPending = false;
  m.items = [{ id: "ff320000-0000-4000-8000-000000000001", name: "Material already stored", quantity: 2, purchase_price: null, status: "da_ordinare", position: 0 }];
  m.from.mockImplementation((table: string) => {
    let columns = "";
    const response = (): { data: unknown; error: null } => ({ data: table === "orders" ? (columns === "version" ? { version: 4 } : order)
      : table === "profiles" ? { id: C, first_name: "Synthetic", last_name: "Customer" }
        : table === "order_items" ? m.items : table === "order_salespeople" ? null : [], error: null });
    const q = {
      select: (value: string) => { columns = value; return q; }, eq: () => q, order: () => q,
      single: () => Promise.resolve(response()), maybeSingle: () => Promise.resolve(response()),
      then: (resolve: (value: unknown) => void, reject: (error: unknown) => void) =>
        (table === "order_items" && m.itemsPending ? new Promise(() => {}) : Promise.resolve(response())).then(resolve, reject),
    };
    return q;
  });
  m.rpc.mockImplementation((name: string) => {
    const result = { commessa: O, rate: 0, bonus: 0, voci_inserite: 0, voci_aggiornate: 0, voci_rimosse: 0, movimenti_magazzino: 0 };
    if (name === "authorization_order_save") return { abortSignal: () => Promise.resolve({ data: { company_id: A, order_id: O, version: 4, result }, error: null }) };
    return Promise.resolve({ data: result, error: null });
  });
});
afterEach(() => { cleanup();qc?.clear(); });
const draw = () => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[`/azienda/ordini/${O}/modifica`]}><Routes><Route path="/azienda/ordini/:id/modifica" element={<EditOrder />} /><Route path="/azienda/ordini/:id" element={<p>Saved destination</p>} /></Routes></MemoryRouter></QueryClientProvider>);
};
const saveNotes = async () => {
  const input = await screen.findByLabelText("Note Interne");
  await waitFor(() => expect(input).toHaveValue("Original notes"));
  fireEvent.change(input, { target: { value: "Updated header notes" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Salva Modifiche" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Salva Modifiche" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalled());
};

it("submits the real header form without reading or clearing unauthorized child collections", async () => {
  draw();
  await screen.findByLabelText("Note Interne");
  expect(screen.getByTitle("Nuovo cliente")).toBeDisabled();
  await saveNotes();
  expect(m.rpc).toHaveBeenCalledWith("authorization_order_save", expect.objectContaining({
    _patch: expect.objectContaining({ internal_notes: "Updated header notes" }), _items: null, _salesperson: null, _rates: null, _bonus: null,
  }));
  expect(m.from.mock.calls.map(([table]) => table)).not.toContain("order_items");
  expect(m.from.mock.calls.map(([table]) => table)).not.toContain("order_salespeople");
  expect(screen.queryByTestId("items")).not.toBeInTheDocument();
  expect(m.error).not.toHaveBeenCalled();
});
it("keeps the form closed while a collection it would rewrite is still loading", async () => {
  m.legacyEdit = true;m.itemsPending = true;
  draw();
  await waitFor(() => expect(m.from.mock.calls.map(([table]) => table)).toContain("order_items"));
  await new Promise((fine) => setTimeout(fine, 50));
  // Senza i materiali letti non c'è modulo né salvataggio: niente può cancellarli.
  expect(screen.queryByLabelText("Note Interne")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Salva Modifiche" })).not.toBeInTheDocument();
  expect(m.rpc.mock.calls.map(([name]) => name)).not.toContain("authorization_order_save");
  expect(m.rpc.mock.calls.map(([name]) => name)).not.toContain("commessa_salva");
});
it("keeps the complete inherited path and an intentional empty-array deletion distinct from omission", async () => {
  m.legacyEdit = true;m.scoped = false;
  draw();
  await screen.findByText("1 articoli");
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi articoli" }));
  await saveNotes();
  expect(m.rpc).toHaveBeenCalledWith("commessa_salva", expect.objectContaining({ p_voci: [], p_venditore: {}, p_rate: null, p_bonus: null }));
  expect(m.error).not.toHaveBeenCalled();
});
it("keeps partial financial projections from clearing or replacing hidden children in the real legacy editor", async () => {
  m.legacyEdit = true;m.scoped = false;m.moneyScoped = true;m.moneyFull = false;
  draw();await saveNotes();
  expect(m.rpc).toHaveBeenCalledWith("commessa_salva", expect.objectContaining({ p_voci: null, p_venditore: null, p_rate: null, p_bonus: null }));
  expect(m.from.mock.calls.map(([table]) => table)).not.toContain("order_items");
  expect(m.from.mock.calls.map(([table]) => table)).not.toContain("order_salespeople");
  expect(m.error).not.toHaveBeenCalled();
});
