import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  toastError: vi.fn(),
  magazzini: [] as Array<{ id: string }>,
  consegne: [] as Array<Record<string, unknown>>,
  quote: [] as Array<{riga_id: string; quantita: number}>,
  quoteError: false,
  quantita: 10,
}));
vi.mock("sonner", () => ({ toast: { error: m.toastError, success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuthUser: () => ({ user: { id: "utente" } }) }));
vi.mock("@/hooks/useWarehouses", () => ({
  useWarehouses: () => ({ warehouses: m.magazzini, isLoading: false, isFetched: true, error: null as null }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ solaLettura: false, canEditOrders: true, canManagePurchasing: true, canEditWarehouse: true }),
}));
vi.mock("@/hooks/useConsegneDDT", () => ({
  useConsegneDDT: () => ({ data: m.consegne, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/hooks/useQuoteRicezioniDDT", () => ({ useQuoteRicezioniDDT: () => ({ data: m.quote, isLoading: false, isError: m.quoteError, refetch: vi.fn() }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({
  useDDTRighe: () => ({
    data: [
      {
        id: "r1",
        descrizione: "Cemento",
        quantita: m.quantita,
        unita_misura: "sacchi",
        prezzo_unitario: null as null,
        purchase_order_item_id: null as null,
        order_item_id: null as null,
        movimento_id: null as null,
        arrivo_registrato_il: null as null,
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/lib/ddt/documentiPersistenti", () => ({
  documentiDb: {
    rpc: m.rpc,
    from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: [] as unknown[], error: null as null }) }) }) }),
  },
}));
vi.mock("@/lib/listino/loadCatalogPages", () => ({ loadCatalogPages: async () => [] as unknown[] }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: () => <p>selettore magazzino</p> }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({
  OrderSelectCombobox: ({ value }: { value?: string }) => <p>commessa: {value ?? "da scegliere"}</p>,
}));
import { ConsegneDDTCard } from "@/components/ddt/ConsegneDDTCard";

const ddt = (extra: Record<string, unknown> = {}) =>
  ({
    id: "d",
    company_id: "az",
    supplier_id: null,
    destinazione: "magazzino",
    order_id: null,
    warehouse_id: null,
    ...extra,
  }) as never;
const apri = (d = ddt(), proponiSubito = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ConsegneDDTCard ddt={d} proponiSubito={proponiSubito} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const selezionaRiga = () => fireEvent.click(screen.getAllByRole("checkbox")[0]);

beforeEach(() => {
  localStorage.clear();
  m.rpc.mockReset();
  m.toastError.mockReset();
  m.magazzini = [];
  m.consegne = [];
  m.quote = [];
  m.quoteError = false;
  m.quantita = 10;
});
afterEach(cleanup);

it("non propone una seconda consegna per quantità già collegate a una ricezione", () => {
  m.quote = [{ riga_id: "r1", quantita: 10 }];
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  expect(screen.queryByRole("button", { name: "Seleziona tutte e proponi" })).not.toBeInTheDocument();
});

it("propone solo il residuo se la ricezione collegata copre parte della bolla", () => {
  m.quote = [{ riga_id: "r1", quantita: 4 }];
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  selezionaRiga();
  expect(screen.getByRole("textbox", { name: "Quantità consegnata Cemento" })).toHaveValue("6");
});

it("blocca la consegna se non riesce a controllare le ricezioni collegate", () => {
  m.quoteError = true;
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a controllare le consegne precedenti");
  expect(screen.queryByRole("button", { name: "Seleziona tutte e proponi" })).not.toBeInTheDocument();
});

// 11/11/2026 — Spunta, «Conferma N consegne» e «Crea nuovi articoli» erano
// sempre in pagina, anche a zero righe scelte («Conferma 0 consegne»).
it("le azioni della consegna compaiono solo con almeno una riga selezionata", () => {
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  expect(screen.queryByRole("button", { name: /Conferma \d+ consegn/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/Ho controllato quantità/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Crea nuovi articoli per le selezionate" })).not.toBeInTheDocument();
  // «Seleziona tutte e proponi» resta: è il modo di cominciare.
  expect(screen.getByRole("button", { name: "Seleziona tutte e proponi" })).toBeInTheDocument();

  selezionaRiga();
  expect(screen.getByRole("button", { name: /Conferma 1 consegna/ })).toBeDisabled();
  expect(screen.getByText(/Ho controllato quantità/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Crea nuovi articoli per le selezionate" })).toBeInTheDocument();

  selezionaRiga();
  expect(screen.queryByRole("button", { name: /Conferma \d+ consegn/ })).not.toBeInTheDocument();
});

it("le spiegazioni stanno nel suggerimento, non in paragrafi", () => {
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  expect(screen.queryByText(/Ricevuto e consumato restano distinti\.$/)).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: /Ricevuto e consumato restano distinti/ })).toBeInTheDocument();
});

it("le consegne già confermate restano visibili, una riga ciascuna", () => {
  m.consegne = [
    { id: "k1", riga_id: "r1", quantita: 4, unita_misura: "sacchi", tipo: "ingresso", destinazione: "cantiere", order_id: "c1" },
  ];
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  const elenco = screen.getByRole("list", { name: "Consegne confermate" });
  expect(elenco).toHaveTextContent("4 sacchi");
  expect(elenco).toHaveTextContent("Cemento");
  expect(elenco).toHaveTextContent("Consegnato in cantiere");
});

it.each(["0", "-1", "non numerico", "11"])("blocca %s prima del salvataggio e spiega la quantità da correggere", (q) => {
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  selezionaRiga();
  fireEvent.click(screen.getByRole("button", { name: "Crea nuovi articoli per le selezionate" }));
  const campo = screen.getByRole("textbox", { name: "Quantità consegnata Cemento" });
  fireEvent.change(campo, { target: { value: q } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Ho controllato quantità/ }));
  expect(screen.getByRole("button", { name: "Conferma 1 consegna" })).toBeDisabled();
  expect(campo).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent(q === "11" ? /massimo 10/ : /maggiore di zero/);
  expect(m.rpc).not.toHaveBeenCalled();
});

it("salva una quantità decimale con virgola senza trasformarla in un intero", async () => {
  m.rpc.mockResolvedValue({ data: { righe: 1 }, error: null });
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  selezionaRiga();
  fireEvent.click(screen.getByRole("button", { name: "Crea nuovi articoli per le selezionate" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Quantità consegnata Cemento" }), { target: { value: "2,5" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma 1 consegna" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Conferma 1 consegna" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("ddt_conferma_consegna", expect.objectContaining({ p_righe: [expect.objectContaining({ quantita: 2.5, destinazione: "cantiere", crea_articolo: true })] })));
});

it("non ripropone una consegna già completata dalla somma di decimali", () => {
  m.quantita = 0.8;
  m.consegne = [0.1, 0.7].map((q, i) => ({ id: `k${i}`, riga_id: "r1", quantita: q, tipo: "ingresso", destinazione: "cantiere", unita_misura: "sacchi" }));
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  expect(screen.queryByRole("button", { name: "Seleziona tutte e proponi" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: /Cemento Da confermare/ })).not.toBeInTheDocument();
});

it("propone il residuo decimale della bolla senza cifre spurie", () => {
  m.quantita = 0.3;
  m.consegne = [{ id: "k", riga_id: "r1", quantita: 0.1, tipo: "ingresso", destinazione: "cantiere", unita_misura: "sacchi" }];
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  selezionaRiga();
  // Scritto all'italiana, come lo riscriverebbe la persona.
  expect(screen.getByRole("textbox", { name: "Quantità consegnata Cemento" })).toHaveValue("0,2");
});

it('recupera dopo ricarica una risposta persa con lo stesso identificativo e consente poi una nuova consegna intenzionale', async () => {
  m.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Connessione interrotta' } });
  const prima = apri(ddt({ destinazione: 'cantiere', order_id: 'c1' }));
  selezionaRiga();
  fireEvent.click(screen.getByRole('button', { name: 'Crea nuovi articoli per le selezionate' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Quantità consegnata Cemento' }), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conferma 1 consegna' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Conferma 1 consegna' }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(1));
  const primo = m.rpc.mock.calls[0][1];
  await screen.findByRole('button', { name: 'Verifica conferma precedente' });
  prima.unmount();
  m.rpc.mockResolvedValueOnce({ data: { gia_registrata: true, righe: 1 }, error: null });
  apri(ddt({ destinazione: 'cantiere', order_id: 'c1' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Verifica conferma precedente' }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2));
  expect(m.rpc.mock.calls[1][1]).toEqual(primo);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Verifica conferma precedente' })).not.toBeInTheDocument());
  m.rpc.mockResolvedValueOnce({ data: { gia_registrata: false }, error: null });
  // Qui gli articoli della commessa sono già letti: la spunta propone da sola «nuovo», il pulsante non serve.
  selezionaRiga();
  expect(screen.queryByRole('button', { name: 'Crea nuovi articoli per le selezionate' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Quantità consegnata Cemento' }), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conferma 1 consegna' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Conferma 1 consegna' }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(3));
  expect(m.rpc.mock.calls[2][1].p_id).not.toBe(primo.p_id);
  expect(m.rpc.mock.calls[2][1].p_righe).toEqual([expect.objectContaining({ quantita: 3, crea_articolo: true })]);
});

it.each(['PT409', '40001'])('una proposta obsoleta con %s libera il tentativo e ricarica i dati', async (code) => {
  m.rpc.mockResolvedValueOnce({ data: null, error: { code, message: 'La consegna è cambiata' } });
  apri(ddt({ destinazione: 'cantiere', order_id: 'c1' }));
  selezionaRiga();
  fireEvent.click(screen.getByRole('button', { name: 'Crea nuovi articoli per le selezionate' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conferma 1 consegna' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Conferma 1 consegna' }));
  await waitFor(() => expect(m.toastError).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Verifica conferma precedente' })).not.toBeInTheDocument();
  expect(localStorage.length).toBe(0);
});

// L1, 07/12/2026: un tasto propone articolo nuovo (o esistente) per ogni riga, e la conferma parte
// senza dover scegliere riga per riga.
it("«Seleziona tutte e proponi» basta per confermare: la riga senza articolo diventa un articolo nuovo", async () => {
  m.rpc.mockResolvedValue({ data: { righe: 1 }, error: null });
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  // Il tasto aspetta gli articoli della commessa: senza, non saprebbe cosa proporre.
  await waitFor(() => expect(screen.getByRole("button", { name: "Seleziona tutte e proponi" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Seleziona tutte e proponi" }));
  // 23/12/2026: si dice solo quello che c'è, senza «0 su articoli esistenti» né «0 servizi».
  expect(screen.getByText("Proposta: 1 articolo nuovo.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma 1 consegna" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Conferma 1 consegna" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("ddt_conferma_consegna", expect.objectContaining({
    p_righe: [expect.objectContaining({ quantita: 10, destinazione: "cantiere", tipo: "ingresso", crea_articolo: true })],
  })));
});

it("arrivando dal caricamento la proposta è già pronta, senza clic", async () => {
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }), true);
  expect(await screen.findByText("Proposta: 1 articolo nuovo.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Conferma 1 consegna/ })).toBeInTheDocument();
});

// 30/11/2026 — L'articolo mancante lo rifiutava solo il database, dopo il clic su Conferma e con
// lo stesso messaggio per qualunque riga: sembrava che la bolla non si potesse caricare.
it("dice sulla riga che manca l’articolo, prima del clic su Conferma", async () => {
  apri(ddt({ destinazione: "cantiere", order_id: "c1" }));
  selezionaRiga();
  await waitFor(() => expect(screen.getByText(/Scegli l’articolo della commessa/)).toBeInTheDocument());
  // L'avviso dice dove intervenire, non blocca: l'ultima parola resta al database.
  expect(screen.getByRole("checkbox", { name: /Ho controllato quantità/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Crea nuovi articoli per le selezionate" }));
  expect(screen.queryByText(/Scegli l’articolo della commessa/)).not.toBeInTheDocument();
  expect(m.rpc).not.toHaveBeenCalled();
});
