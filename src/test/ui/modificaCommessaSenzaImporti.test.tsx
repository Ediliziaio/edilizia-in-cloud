/**
 * Modifica commessa senza «Venduto e importi» (14/11/2026).
 *
 * Chi modifica le commesse ma non vede gli importi riceve dalla vista totale, IVA e rate vuoti.
 * Salvando, la pagina li rimandava indietro: il totale diventava 0 e il piano dei pagamenti una
 * sola rata «Saldo» da 0. In più il controllo «importo maggiore di zero» non lo lasciava salvare.
 * Ora la parte economica non si mostra, non si controlla e non si salva.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ importi: false, rpc: vi.fn(), erroreGenerico: vi.fn(), letture: {} as Record<string, { data: unknown; error: unknown }> }));
const empty: never[] = [];
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" }, user: { id: "user" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewOrders: true, canEditOrders: true, onlyAssigned: false, canViewOrderAmounts: m.importi, canViewCosts: false }) }));
vi.mock("@/hooks/useBonusFiscaliFlags", () => ({ useBonusFiscaliFlags: () => ({ bonusMultipli: false }) }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: [] as never[], isLoading: false }) }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useFattureByOrdine: () => ({ data: empty, isError: false }) }));
vi.mock("@/components/orders/CreateCustomerDialog", () => ({ CreateCustomerDialog: (): null => null }));
vi.mock("@/components/orders/OrderAttachments", () => ({ OrderAttachments: (): null => null }));
vi.mock("@/components/orders/OrderItemsList", () => ({ OrderItemsList: (): null => null }));
vi.mock("@/components/orders/FinancialSummary", () => ({ FinancialSummary: () => <output aria-label="Parte economica" /> }));
vi.mock("@/components/salespeople/SalespersonSelect", () => ({ SalespersonSelect: (): null => null }));
vi.mock("@/components/orders/AssignedToSelect", () => ({ AssignedToSelect: (): null => null }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: (): null => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (tabella: string) => {
    const catena: Record<string, unknown> = {};
    catena.select = () => catena; catena.eq = () => catena;
    catena.order = async () => m.letture[tabella] ?? { data: [] as never[], error: null as unknown };
    catena.maybeSingle = async () => m.letture[tabella] ?? { data: { version: 2 }, error: null as unknown };
    return catena;
  };
  return { supabase: { from: da, rpc: m.rpc } };
});

import EditOrder from "@/pages/azienda/EditOrder";
import { toast } from "sonner";

function apri(altro: Record<string, unknown> = {}, daLeggere: string[] = []) {
  const qc = new QueryClient({ mutationCache: new MutationCache({ onError: () => m.erroreGenerico() }), defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  // Dalla vista: chi non ha il diritto riceve importi e IVA a null.
  qc.setQueryData(["order", "order"], { id: "order", customer_id: "cliente", description: "Ristrutturazione", total_amount: null, vat_rate: null, payment_type: null, updated_at: "2025-01-01T00:00:00Z", version: 1, ...altro });
  for (const key of [["order-items", "order"], ["order-installments", "order"], ["order-bonus-lines", "order"], ["order-statuses", "company"]]) if (!daLeggere.includes(key[0])) qc.setQueryData(key, []);
  if (!daLeggere.includes("order-salesperson")) qc.setQueryData(["order-salesperson", "order"], null);
  qc.setQueryData(["order-customer", "cliente"], { id: "cliente", first_name: "Cliente", last_name: "Demo" });
  qc.setQueryData(["edit-order-variazioni-approvate", "company", "order"], 0);
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/azienda/ordini/order/modifica"]}><Routes><Route path="/azienda/ordini/:id/modifica" element={<EditOrder />} /></Routes></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { m.importi = false; m.letture = {}; m.rpc.mockReset(); m.rpc.mockResolvedValue({ data: {}, error: null }); localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe("Modifica commessa senza «Venduto e importi»", () => {
  it("non mostra la parte economica e dice chi la gestisce", async () => {
    apri();
    await screen.findByDisplayValue("Ristrutturazione");
    expect(screen.queryByLabelText("Parte economica")).toBeNull();
    expect(screen.getByText(/«Venduto e importi»/)).toBeInTheDocument();
  });

  it("salva la descrizione senza toccare totale, IVA, rate e bonus", async () => {
    apri();
    fireEvent.change(await screen.findByDisplayValue("Ristrutturazione"), { target: { value: "Ristrutturazione bagno" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva Modifiche" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalled());
    const [nome, args] = m.rpc.mock.calls[0];
    expect(nome).toBe("commessa_salva");
    expect(args.p_campi).toMatchObject({ description: "Ristrutturazione bagno" });
    for (const k of ["total_amount", "vat_rate", "payment_type", "tetto_importo", "financing_cost"]) expect(args.p_campi, k).not.toHaveProperty(k);
    expect(args.p_rate).toBeNull();
    expect(args.p_bonus).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("chi ha il permesso vede la parte economica come prima", async () => {
    m.importi = true;
    apri();
    await screen.findByDisplayValue("Ristrutturazione");
    expect(screen.getByLabelText("Parte economica")).toBeInTheDocument();
  });

  it("contratto sotto le fasi: chiede il motivo e risalva con quello", async () => {
    m.importi = true;
    m.rpc.mockImplementation(async (nome: string) => nome === "commessa_salva"
      ? { data: null, error: { code: "EC001", message: "sotto le fasi", details: '{"venduto":85000,"limite":1000,"eccedenza":84000}' } }
      : { data: {}, error: null });
    apri({ total_amount: 1000, vat_rate: 22, payment_type: "bank_transfer" });
    await screen.findByDisplayValue("Ristrutturazione");
    fireEvent.click(screen.getByRole("button", { name: "Salva Modifiche" }));
    expect(await screen.findByText(/84\.000,00/)).toBeInTheDocument();
    // L'avviso generico di App.tsx non deve comparire sotto la finestra.
    expect(m.erroreGenerico).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Motivo del superamento"), { target: { value: "Sconto concordato" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma e salva" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("commessa_salva_sotto_fasi", expect.objectContaining({ p_motivo: "Sconto concordato", p_commessa: "order" })));
  });
});

// 22/12/2026: il salvataggio riscrive per intero rate, righe bonus, materiali e venditore. Con una lettura
// fallita la pagina partiva da un elenco vuoto, e «Salva Modifiche» cancellava quello vero.
describe("Modifica commessa con dati non letti", () => {
  const guasto = { data: null as unknown, error: { message: "guasto di prova" } };
  const vere = ["Acconto", "Al secondo SAL", "Saldo"].map((label, i) => ({
    id: `r${i}`, position: i, label, type: i === 2 ? "balance" : "deposit", amount: 100, is_paid: i === 0, trigger_evento: "data_fissa",
  }));
  const commessa = { total_amount: 300, vat_rate: 0, payment_type: "standard", deposit_amount: 50, balance_amount: 250 };

  it.each([["order_installments", "order-installments"], ["order_bonus_lines", "order-bonus-lines"], ["order_items", "order-items"], ["order_salespeople", "order-salesperson"]])(
    "%s: il modulo resta chiuso e lo dice, senza lasciare bozze; con «Riprova» si apre", async (tabella, chiave) => {
      m.importi = true;
      m.letture[tabella] = guasto;
      apri(commessa, [chiave]);
      expect(await screen.findByRole("alert")).toHaveTextContent("Alcuni dati della commessa non si sono caricati: salvare adesso li cancellerebbe.");
      expect(screen.queryByRole("button", { name: "Salva Modifiche" })).toBeNull();
      expect(screen.queryByDisplayValue("Ristrutturazione")).toBeNull();
      m.letture[tabella] = { data: tabella === "order_salespeople" ? null : [], error: null };
      fireEvent.pointerDown(screen.getByRole("button", { name: "Riprova" }));
      fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
      expect(await screen.findByDisplayValue("Ristrutturazione")).toBeInTheDocument();
      expect(screen.queryByText(/salvare adesso li cancellerebbe/)).toBeNull();
      expect(localStorage.getItem("order-draft-company-order")).toBeNull();
    });

  it("lette al secondo tentativo, si salvano le rate vere coi loro id e non quelle ricavate dalla commessa", async () => {
    m.importi = true;
    m.letture.order_installments = guasto;
    apri(commessa, ["order-installments"]);
    await screen.findByRole("alert");
    m.letture.order_installments = { data: vere, error: null };
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await screen.findByDisplayValue("Ristrutturazione");
    fireEvent.click(screen.getByRole("button", { name: "Salva Modifiche" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("commessa_salva", expect.anything()));
    const rate = m.rpc.mock.calls.find(([nome]) => nome === "commessa_salva")![1].p_rate as Array<{ id: string; is_paid: boolean }>;
    expect(rate.map((r) => r.id)).toEqual(["r0", "r1", "r2"]);
    expect(rate[0].is_paid).toBe(true);
  });

  it("chi non vede gli importi non riscrive le rate, ma i materiali sì: solo quelli lo fermano", async () => {
    m.letture.order_installments = guasto;
    apri({}, ["order-installments"]);
    expect(await screen.findByDisplayValue("Ristrutturazione")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva Modifiche" })).toBeEnabled();
    cleanup();
    m.letture.order_items = guasto;
    apri({}, ["order-installments", "order-items"]);
    expect(await screen.findByRole("alert")).toHaveTextContent(/salvare adesso li cancellerebbe/);
    expect(screen.queryByRole("button", { name: "Salva Modifiche" })).toBeNull();
  });
});
