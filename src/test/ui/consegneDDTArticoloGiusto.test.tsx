import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { changeFormControl, nativeFormControl } from "@/test/helpers/changeFormControl";

/**
 * 23/12/2026 — La merce di un ordine confermata verso il magazzino partiva con l'articolo della COMMESSA
 * al posto di quello di magazzino, e il carico falliva. In più la conferma chiedeva sempre due caselle
 * (unità ed eccedenza) che il server guarda solo in casi precisi.
 */
type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  codici: [] as Riga[], righe: [] as Riga[], poi: [] as Riga[], commessa: [] as Riga[], stock: [] as Riga[], ordine: [] as Riga[],
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuthUser: () => ({ user: { id: "utente" } }) }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({ warehouses: [{ id: "w1" }, { id: "w2" }], isLoading: false, isFetched: true, error: null as null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canEditOrders: true, canManagePurchasing: true, canEditWarehouse: true }) }));
vi.mock("@/hooks/useConsegneDDT", () => ({ useConsegneDDT: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useQuoteRicezioniDDT", () => ({ useQuoteRicezioniDDT: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({ useDDTRighe: () => ({ data: m.righe, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useControlloOrdiniDDT", () => ({
  useControlloOrdiniDDT: () => ({ refetch: vi.fn(), data: { ordini: [{ id: "oda", oda_number: "ODA-1", status: "parziale", order_id: "c1" }], righe: m.ordine, manuali: [] as unknown[], bolle: [] as unknown[] }, isLoading: false, isError: false }),
  useResiduiDestinazioni: () => ({ data: {}, isError: false }),
}));
vi.mock("@/lib/ddt/documentiPersistenti", () => {
  const catena = (tabella: string) => {
    const dati = () => ({ data: tabella === "ddt_codici_fornitore" ? m.codici : tabella === "purchase_order_items" ? m.poi : tabella === "order_items" ? m.commessa : tabella === "warehouse_stock" ? m.stock : [], error: null as null });
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "order"]) q[k] = () => q;
    q.range = () => Promise.resolve(dati());
    q.then = (si: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(dati()).then(si, no);
    return q;
  };
  return { documentiDb: { rpc: m.rpc, from: catena } };
});
vi.mock("@/components/warehouse/WarehouseSelect", () => ({
  WarehouseSelect: ({ value, onChange }: { value?: string | null; onChange: (id: string) => void }) => (
    <select aria-label="Magazzino scelto" value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
      <option value="w1">Principale</option><option value="w2">Secondo</option>
    </select>
  ),
}));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: ({ value }: { value?: string }) => <p>commessa: {value ?? "da scegliere"}</p> }));
import { ConsegneDDTCard } from "@/components/ddt/ConsegneDDTCard";

const ddt = (destinazione: "cantiere" | "magazzino") => ({
  id: "d", company_id: "az", supplier_id: "f", destinazione, order_id: "c1", warehouse_id: destinazione === "magazzino" ? "w1" : null,
}) as never;
const apri = (destinazione: "cantiere" | "magazzino") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ConsegneDDTCard ddt={ddt(destinazione)} /></MemoryRouter>
  </QueryClientProvider>,
);
const proponi = async () => {
  await waitFor(() => expect(screen.getByRole("button", { name: "Seleziona tutte e proponi" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Seleziona tutte e proponi" }));
};
const spedita = async () => {
  fireEvent.click(screen.getByRole("checkbox", { name: /Ho controllato quantità/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma 1 consegna" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Conferma 1 consegna" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(1));
  return (m.rpc.mock.calls[0][1] as { p_righe: Riga[] }).p_righe[0];
};

beforeEach(() => {
  localStorage.clear();
  m.rpc.mockReset().mockResolvedValue({ data: { righe: 1 }, error: null });
  m.codici = [];
  m.righe = [{ id: "r1", descrizione: "Gres porcellanato", quantita: 22.5, unita_misura: "mq", prezzo_unitario: null, purchase_order_item_id: "poi", order_item_id: "art-commessa", stock_item_id: null, movimento_id: null, arrivo_registrato_il: null }];
  m.poi = [{ id: "poi", order_item_id: "art-commessa", stock_item_id: "scorta" }];
  m.commessa = [{ id: "art-commessa", name: "Gres porcellanato", order_id: "c1", unita_misura: "mq", product_code: null }];
  m.stock = [{ id: "scorta", name: "Gres porcellanato", warehouse_id: "w1", unita_misura: "mq", internal_code: null }];
  m.ordine = [{ id: "poi", purchase_order_id: "oda", oda_number: "ODA-1", description: "Gres porcellanato", unit_of_measure: "mq", quantity: 62.5, quantity_received: 40 }];
});
afterEach(cleanup);

describe("l'articolo che parte è quello del posto dove va la merce", () => {
  it("verso il magazzino parte l'articolo di magazzino dell'ordine, mai quello della commessa", async () => {
    apri("magazzino"); await proponi();
    expect(screen.getByText("Proposta: 1 riga su un articolo già presente.")).toBeInTheDocument();
    expect(await spedita()).toMatchObject({ destinazione: "magazzino", warehouse_id: "w1", stock_item_id: "scorta", order_item_id: null, crea_articolo: false, quantita: 22.5 });
  });
  it("se l'ordine non ha un articolo di magazzino, propone di crearlo", async () => {
    m.poi = [{ id: "poi", order_item_id: "art-commessa", stock_item_id: null }]; m.stock = [];
    apri("magazzino"); await proponi();
    expect(screen.getByText("Proposta: 1 articolo nuovo.")).toBeInTheDocument();
    expect(await spedita()).toMatchObject({ stock_item_id: null, order_item_id: null, crea_articolo: true });
  });
  it("l'articolo dell'ordine sta in un altro magazzino: niente «nuovo», che il server rifiuta; col magazzino giusto parte", async () => {
    m.stock = [{ ...m.stock[0], warehouse_id: "w2" }];
    apri("magazzino"); await proponi();
    expect(screen.getByText("1 da scegliere a mano: il motivo è sulla riga.")).toBeInTheDocument();
    expect(screen.getByText(/L’articolo di questa riga d’ordine è in un altro magazzino/)).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "+ Crea nuovo articolo dalla bolla" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Crea nuovi articoli per le selezionate" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Magazzino scelto"), { target: { value: "w2" } });
    expect(screen.queryByText(/è in un altro magazzino/)).not.toBeInTheDocument();
    expect(screen.queryByText(/da scegliere a mano/)).not.toBeInTheDocument();
    expect(await spedita()).toMatchObject({ warehouse_id: "w2", stock_item_id: "scorta", crea_articolo: false });
  });
  it("cambiato il magazzino propone l'articolo che c'è lì, non un doppione", async () => {
    // Bolla libera, senza ordine: nel primo magazzino il gres non c'è, nel secondo sì.
    m.righe = [{ ...m.righe[0], purchase_order_item_id: null, order_item_id: null }];
    m.poi = []; m.ordine = [];
    m.stock = [{ ...m.stock[0], warehouse_id: "w2" }];
    apri("magazzino"); await proponi();
    expect(screen.getByText("Proposta: 1 articolo nuovo.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Magazzino scelto"), { target: { value: "w2" } });
    expect(await spedita()).toMatchObject({ warehouse_id: "w2", stock_item_id: "scorta", crea_articolo: false });
  });
  it("bolla libera: trovato l'articolo previsto, «Crea nuovi articoli» non serve", async () => {
    m.righe = [{ ...m.righe[0], purchase_order_item_id: null, order_item_id: null }];
    m.poi = []; m.ordine = [];
    apri("cantiere"); await proponi();
    expect(screen.getByText("Proposta: 1 riga su un articolo già presente.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Crea nuovi articoli per le selezionate" })).not.toBeInTheDocument();
    expect(await spedita()).toMatchObject({ destinazione: "cantiere", order_item_id: "art-commessa", crea_articolo: false });
  });
  it("la merce di un ordine non diventa «servizio» per una parola nel nome", async () => {
    m.righe = [{ ...m.righe[0], descrizione: "Detergente pulizia gres" }];
    apri("magazzino"); await proponi();
    // C'è un articolo certo: si propone quello, e la merce entra.
    expect(await spedita()).toMatchObject({ tipo: "ingresso", stock_item_id: "scorta" });
  });
  it("se l'articolo non c'è ancora e il nome sembra un servizio, decide la persona", async () => {
    m.righe = [{ ...m.righe[0], descrizione: "Trasporto in cantiere" }];
    m.poi = [{ id: "poi", order_item_id: "art-commessa", stock_item_id: null }]; m.stock = [];
    apri("magazzino"); await proponi();
    expect(screen.getByText("1 da scegliere a mano: il motivo è sulla riga.")).toBeInTheDocument();
    expect(screen.getByText(/Se non è merce scegli «Servizio \/ noleggio»/)).toBeInTheDocument();
    // Se si conferma così com'è, il server chiede l'articolo: non entra come servizio e non nasce un doppione.
    expect(await spedita()).toMatchObject({ tipo: "ingresso", stock_item_id: null, crea_articolo: false });
  });
  it("due righe della bolla sulla stessa riga d'ordine: l'eccedenza si conta insieme", async () => {
    // 22,5 ancora da ricevere: 12 e 12 passano una alla volta, insieme no.
    m.righe = [{ ...m.righe[0], id: "r1", quantita: 12 }, { ...m.righe[0], id: "r2", quantita: 12 }];
    apri("magazzino"); await proponi();
    expect(screen.getAllByRole("checkbox", { name: /quantità in più rispetto all’OdA/ })).toHaveLength(1);
  });
  it("in cantiere resta quello dell'ordine, anche dopo aver cambiato destinazione ed essere tornati", async () => {
    apri("cantiere"); await proponi();
    const articolo = () => screen.getByLabelText("Articolo della commessa");
    expect(nativeFormControl(articolo())).toHaveValue("art-commessa");
    changeFormControl(screen.getByLabelText("Destinazione"), { target: { value: "magazzino" } });
    expect(screen.queryByLabelText("Articolo della commessa")).not.toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Destinazione"), { target: { value: "cantiere" } });
    // Il server userebbe comunque quello dell'ordine: si vede e non si cambia.
    expect(nativeFormControl(articolo())).toHaveValue("art-commessa");
    expect(nativeFormControl(articolo())).toBeDisabled();
    expect(await spedita()).toMatchObject({ destinazione: "cantiere", order_id: "c1", order_item_id: "art-commessa", stock_item_id: null, crea_articolo: false });
  });
});

describe("le caselle in più compaiono solo quando servono", () => {
  const unita = /non ha un’unità registrata/, eccedenza = /quantità in più rispetto all’OdA/;
  it("quantità nell'ordine e unità note: niente da spuntare oltre al controllo finale", async () => {
    apri("cantiere"); await proponi();
    expect(screen.queryByRole("checkbox", { name: unita })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: eccedenza })).not.toBeInTheDocument();
    expect(await spedita()).toMatchObject({ conferma_unita: false, accetta_eccedenza: false });
  });
  it("oltre l'ordine si accetta di proposito, e la spunta non resta se la quantità rientra", async () => {
    m.righe = [{ ...m.righe[0], quantita: 30 }];
    apri("cantiere"); await proponi();
    fireEvent.click(screen.getByRole("checkbox", { name: eccedenza }));
    fireEvent.change(screen.getByRole("textbox", { name: "Quantità consegnata Gres porcellanato" }), { target: { value: "22,5" } });
    expect(screen.queryByRole("checkbox", { name: eccedenza })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Quantità consegnata Gres porcellanato" }), { target: { value: "30" } });
    expect(screen.getByRole("checkbox", { name: eccedenza })).toBeInTheDocument();
    expect(await spedita()).toMatchObject({ quantita: 30, accetta_eccedenza: true });
  });
  it("ordine senza unità: si chiede di confermare quella della bolla", async () => {
    m.ordine = [{ ...m.ordine[0], unit_of_measure: null }];
    apri("cantiere"); await proponi();
    fireEvent.click(screen.getByRole("checkbox", { name: unita }));
    expect(await spedita()).toMatchObject({ conferma_unita: true });
  });
});

it("il codice fornitore della ricezione seleziona la scorta già esistente anche con nome diverso", async () => {
  m.righe = [{ ...m.righe[0], purchase_order_item_id: null, order_item_id: null, codice_articolo: "ABC-12", descrizione: "Piastrelle bianche" }];
  m.poi = []; m.ordine = [];
  m.codici = [{ id: "r1", codice_articolo: "ABC-12", stock_id: "scorta" }];
  apri("magazzino"); await proponi();
  expect(await spedita()).toMatchObject({ stock_item_id: "scorta", crea_articolo: false });
});

it("fattura senza deposito: attende la scelta e poi riconosce il codice del fornitore", async () => {
  m.righe = [{ ...m.righe[0], purchase_order_item_id: null, order_item_id: null, codice_articolo: "ABC-12", descrizione: "Piastrelle bianche" }];
  m.poi = []; m.ordine = [];
  m.codici = [{ id: "r1", codice_articolo: "ABC-12", stock_id: "scorta" }];
  m.stock = [{ ...m.stock[0], warehouse_id: "w2" }];
  const bolla = Object.assign({}, ddt("magazzino") as object, { warehouse_id: null }) as never;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <ConsegneDDTCard ddt={bolla} proponiSubito />
  </MemoryRouter></QueryClientProvider>);
  const deposito = await screen.findByLabelText("Magazzino scelto");
  expect(screen.queryByText("Proposta: 1 articolo nuovo.")).not.toBeInTheDocument();
  expect(screen.queryByText("Crea nuovi articoli per le selezionate")).not.toBeInTheDocument();
  fireEvent.change(deposito, { target: { value: "w2" } });
  await screen.findByText(/Gres porcellanato · mq/);
  expect(await spedita()).toMatchObject({ stock_item_id: "scorta", warehouse_id: "w2", crea_articolo: false });
});

it("dichiara sempre se è un'altra consegna: di suo no, e sì solo con la spunta che appare quando la merce c'è già", async () => {
  m.rpc.mockResolvedValueOnce({ data: null, error: { code: "PT409", message: "Merce già caricata: «Gres porcellanato» è entrata il 30/12/2026 con un carico senza bolla." } });
  apri("magazzino");
  await proponi();
  expect(screen.queryByRole("checkbox", { name: /altra consegna/ })).toBeNull();
  expect(await spedita()).toMatchObject({ arrivo_distinto: false });
  fireEvent.click(await screen.findByRole("checkbox", { name: /altra consegna/ }));
  const controllato = screen.getByRole("checkbox", { name: /Ho controllato quantità/ });
  if (controllato.getAttribute("aria-checked") !== "true") fireEvent.click(controllato);
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma 1 consegna" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Conferma 1 consegna" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2));
  expect((m.rpc.mock.calls[1][1] as { p_righe: Riga[] }).p_righe[0]).toMatchObject({ arrivo_distinto: true });
});
