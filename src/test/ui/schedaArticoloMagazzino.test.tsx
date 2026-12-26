// La finestra dell'articolo in Magazzino: le bolle confermate stanno in ddt_consegne e le uscite possono non portare la riga.
// Prima diceva «Ricevuti 0 mq» e «Nessuna bolla collegata» accanto a un ordine tutto ricevuto, e veniva voglia di
// ricaricare la bolla (23/12/2026).
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WarehouseItemDetailDialog from "@/components/warehouse/WarehouseItemDetailDialog";
import type { WarehouseItem } from "@/types/warehouse";

type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({ dati: {} as Record<string, Record<string, unknown>[]>, filtri: [] as string[], rotte: [] as string[] }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: true, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q: Record<string, unknown> = {};
  for (const f of ["eq", "in", "or"]) q[f] = (...a: unknown[]) => { m.filtri.push(`${tabella} ${f} ${a.join(" ")}`); return q; };
  const esito = () => m.rotte.includes(tabella) ? { data: null as unknown, error: new Error("offline") } : { data: m.dati[tabella] ?? [], error: null as unknown };
  return Object.assign(q, { select: () => q, order: () => q, range: async (da: number) => da ? { data: [], error: null as unknown } : esito(),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(esito()).then(ok) });
} } }));
vi.mock("@/components/warehouse/ReceiveGoodsModal", () => ({ ReceiveGoodsModal: (): null => null }));
vi.mock("@/components/warehouse/InstallationPhotoCaptureModal", () => ({ InstallationPhotoCaptureModal: (): null => null }));
vi.mock("@/components/orders/TestataScheda", () => ({ BOTTONE_NUOVO: "" }));

const GRES = { id: "gres", name: "Gres 60×60", quantity: 12.5, unita_misura: "mq" };
const bolla = (numero: string, quantita: number, destinazione: string): Riga => ({
  id: `c-${numero}`, tipo: "ingresso", quantita, destinazione, created_at: "2026-12-10T10:00:00Z",
  ddt: { id: `d-${numero}`, numero_ddt: numero, data_ricezione: "2026-12-10", ddt_file_url: null, corriere: null, targa_mezzo: null },
  magazzino: destinazione === "magazzino" ? { name: "Magazzino principale" } : null, articolo: destinazione === "magazzino" ? GRES : null,
});
beforeEach(() => {
  m.filtri.length = 0; m.rotte = [];
  m.dati = {
    ddt_consegne: [bolla("DDT-1", 40, "cantiere"), bolla("DDT-2", 22.5, "magazzino")],
    purchase_order_items_senza_prezzi: [{ id: "po-r", quantity: 62.5, quantity_received: 62.5, purchase_order_id: "po", unit_of_measure: "mq" }],
    purchase_orders: [{ id: "po", oda_number: "ODA-1", status: "ricevuto", expected_delivery_date: null }],
    warehouse_movements: [{ id: "u", quantity: 10, created_at: "2026-12-12T10:00:00Z", movement_type: "scarico", rientro_commessa: false, notes: null }],
  };
});
afterEach(cleanup);
const apri = (altro: Partial<WarehouseItem> = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
    <WarehouseItemDetailDialog open onOpenChange={vi.fn()} onStatusChange={vi.fn()} getSupplierName={() => null} isUpdating={false} item={{
      id: "riga", name: "Gres porcellanato", description: null, quantity: 62.5, unita_misura: "mq", status: "in_magazzino", supplier_id: null, purchase_price: 23.5, notes: null,
      order: { id: "comm", order_code: "C-1", company_id: "az", expected_date: null, work_start_date: null, current_status_id: null, customer: null, client_name: null }, ...altro }} />
  </MemoryRouter></QueryClientProvider>);
const numero = (nome: string) => screen.getByText(nome, { selector: "dt" }).nextElementSibling!.textContent;

it("ricevuti, usciti e bolle vengono dalle consegne confermate", async () => {
  apri();
  await waitFor(() => expect(numero("Usciti")).toBe("10 mq"));
  expect(numero("Quantità")).toBe("62,5 mq");
  expect(numero("Ricevuti")).toBe("62,5 mq");
  expect(screen.getByRole("link", { name: "DDT-1" }).getAttribute("href")).toBe("/azienda/ddt/d-DDT-1");
  expect(screen.getByText("10 dic 2026 · 40 mq · In cantiere")).toBeTruthy();
  expect(screen.getByText("10 dic 2026 · 22,5 mq · Magazzino principale")).toBeTruthy();
  expect(screen.queryByText(/Nessuna bolla collegata/)).toBeNull();
  const scheda = within(screen.getByRole("region", { name: "Articolo di magazzino" }));
  expect(scheda.getByText("Gres 60×60")).toBeTruthy();
  expect(scheda.getByText("12,5 mq in giacenza")).toBeTruthy();
  expect(scheda.queryByText(/Associa un articolo/)).toBeNull();
  // l'uscita registrata senza riga si trova per articolo di magazzino e commessa
  expect(m.filtri).toContain("warehouse_movements or order_item_id.eq.riga,and(order_item_id.is.null,order_id.eq.comm,stock_item_id.in.(gres))");
});

it("lo stesso arrivo fra le ricezioni e sulla bolla conta una volta sola", async () => {
  const ricezione = (id: string, quanti: number, ddt: string | null): Riga => ({ id, quantity_received: quanti, receipt_date: "2026-12-10", ddt_number: id, ddt_photo_url: null, quality_check_status: "ok", ddt_ricezione_id: ddt, warehouse: null, ddt: null });
  m.dati.purchase_order_items_senza_prezzi = [];
  m.dati.goods_receipts = [ricezione("doppia", 40, "d-DDT-1"), ricezione("A MANO", 5, null)];
  apri();
  await waitFor(() => expect(numero("Ricevuti")).toBe("67,5 mq"));
  expect(screen.queryByText("doppia")).toBeNull();
  expect(screen.getByText("A MANO")).toBeTruthy();
  expect(screen.getByText("Conforme")).toBeTruthy(); // non il codice «ok»
});

it("un ordine in un'altra unità non gonfia i ricevuti", async () => {
  m.dati.purchase_order_items_senza_prezzi = [{ id: "po-r", quantity: 90, quantity_received: 90, purchase_order_id: "po", unit_of_measure: "conf" }];
  apri();
  await waitFor(() => expect(numero("Ricevuti")).toBe("62,5 mq"));
  expect(screen.getByText("90/90 conf")).toBeTruthy();
});

it("merce già in cantiere: si registra la posa, non si riceve di nuovo", async () => {
  m.dati.ddt_consegne = [bolla("DDT-1", 62.5, "cantiere")];
  apri({ status: "in_cantiere", fulfillment_status: "received" });
  expect(screen.getByRole("button", { name: /Registra Installazione/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Ricevi Merce/ })).toBeNull();
  expect(await screen.findByText("Consegnato in cantiere")).toBeTruthy();
});

it("se le bolle non si leggono lo dice, e non mostra zero", async () => {
  m.rotte = ["ddt_consegne"];
  apri();
  await screen.findByRole("alert");
  expect(numero("Ricevuti")).toBe("—");
  await waitFor(() => expect(m.filtri.some((f) => f.startsWith("warehouse_movements"))).toBe(true));
  expect(numero("Usciti")).toBe("—");
  expect(screen.queryByText(/Nessuna bolla collegata/)).toBeNull();
});
