// Materiale preso dal magazzino: l'ufficio sceglie il prodotto e parte lo scarico, una riga per volta.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), edita: true, contratto: [] as unknown[], prodotti: [{ id: "p1", name: "Sacco cemento", quantity_available: 55, unita_misura: "sacchi" }] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => {
  const prodotti = { select: () => prodotti, eq: () => prodotti, gt: () => prodotti, order: () => prodotti, range: async (da: number, a: number) => ({ data: m.prodotti.slice(da, a + 1), error: null as unknown }) };
  const fornitori = { select: () => fornitori, eq: () => fornitori, order: async () => ({ data: [] as unknown[], error: null as unknown }) };
  const contratto = { select: () => contratto, eq: () => contratto, limit: async () => ({ data: m.contratto, error: null as unknown }) };
  return { supabase: { rpc: m.rpc, from: (t: string) => (t === "warehouse_stock" ? prodotti : t === "order_items" ? contratto : fornitori) } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: m.edita }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { MaterialiDaRegolarizzare } from "@/components/orders/materiali/MaterialiDaRegolarizzare";

const apri = () => render(<QueryClientProvider client={new QueryClient()}><MaterialiDaRegolarizzare orderId="o" /></QueryClientProvider>);
const riga = { rapportino_id: "r", chiave: "sacco cemento|2.5", data_lavoro: "2026-11-03", nome: "Sacco cemento", quantita: 2.5, unita: "sacco", fornitore: null as string | null, provenienza: "magazzino" };

afterEach(() => { cleanup(); m.rpc.mockReset(); m.edita = true; m.contratto = []; m.prodotti = [{ id: "p1", name: "Sacco cemento", quantity_available: 55, unita_misura: "sacchi" }]; });

const apriScarico = async () => {
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  await screen.findByText(/55 disponibili/);
  return screen.getByRole("textbox", { name: "Quantità di Sacco cemento" });
};

it("accetta i decimali scritti all'italiana e manda l'unità dell'articolo", async () => {
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  const input = await apriScarico();
  expect(input).toHaveValue("2,5");
  for (const sbagliata of ["56", "0", "", "due"]) {
    fireEvent.change(input, { target: { value: sbagliata } });
    expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
  }
  fireEvent.change(input, { target: { value: "3,25" } });
  fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_scarica_magazzino", {
    p_order_id: "o", p_righe: [{ rapportino_id: "r", chiave: "sacco cemento|2.5", stock_item_id: "p1", quantita: 3.25, unita: "sacchi" }],
  }));
});

it("con un'altra unità la quantità si scrive in quella dell'articolo, e i pezzi restano interi", async () => {
  m.prodotti = [{ id: "p1", name: "Sacco cemento", quantity_available: 55, unita_misura: "pz" }];
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  const input = await apriScarico();
  expect(input).toHaveValue("");
  expect(screen.getByText(/Scrivi quanto è uscito, in pz/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: "2,5" } });
  expect(screen.getByText("Questo articolo si conta a pezzi interi.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "3" } });
  expect(screen.getByRole("button", { name: "Scarica" })).toBeEnabled();
});

it("senza il permesso di magazzino lo scarico non si offre", async () => {
  m.edita = false;
  m.rpc.mockImplementation(async () => ({ data: [riga], error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  expect(screen.queryByRole("button", { name: "Scarica dal magazzino" })).toBeNull();
});

/**
 * Il materiale dichiarato in un rapportino inviato e mai approvato (09/12/2026). Di sopra non ci
 * può stare — da lì si crea una bolla di entrata — ma finché nessuno lo vede non esiste per
 * nessuno, e il pannello non compariva nemmeno.
 */
const inAttesa = { rapportino_id: "r2", data_lavoro: "2026-10-01", nome: "Cemento", quantita: 5, unita: "sacco" };

it("mostra i dichiarati non ancora approvati, e non si possono scegliere", async () => {
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [riga] : f === "materiali_dichiarati_non_approvati" ? [inAttesa] : 1, error: null,
  }));
  apri();
  await screen.findByText("In attesa di approvazione (1)");
  expect(screen.getByText("Cemento")).toBeInTheDocument();
  // Una sola casella: quella del materiale approvato. Sul dichiarato non c'è niente da spuntare.
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByRole("checkbox")).toHaveAccessibleName("Scegli Sacco cemento");
});

// Era il caso peggiore: niente di approvato, pannello assente, e il cemento dichiarato a luglio
// invisibile a tutti.
it("compare anche quando da regolarizzare non c'è niente", async () => {
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [] : f === "materiali_dichiarati_non_approvati" ? [inAttesa] : 1, error: null,
  }));
  apri();
  await screen.findByText("In attesa di approvazione (1)");
  expect(screen.queryByText(/Materiali da regolarizzare/)).not.toBeInTheDocument();
});

it("senza niente di niente non si vede nulla", async () => {
  m.rpc.mockImplementation(async () => ({ data: [], error: null }));
  const { container } = apri();
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

/**
 * L'avviso che evita il doppio costo: il materiale che il contratto già prevedeva si aggancia alla
 * sua riga, e da lì vale la regola di sempre (lo scarico coperto da un ordine non si somma).
 * L'ufficio può dire che è un'altra cosa: si propone, non si impone.
 */
it("propone la riga del contratto, e la porta nello scarico", async () => {
  m.contratto = [{ id: "oi1", name: "Sacco cemento 25 kg", description: null }];
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  await screen.findByText(/Il contratto lo prevedeva già/);
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  // Nel dialogo la decisione si legge, non si ripete: l'avviso sta una volta sola, nell'elenco.
  await screen.findByText(/Va sulla riga del contratto/);

  await screen.findByText(/55 disponibili/);
  fireEvent.change(screen.getByRole("textbox", { name: "Quantità di Sacco cemento" }), { target: { value: "3" } });

  fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_scarica_magazzino", expect.objectContaining({
    p_righe: [expect.objectContaining({ order_item_id: "oi1" })],
  })));
});

it("la stessa riga va anche sulla bolla, col prezzo che l'ufficio scrive", async () => {
  m.contratto = [{ id: "oi1", name: "Sacco cemento 25 kg", description: null }];
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Prezzo al sacco di Sacco cemento" }), { target: { value: "8,90" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea bolla di entrata" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_regolarizza", expect.objectContaining({
    p_righe: [expect.objectContaining({ order_item_id: "oi1", prezzo_unitario: "8.90" })],
  })));
});

// Senza prezzo la bolla si fa lo stesso: registrare la merce arrivata conta più del suo valore.
it("senza prezzo la bolla si fa lo stesso", async () => {
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(screen.getByRole("button", { name: "Crea bolla di entrata" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_regolarizza", expect.objectContaining({
    p_righe: [expect.not.objectContaining({ prezzo_unitario: expect.anything() })],
  })));
});

it("«è un'altra cosa» stacca la riga, e il costo resta a parte", async () => {
  m.contratto = [{ id: "oi1", name: "Sacco cemento 25 kg", description: null }];
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(await screen.findByRole("button", { name: "È un'altra cosa" }));
  await screen.findByText(/Costo a parte/);
  fireEvent.click(screen.getByRole("button", { name: "Crea bolla di entrata" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_regolarizza", expect.objectContaining({
    p_righe: [expect.not.objectContaining({ order_item_id: expect.anything() })],
  })));
});

// Senza niente che somigli, nessun avviso: l'ufficio non deve leggere un allarme per ogni riga.
it("niente avviso se il contratto non lo prevedeva", async () => {
  m.contratto = [{ id: "oi1", name: "Tubo multistrato", description: null }];
  m.rpc.mockImplementation(async (f: string) => ({ data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  await screen.findByText(/55 disponibili/);
  expect(screen.queryByText(/Il contratto lo prevedeva/)).not.toBeInTheDocument();
});

// Col solo nome identico il materiale restava senza prodotto e l'ufficio lo cercava a mano.
it("riconosce il prodotto anche quando il nome non è identico", async () => {
  m.prodotti = [{ id: "p9", name: "Pannello polistirene EPS 100", quantity_available: 40, unita_misura: "pannello" }];
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [{ ...riga, rapportino_id: "r2", chiave: "pannelli|30", nome: "pannelli in polistirene", quantita: 30, unita: "pannello" }] : 1,
    error: null,
  }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli pannelli in polistirene" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  await screen.findByText(/40 disponibili/);
  fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_scarica_magazzino", expect.objectContaining({
    p_righe: [expect.objectContaining({ stock_item_id: "p9" })],
  })));
});

it("non sceglie il primo deposito quando lo stesso prodotto è presente in due magazzini", async () => {
  m.prodotti = ["Centrale", "Cantiere A"].map(name => ({
    id: name, name: riga.nome, quantity_available: 8, unita_misura: "sacco", warehouses: { name },
  }));
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [{ ...riga, quantita: 2, chiave: "sacco cemento|2" }] : 1, error: null,
  }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  fireEvent.focus(screen.getByRole("textbox", { name: "Cerca il prodotto per Sacco cemento" }));
  const cantiere = await screen.findByRole("button", { name: /Cantiere A/ });
  expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
  fireEvent.click(cantiere);
  fireEvent.click(screen.getByRole("button", { name: "Scarica" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("materiali_scarica_magazzino", expect.objectContaining({
    p_righe: [expect.objectContaining({ stock_item_id: "Cantiere A", quantita: 2 })],
  })));
});

it("trova il prodotto anche oltre i primi mille articoli disponibili", async () => {
  m.prodotti = Array.from({ length: 1001 }, (_, i) => ({
    id: String(i), name: i === 1000 ? riga.nome : "Articolo " + i, quantity_available: 8,
  }));
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [riga] : 1, error: null,
  }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  await screen.findByText(/8 disponibili/);
});

it("somma i prelievi per lo stesso articolo prima di confermare più rapportini", async () => {
  const righe = ["prima", "seconda"].map(rapportino_id => ({
    ...riga, rapportino_id, chiave: "sacco cemento|30", quantita: 30,
  }));
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? righe : 1, error: null,
  }));
  apri();
  for (const scelta of await screen.findAllByRole("checkbox", { name: "Scegli Sacco cemento" })) {
    fireEvent.click(scelta);
  }
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  await screen.findAllByText(/55 disponibili/);
  const scarica = screen.getByRole("button", { name: "Scarica" });
  expect(scarica).toBeDisabled();
  fireEvent.change(screen.getAllByRole("textbox", { name: "Quantità di Sacco cemento" })[1], { target: { value: "25" } });
  expect(scarica).toBeEnabled();
});

it("per la fornitura del cliente non propone né costo aziendale né scarico", async () => {
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "materiali_da_regolarizzare" ? [{ ...riga, provenienza: "cliente" }] : [], error: null,
  }));
  apri();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli Sacco cemento" }));
  expect(screen.getByRole("button", { name: "Scarica dal magazzino" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crea bolla di entrata" })).toBeDisabled();
  expect(screen.queryByLabelText(/Prezzo al/)).toBeNull();
});
