import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

/**
 * 23/12/2026 — La bolla aperta dall'ordine: righe pronte con quello che manca, confronto riga per riga,
 * niente tendina dello stato e un avviso solo. Prima partiva vuota e si riscriveva tutto a mano.
 */
type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({ create: vi.fn(), invoke: vi.fn(), prepara: vi.fn(), righe: [] as Riga[], ordine: {} as Riga, errore: false, letture: 0, lettura: undefined as "ai_subito" | "solo_foto" | undefined }));
vi.mock("@/lib/ddt/preparaPagineBolla", () => ({ preparaPagineBolla: m.prepara }));
vi.mock("@/hooks/useImpostazioniAcquisti", () => ({ useLetturaBolleTelefono: () => ({ data: m.lettura }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canEditWarehouse: true, isAdmin: false }) }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: [{ id: "w" }], isLoading: false, isFetched: true, error: null as null }) }));
vi.mock("@/hooks/usePurchaseOrders", () => ({ usePurchaseOrders: () => ({ orders: [{ id: "oda", oda_number: "ODA-2026-0061", status: "inviato", order_id: "commessa", suppliers: { name: "Prova Posa" }, ...m.ordine }] }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({ useDDTRicezioneMutations: () => ({ createDDT: { mutateAsync: m.create } }), useDDTAttachments: () => ({ uploadMainDDT: { mutateAsync: vi.fn() }, uploadAttachments: { mutateAsync: vi.fn() } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (tabella: string) => {
    const risposta = () => {
      if (tabella !== "purchase_order_items") return { data: [] as unknown[], error: null as null };
      m.letture += 1;
      return m.errore ? { data: null as null, error: { message: "rete assente" } } : { data: m.righe, error: null as null };
    };
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "is", "order", "ilike", "neq", "not"]) q[k] = () => q;
    q.range = q.limit = () => Promise.resolve(risposta());
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    return q;
  };
  return { supabase: { from: da, functions: { invoke: m.invoke } } };
});
vi.mock("@/lib/ddt/dividiPdf", () => ({ paginePdfComeImmagini: vi.fn().mockResolvedValue([]) }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: ({ value }: { value: string | null }) => <output aria-label="Magazzino scelto">{value ?? "quello di partenza"}</output> }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
vi.mock("@/components/orders/SupplierSelect", () => ({ SupplierSelect: (): null => null }));
vi.mock("@/components/ddt/DDTAttachmentUploader", () => ({
  DDTAttachmentUploader: ({ onFilesSelected, title }: { onFilesSelected: (f: { file: File; kind: string }[]) => void; title?: string }) =>
    title ? <button type="button" onClick={() => onFilesSelected([{ file: new File(["a"], "bolla.jpg", { type: "image/jpeg" }), kind: "ddt" }])}>Carica foto finta</button> : null,
}));
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";

const riga = (id: string, extra: Riga = {}): Riga => ({
  id, purchase_order_id: "oda", description: "Gres porcellanato", sku: null, unit_of_measure: "mq", quantity: 62.5, quantity_received: 40, order_items: null, ...extra,
});
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:foto"); URL.revokeObjectURL = vi.fn();
  m.create.mockReset().mockResolvedValue({ id: "d" });
  m.invoke.mockReset();
  m.prepara.mockReset().mockImplementation(async () => {
    const bytes = new TextEncoder().encode("%PDF");
    const file = new File([bytes], "bolla.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", { value: async (): Promise<ArrayBuffer> => bytes.buffer });
    return file;
  });
  m.righe = [riga("a"), riga("b", { description: "Colla per piastrelle", unit_of_measure: "sacchi", quantity: 12, quantity_received: 0 })];
  m.ordine = {}; m.errore = false; m.letture = 0; m.lettura = undefined;
});
afterEach(cleanup);
const apri = (merceGiaRegistrata = false) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><NewDDTDialog open prefillPurchaseOrderId="oda" merceGiaRegistrata={merceGiaRegistrata} restaQui onOpenChange={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>,
);
const compila = () => fireEvent.click(screen.getByRole("button", { name: "Compila ora" }));
const registra = async () => {
  fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-7" } });
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  return m.create.mock.calls[0][0] as { righe: Riga[] } & Riga;
};

it("le righe sono già quelle che mancano e si registrano legate all'ordine", async () => {
  apri(); compila();
  expect(await screen.findByDisplayValue("Gres porcellanato")).toBeInTheDocument();
  expect(screen.getByLabelText("Quantità riga 1")).toHaveValue("22,5");
  expect(screen.getByLabelText("Quantità riga 2")).toHaveValue("12");
  expect(screen.getByText(/Le righe sono quelle che mancano dall'ordine/)).toBeInTheDocument();
  const inviata = await registra();
  expect(inviata).toMatchObject({ purchase_order_id: "oda", stato: "atteso", senzaAvviso: true });
  expect(inviata.righe.map((r) => [r.purchase_order_item_id, r.quantita, r.unita_misura, r.prezzo_unitario])).toEqual([["a", 22.5, "mq", null], ["b", 12, "sacchi", null]]);
});

it("la merce va dove dice l'ordine: in cantiere se è per il cantiere, e si può cambiare", async () => {
  m.ordine = { orders: { order_code: "O-0005" }, document_details: { destinazioneTipo: "cantiere" } };
  apri(); compila();
  expect(await screen.findByRole("button", { name: "Direttamente in cantiere" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByLabelText("Magazzino scelto")).not.toBeInTheDocument();
  expect(await registra()).toMatchObject({ destinazione: "cantiere" });
  cleanup(); m.create.mockClear();
  apri(); compila();
  fireEvent.click(await screen.findByRole("button", { name: "In magazzino" }));
  expect(await registra()).toMatchObject({ destinazione: "magazzino" });
});

it("se l'ordine consegna in un magazzino la bolla lo propone già scelto", async () => {
  m.ordine = { orders: { order_code: "O-0005" }, delivery_warehouse_id: "w" };
  apri(); compila();
  expect(await screen.findByLabelText("Magazzino scelto")).toHaveTextContent("w");
  expect(screen.getByRole("button", { name: "In magazzino" })).toHaveAttribute("aria-pressed", "true");
});

it("correggere la quantità aggiorna il confronto e non perde il legame con l'ordine", async () => {
  apri(); compila();
  fireEvent.change(await screen.findByLabelText("Quantità riga 1"), { target: { value: "20" } });
  const confronto = screen.getByRole("table");
  const celle = within(within(confronto).getAllByRole("row")[1]).getAllByRole("cell").map((c) => c.textContent);
  expect(celle).toEqual(["Gres porcellanato", "62,5 mq", "40 mq", "20 mq", "2,5 mq"]);
  fireEvent.change(screen.getByLabelText("Quantità riga 1"), { target: { value: "25" } });
  expect(within(confronto).getByText("2,5 mq in più")).toBeInTheDocument();
  expect((await registra()).righe[0]).toMatchObject({ purchase_order_item_id: "a", quantita: 25 });
});

it("una riga che l'ordine non ha si dice, e parte senza legame", async () => {
  apri(); compila();
  fireEvent.change(await screen.findByDisplayValue("Colla per piastrelle"), { target: { value: "Pallet a rendere" } });
  expect(screen.getByText(/Non trovo nell'ordine: Pallet a rendere\./)).toBeInTheDocument();
  const inviata = await registra();
  expect(inviata.righe[1]).toMatchObject({ descrizione: "Pallet a rendere", purchase_order_item_id: null });
});

it("se l'ordine non si legge lo dice e si può riprovare, senza righe inventate", async () => {
  m.errore = true;
  apri(); compila();
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile confrontare le righe");
  expect(screen.queryByLabelText("Quantità riga 1")).not.toBeInTheDocument();
  m.errore = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByLabelText("Quantità riga 1")).toHaveValue("22,5");
});

it("dopo «Ricevi merce» non prepara quello che manca: quella merce non è su questa bolla", async () => {
  apri(true); compila();
  expect(await screen.findByLabelText("Numero bolla")).toBeInTheDocument();
  await waitFor(() => expect(m.letture).toBeGreaterThan(0));
  expect(screen.queryByDisplayValue("Gres porcellanato")).not.toBeInTheDocument();
  expect(screen.queryByText(/Le righe sono quelle che mancano dall'ordine/)).not.toBeInTheDocument();
});

it("ordine già arrivato tutto: lo dice invece di proporre righe vuote", async () => {
  m.righe = [riga("a", { quantity_received: 62.5 })];
  apri(); compila();
  expect(await screen.findByText("Di quest'ordine è già arrivato tutto.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Quantità riga 1")).not.toBeInTheDocument();
});

it("gli articoli su misura non si propongono: si spuntano dalla pagina della bolla", async () => {
  m.righe = [riga("a", { description: "Finestra cucina", unit_of_measure: "pz", quantity: 2, quantity_received: 0, order_items: { gruppo_id: "g" } })];
  apri(); compila();
  expect(await screen.findByText("1 articolo su misura: si spunta sulla pagina della bolla.")).toBeInTheDocument();
  expect(screen.queryByDisplayValue("Finestra cucina")).not.toBeInTheDocument();
});

it("la bolla letta dall'AI vince sulla proposta, e le sue righe trovano l'ordine da sole", async () => {
  m.lettura = "ai_subito";
  m.invoke.mockResolvedValue({ data: { success: true, ddt: { intestazione: { numero_ddt: "LETTA-1", data_ddt: "2026-12-20" }, righe_merce: [{ descrizione: "Gres porcellanato", quantita: 18, unita_misura: "mq" }] } }, error: null });
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
  compila();
  await waitFor(() => expect(screen.getByLabelText("Quantità riga 1")).toHaveValue("18"));
  expect(screen.queryByLabelText("Quantità riga 2")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
  await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  expect(m.create.mock.calls[0][0].righe).toEqual([expect.objectContaining({ quantita: 18, purchase_order_item_id: "a", abbinamento: "auto" })]);
});

it("se l'AI legge la testata ma non le righe, restano quelle dell'ordine", async () => {
  m.lettura = "ai_subito";
  m.invoke.mockResolvedValue({ data: { success: true, ddt: { intestazione: { numero_ddt: "LETTA-2" }, righe_merce: [] } }, error: null });
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
  compila();
  expect(await screen.findByDisplayValue("LETTA-2")).toBeInTheDocument();
  expect(await screen.findByLabelText("Quantità riga 1")).toHaveValue("22,5");
});

it("la stessa bolla può consegnare altri ordini: il campo si apre quando serve", async () => {
  apri(); compila();
  await screen.findByLabelText("Quantità riga 1");
  expect(screen.queryByLabelText("Riferimenti ordini d’acquisto")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "La bolla consegna anche altri ordini" }));
  expect(screen.getByLabelText("Riferimenti ordini d’acquisto")).toBeInTheDocument();
});
