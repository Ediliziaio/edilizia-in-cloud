import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const m = vi.hoisted(() => ({
  create: vi.fn(),
  upload: vi.fn(),
  magazzini: [] as Array<{ id: string; is_default?: boolean }>,
  commessa: null as null | { id: string; order_code: string },
  admin: false,
  creaMagazzino: vi.fn(),
  carica: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canEditWarehouse: true, isAdmin: m.admin }) }));
vi.mock("@/hooks/useWarehouses", () => ({
  useWarehouses: () => ({ warehouses: m.magazzini, isLoading: false, isFetched: true, error: null as null, createWarehouse: m.creaMagazzino }),
}));
vi.mock("@/lib/ddt/caricoAlSalvataggio", async (orig) => ({
  ...(await orig<typeof import("@/lib/ddt/caricoAlSalvataggio")>()),
  caricaAlSalvataggio: m.carica,
  avvisaEsitoCarico: vi.fn(),
}));
vi.mock("@/hooks/usePurchaseOrders", () => ({
  usePurchaseOrders: () => ({
    orders: [
      {
        id: "p",
        oda_number: "ODA-P",
        status: "inviato",
        order_id: m.commessa?.id ?? null,
        orders: m.commessa,
        suppliers: { name: "Fornitore demo" },
      },
    ],
  }),
}));
vi.mock("@/hooks/useDDTRicezione", () => ({
  useDDTRicezioneMutations: () => ({ createDDT: { mutateAsync: m.create } }),
  useDDTAttachments: () => ({ uploadMainDDT: { mutateAsync: m.upload }, uploadAttachments: { mutateAsync: m.upload } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({
  WarehouseSelect: ({ value, placeholder }: { value?: string | null; placeholder?: string }) => <p>{value ? `Magazzino ${value}` : placeholder}</p>,
}));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
vi.mock("@/components/orders/SupplierSelect", () => ({ SupplierSelect: (): null => null }));
vi.mock("@/components/ddt/DDTAttachmentUploader", () => ({ DDTAttachmentUploader: (): null => null }));
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";
beforeEach(() => {
  m.create.mockReset().mockResolvedValue({ id: "d" });
  m.magazzini = [];
  m.commessa = null;
  m.admin = false;
  m.creaMagazzino.mockReset().mockResolvedValue({ id: "nuovo" });
  m.carica.mockReset().mockResolvedValue({ stato: "sospeso", righe: 0, escluse: [] });
});
afterEach(cleanup);
const apriAllaVerifica = (ordine: string | null = "p") => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <NewDDTDialog open prefillPurchaseOrderId={ordine} restaQui onOpenChange={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Compila ora" }));
  fireEvent.change(screen.getByLabelText("Quantità ricevuta"), { target: { value: "2" } });
};

it("senza magazzini e con la commessa dall'ODA la bolla parte per il cantiere (11/11/2026)", async () => {
  m.commessa = { id: "c", order_code: "C-1" };
  apriAllaVerifica();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ destinazione: "cantiere" });
});

it("senza magazzini niente elenco vuoto: c'è l'indicazione su cosa fare", () => {
  apriAllaVerifica();
  expect(screen.queryByText("Scegli il magazzino")).not.toBeInTheDocument();
  expect(screen.getByText(/Non hai magazzini/)).toBeInTheDocument();
});

it("con i magazzini l'ordine senza commessa entra in magazzino, e si legge quale", async () => {
  m.magazzini = [{ id: "altro" }, { id: "w", is_default: true }];
  apriAllaVerifica();
  expect(screen.getByText("Magazzino w")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ destinazione: "magazzino", warehouse_id: "w" });
});

it("con più magazzini e nessun predefinito non ne sceglie uno a caso", () => {
  m.magazzini = [{ id: "a" }, { id: "b" }];
  apriAllaVerifica();
  expect(screen.getByText("Scegli il magazzino")).toBeInTheDocument();
});

// 23/12/2026 — L'ordine di una commessa dice al fornitore «Cantiere della commessa»: la bolla proponeva
// comunque il magazzino e la merce del cantiere finiva in giacenza.
it("con i magazzini l'ordine di una commessa va in cantiere, come c'è scritto, e si può cambiare", async () => {
  m.magazzini = [{ id: "w" }];
  m.commessa = { id: "c", order_code: "C-1" };
  apriAllaVerifica();
  expect(screen.getByRole("button", { name: "Direttamente in cantiere" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Dall'ordine")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "In magazzino" }));
  expect(screen.queryByText("Dall'ordine")).not.toBeInTheDocument();
  expect(screen.getByText("Magazzino w")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ destinazione: "magazzino", warehouse_id: "w" });
});

// 23/12/2026 — Aprendo dall'ordine lo stato lo dà la conferma della consegna: la tendina, che partiva da
// «Atteso (pre-avviso)» con la merce davanti, non c'è più. Resta solo il danno segnalato da chi riceve.
it("dall'ordine lo stato non si sceglie: resta da confermare, o «non conforme» se c'è un danno", async () => {
  apriAllaVerifica();
  expect(screen.queryByRole("combobox", { name: "Stato bolla" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ stato: "atteso", has_damages: false });
  cleanup();
  apriAllaVerifica();
  fireEvent.click(screen.getByRole("switch", { name: "Danni o non conformità" }));
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(2));
  expect(m.create.mock.calls[1][0]).toMatchObject({ stato: "non_conforme", has_damages: true });
});

it("senza magazzini la bolla «in magazzino» si registra lo stesso, col carico in sospeso (12/11/2026)", async () => {
  apriAllaVerifica(null);
  expect(screen.getByText(/il carico resta in sospeso finché l'amministratore/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("combobox", { name: "Stato bolla" }));
  fireEvent.click(screen.getByRole("option", { name: "Parziale" }));
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ destinazione: "magazzino", magazzinoFacoltativo: true });
  expect(m.carica).not.toHaveBeenCalled();
});

it("l'amministratore crea il magazzino dalla bolla, già predefinito", async () => {
  m.admin = true;
  apriAllaVerifica();
  expect(screen.getByLabelText("Nome del magazzino")).toHaveValue("Magazzino principale");
  fireEvent.click(screen.getByRole("button", { name: "Crea il magazzino" }));
  await waitFor(() => expect(m.creaMagazzino).toHaveBeenCalledWith(expect.objectContaining({ name: "Magazzino principale", is_default: true, is_active: true, type: "main" })));
  expect(await screen.findByText(/Magazzino creato/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0]).toMatchObject({ warehouse_id: "nuovo" });
});
