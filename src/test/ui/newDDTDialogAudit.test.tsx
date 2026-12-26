import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { ContestoDocumentoPopup } from "@/lib/orders/documentoPopup";
const m = vi.hoisted(() => ({
  prepara: vi.fn(), create: vi.fn(), upload: vi.fn(), close: vi.fn(), created: vi.fn(), invoke: vi.fn(), carica: vi.fn(),
  lettura: undefined as "ai_subito" | "solo_foto" | undefined, cantieri: [] as unknown[], bolle: [] as unknown[], fornitori: [] as unknown[],
}));
vi.mock("@/lib/ddt/preparaPagineBolla", () => ({preparaPagineBolla: m.prepara}));
vi.mock("@/hooks/useImpostazioniAcquisti", () => ({ useLetturaBolleTelefono: () => ({ data: m.lettura }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false, canEditWarehouse: true, isAdmin: false }) }));
vi.mock("@/hooks/useWarehouses", () => ({
  useWarehouses: () => ({ warehouses: [{ id: "w" }], isLoading: false, isFetched: true, error: null as null }),
}));
vi.mock("@/hooks/usePurchaseOrders", () => ({ usePurchaseOrders: () => ({ orders: [{ id: "p", oda_number: "ODA-P", status: "bozza", order_id: null as string | null, suppliers: { name: "Fornitore demo" } }] }) }));
vi.mock("@/hooks/useDDTRicezione", () => ({ useDDTRicezioneMutations: () => ({ createDDT: { mutateAsync: m.create } }), useDDTAttachments: () => ({ uploadMainDDT: { mutateAsync: m.upload }, uploadAttachments: { mutateAsync: m.upload } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (t: string) => {
    const q: Record<string, unknown> = {};
    Object.assign(q, { select: () => q, eq: () => q, is: () => q, order: () => q, ilike: () => q, range: () => Promise.resolve({ data: t === "ddt_ricezione" ? m.bolle : [], error: null }), maybeSingle: () => Promise.resolve({ data: null, error: null }), limit: () => Promise.resolve({ data: t === "orders" ? m.cantieri : t === "ddt_ricezione" ? m.bolle : t === "suppliers" ? m.fornitori : [], error: null }) });
    return q;
  };
  return { supabase: { from: da, functions: { invoke: m.invoke } } };
});
vi.mock("@/lib/ddt/caricoAlSalvataggio", async (orig) => ({
  ...(await orig<typeof import("@/lib/ddt/caricoAlSalvataggio")>()),
  caricaAlSalvataggio: m.carica,
  avvisaEsitoCarico: vi.fn(),
}));
vi.mock("@/lib/ddt/dividiPdf", () => ({ paginePdfComeImmagini: vi.fn().mockResolvedValue([]) }));
vi.mock("@/components/warehouse/WarehouseSelect", () => ({ WarehouseSelect: (): null => null }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
vi.mock("@/components/orders/SupplierSelect", () => ({ SupplierSelect: (): null => null }));
vi.mock("@/components/ddt/DDTAttachmentUploader", () => ({
  DDTAttachmentUploader: ({ onFilesSelected, title }: { onFilesSelected: (f: { file: File; kind: string }[]) => void; title?: string }) =>
    title ? (
      <button type="button" onClick={() => onFilesSelected([
        { file: new File(["a"], "pagina1.jpg", { type: "image/jpeg" }), kind: "ddt" },
        { file: new File(["b"], "pagina2.jpg", { type: "image/jpeg" }), kind: "ddt" },
      ])}>Carica foto finta</button>
    ) : null,
}));
import { NewDDTDialog } from "@/components/ddt/NewDDTDialog";
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  m.create.mockReset().mockResolvedValue({ id: "d" });
  m.upload.mockReset().mockResolvedValue(undefined);
  m.close.mockReset(); m.created.mockReset();
  m.invoke.mockReset();
  m.prepara.mockReset().mockImplementation(async () => {
    const bytes = new TextEncoder().encode("%PDF lettura sintetica");
    const file = new File([bytes], "bolla-tutte-le-pagine.pdf", {type:"application/pdf"});
    Object.defineProperty(file, "arrayBuffer", {value: async (): Promise<ArrayBuffer> => bytes.buffer});
    return file;
  });
  m.lettura = undefined; m.cantieri = []; m.bolle = []; m.fornitori = [];
  m.carica.mockReset().mockResolvedValue({ stato: "caricato", righe: 1, escluse: [] });
  URL.createObjectURL = vi.fn(() => "blob:foto");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);
function open(prefill: string | null = "p") {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><NewDDTDialog open prefillPurchaseOrderId={prefill} restaQui onOpenChange={m.close} onCreated={m.created} /></MemoryRouter></QueryClientProvider>);
}
const compila = () => fireEvent.click(screen.getByRole("button", { name: "Compila ora" }));

describe("Nuovo DDT in un solo passaggio (12/11/2026)", () => {
  it("dal popup della generale registra col nuovo flusso e apre il DDT senza cambiare pagina", async () => {
    const vai = vi.fn(() => true);
    function Indirizzo() { return <output aria-label="Indirizzo attuale">{useLocation().pathname}</output>; }
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/azienda/ordini/generale"]}><ContestoDocumentoPopup value={{ vai, dentroIlPopup: true }}><NewDDTDialog open prefillPurchaseOrderId="p" onOpenChange={m.close} /></ContestoDocumentoPopup><Indirizzo /></MemoryRouter></QueryClientProvider>);
    compila();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-SIM" } });
    fireEvent.change(screen.getByLabelText("Quantità ricevuta"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(vai).toHaveBeenCalledWith("/azienda/ddt/d?conferma=1"));
    expect(screen.getByLabelText("Indirizzo attuale")).toHaveTextContent("/azienda/ordini/generale");
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it("senza documento non si salva «dopo»; un DDT atteso si può salvare senza quantità ricevuta", () => {
    open();
    expect(screen.getByRole("button", { name: "Salva e compila dopo" })).toBeDisabled();
    compila();
    const registra = screen.getByRole("button", { name: "Registra bolla" });
    expect(registra).toBeDisabled();
    expect(screen.getByText(/manca il numero/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-SIM" } });
    expect(registra).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Quantità ricevuta"), { target: { value: "5" } });
    expect(registra).toBeEnabled();
    expect(m.create).not.toHaveBeenCalled();
  });

  it("il pulsante finale invia una sola registrazione e chiude soltanto a salvataggio completato", async () => {
    let done!: (v: { id: string }) => void;
    m.create.mockImplementation(() => new Promise((r) => { done = r; }));
    open(); compila();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-SIM" } });
    fireEvent.change(screen.getByLabelText("Quantità ricevuta"), { target: { value: "5" } });
    const b = screen.getByRole("button", { name: "Registra bolla" });
    fireEvent.click(b); fireEvent.click(b);
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.close).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ purchase_order_id: "p", numero_ddt: "DDT-SIM", quantita_ricevuta: 5, destinazione: "magazzino" }));
    done({ id: "d" });
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.created).toHaveBeenCalledWith("d");
    expect(m.upload).not.toHaveBeenCalled();
    // Con l'ordine e «ricevuto completo» la merce la carica l'arrivo dell'ordine.
    expect(m.carica).not.toHaveBeenCalled();
  });

  it("l'errore di registrazione lascia i dati e permette di riprovare", async () => {
    m.create.mockRejectedValueOnce(new Error("Connessione assente"));
    open(); compila();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "DDT-SIM" } });
    fireEvent.change(screen.getByLabelText("Quantità ricevuta"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Registra bolla" })).toBeEnabled());
    expect(screen.getByLabelText("Quantità ricevuta")).toHaveValue("3");
    expect(m.close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.create).toHaveBeenCalledTimes(2);
  });

  it("Annulla chiude senza creare bolla né allegati", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(m.close).toHaveBeenCalledWith(false);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("«Salva e compila dopo»: la bolla nasce col solo documento, tutte le pagine allegate", async () => {
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva e compila dopo" }));
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.create.mock.calls[0][0]).toMatchObject({ numeroFacoltativo: true, soloDocumento: true, numero_ddt: "", righe: [], quantita_ricevuta: 0 });
    expect(m.upload).toHaveBeenNthCalledWith(1, { ddtId: "d", file: expect.objectContaining({ name: "pagina1.jpg" }) });
    expect(m.upload).toHaveBeenNthCalledWith(2, { ddtId: "d", files: [{ file: expect.objectContaining({ name: "pagina2.jpg" }), kind: "bolla" }] });
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it("se fallisce l'allegato mantiene il DDT creato e chiude evitando un nuovo inserimento", async () => {
    m.upload.mockRejectedValueOnce(new Error("storage non disponibile"));
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva e compila dopo" }));
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.created).toHaveBeenCalledWith("d");
  });

  it("«Compila ora» con l'AI riempie testata e righe, prezzo compreso, e al salvataggio carica il magazzino", async () => {
    m.invoke.mockResolvedValue({
      data: { success: true, ddt: { intestazione: { numero_ddt: "B-77", data_ddt: "2026-11-10" }, righe_merce: [{ descrizione: "Coppi", quantita: 40, unita_misura: "pz", prezzo_unitario_eur: 1.2 }] } },
      error: null,
    });
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    const lettura = screen.getByRole("switch", { name: "Leggi con l'AI" });
    expect(lettura).not.toBeChecked();
    fireEvent.click(lettura);
    compila();
    expect(await screen.findByDisplayValue("Coppi")).toBeInTheDocument();
    expect(m.prepara.mock.calls[0][0].map((f: File) => f.name)).toEqual(["pagina1.jpg","pagina2.jpg"]);
    expect(m.invoke).toHaveBeenCalledWith("ddt-ai-extract", {body: expect.objectContaining({mime_type:"application/pdf",file_name:"bolla-tutte-le-pagine.pdf"})});
    expect(screen.getByLabelText("Prezzo riga 1")).toHaveValue("1,2");
    expect(screen.getByRole("checkbox", { name: "Carica in magazzino" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Carica in magazzino" }));
    if (!(screen.getByLabelText("Numero bolla") as HTMLInputElement).value)
      fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "B-77" } });
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(m.carica).toHaveBeenCalledWith("d"));
    expect(m.create.mock.calls[0][0].righe[0]).toMatchObject({ descrizione: "Coppi", prezzo_unitario: 1.2 });
  });

  it("con «Legge l'AI subito» l'interruttore parte acceso, e la destinazione letta propone la commessa (23/11/2026)", async () => {
    m.lettura = "ai_subito";
    m.cantieri = [
      { id: "c1", order_code: "ROSSI-GARIBALDI", work_address: "Via Garibaldi 2, Montesilvano (PE)", indirizzo_lavori: null },
      { id: "c2", order_code: "BIANCHI", work_address: "Via Roma 10, Pescara (PE)", indirizzo_lavori: null },
    ];
    m.invoke.mockResolvedValue({
      data: { success: true, ddt: { intestazione: { numero_ddt: "4727/05", data_ddt: "2026-09-15" }, luogo_destinazione: { indirizzo: "VIA GARIBALDI MONTESILVANO" }, righe_merce: [{ descrizione: "Cls C28/35", quantita: 4, unita_misura: "mc" }] } },
      error: null,
    });
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    expect(screen.getByRole("switch", { name: "Leggi con l'AI" })).toBeChecked();
    compila();
    expect(await screen.findByText(/Commessa ROSSI-GARIBALDI proposta dall’indirizzo scritto sulla bolla \(via garibaldi, montesilvano\)/)).toBeInTheDocument();
  });

  it("la bolla di carta di una bolla già registrata dalla fattura: avviso, non una seconda bolla zitta (23/11/2026)", async () => {
    m.lettura = "ai_subito";
    m.fornitori = [{ id: "s1", name: "Calcestruzzi Demo", vat_number: "01234567890", fiscal_code: null }];
    m.bolle = [{ id: "b1", numero_ddt: "2026-DT05-0004727", data_ricezione: "2026-09-15", note: "Registrata dalla fattura n. F-1: l'originale della bolla è da allegare." }];
    m.invoke.mockResolvedValue({
      data: { success: true, ddt: { intestazione: { numero_ddt: "4727/05", data_ddt: "2026-09-15" }, mittente: { ragione_sociale: "Calcestruzzi Demo", partita_iva: "01234567890" }, righe_merce: [{ descrizione: "Cls", quantita: 4, unita_misura: "mc" }] } },
      error: null,
    });
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    // La rubrica dei fornitori arriva prima della lettura, come nell'app.
    await new Promise((r) => setTimeout(r, 50));
    compila();
    expect(await screen.findByText(/Questo fornitore ha già la bolla 2026-DT05-0004727 del 15\/09\/2026, registrata dalla fattura/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprila e allega lì l’originale" })).toBeInTheDocument();
  });

  it("consente lo stesso numero di bolla quando il fornitore riparte da un nuovo anno", async () => {
    m.lettura = "ai_subito";
    m.fornitori = [{ id: "s1", name: "Fornitore Demo", vat_number: "01234567890", fiscal_code: null }];
    m.bolle = [{ id: "b1", numero_ddt: "379/MAG", data_ricezione: "2025-12-30", note: null }];
    m.invoke.mockResolvedValue({ data: { success: true, ddt: { intestazione: { numero_ddt: "379/MAG", data_ddt: "2026-01-02" }, mittente: { ragione_sociale: "Fornitore Demo", partita_iva: "01234567890" }, righe_merce: [{ descrizione: "Materiale", quantita: 1, unita_misura: "pz" }] } }, error: null });
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    await new Promise((r) => setTimeout(r, 50));
    compila();
    await screen.findByDisplayValue("379/MAG");
    await waitFor(() => expect(screen.getByRole("button", { name: "Registra bolla" })).toBeEnabled());
    expect(screen.queryByText(/Questo fornitore ha già la bolla/)).not.toBeInTheDocument();
  });

  it("senza l'AI non parte nessuna lettura e togliendo la spunta non si carica", async () => {
    open(null);
    fireEvent.click(screen.getByRole("button", { name: "Carica foto finta" }));
    expect(screen.getByRole("switch", { name: "Leggi con l'AI" })).not.toBeChecked();
    compila();
    expect(m.invoke).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "B-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.change(screen.getByLabelText("Descrizione riga 1"), { target: { value: "Tubo" } });
    fireEvent.change(screen.getByLabelText("Quantità riga 1"), { target: { value: "2" } });
    expect(screen.getByRole("checkbox", { name: "Carica in magazzino" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.carica).not.toHaveBeenCalled();
  });

  // 23/12/2026 — «Arrivata merce» chiudeva con «Bolla caricata» anche quando in magazzino non era entrato niente.
  it.each([
    ["articolo nuovo per il magazzino", { stato: "niente", righe: 0, escluse: [{ riga_id: "r", descrizione: "Tubo", motivo: "articolo da riconoscere" }] }, true, "/azienda/ddt/d"],
    ["senza la spunta", null, true, "/azienda/ddt/d"],
    ["entrata tutta", { stato: "caricato", righe: 1, escluse: [] }, true, "/"],
    ["dalla vista Bolle si resta lì", { stato: "niente", righe: 0, escluse: [{ riga_id: "r", descrizione: "Tubo", motivo: "articolo da riconoscere" }] }, false, "/"],
  ])("da «Arrivata merce» si finisce sulla conferma se la merce non è entrata: %s", async (_caso, esito, merceArrivata, arrivo) => {
    if (esito) m.carica.mockResolvedValue(esito);
    function Indirizzo() { return <output aria-label="Indirizzo attuale">{useLocation().pathname}</output>; }
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Indirizzo /><NewDDTDialog open restaQui merceArrivata={merceArrivata} onOpenChange={m.close} onCreated={m.created} /></MemoryRouter></QueryClientProvider>);
    compila();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "B-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.change(screen.getByLabelText("Descrizione riga 1"), { target: { value: "Tubo" } });
    fireEvent.change(screen.getByLabelText("Quantità riga 1"), { target: { value: "2" } });
    if (esito) fireEvent.click(screen.getByRole("checkbox", { name: "Carica in magazzino" }));
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(m.close).toHaveBeenCalledWith(false));
    expect(m.created).toHaveBeenCalledWith("d");
    await waitFor(() => expect(screen.getByLabelText("Indirizzo attuale").textContent).toBe(arrivo));
  });

  it("apre il DDT incompleto senza caricare la merce se le righe non sono state salvate", async () => {
    m.create.mockResolvedValue({ id: "d", righeIncomplete: true });
    function Indirizzo() { return <output aria-label="Indirizzo attuale">{useLocation().pathname}</output>; }
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Indirizzo /><NewDDTDialog open restaQui onOpenChange={m.close} onCreated={m.created} /></MemoryRouter></QueryClientProvider>);
    compila();
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "B-INCOMPLETO" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.change(screen.getByLabelText("Descrizione riga 1"), { target: { value: "Tubo" } });
    fireEvent.change(screen.getByLabelText("Quantità riga 1"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Carica in magazzino" }));
    fireEvent.click(screen.getByRole("button", { name: "Registra bolla" }));
    await waitFor(() => expect(screen.getByLabelText("Indirizzo attuale")).toHaveTextContent("/azienda/ddt/d"));
    expect(m.carica).not.toHaveBeenCalled();
    expect(m.created).toHaveBeenCalledWith("d");
  });

  it("ritirata da noi: la targa si sceglie fra i mezzi, ma si scrive anche a mano", async () => {
    open(null);
    compila();
    fireEvent.click(screen.getByRole("button", { name: "Siamo andati a ritirarla" }));
    const targa = screen.getByRole("combobox", { name: "Targa mezzo" });
    fireEvent.change(targa, { target: { value: "xx999yy" } });
    expect(targa).toHaveValue("XX999YY");
    expect(screen.queryByLabelText("Corriere")).not.toBeInTheDocument();
  });
});

it("una bolla con pezzi, mq, metri e confezioni si salva per righe senza un totale misto", async () => {
  const merci = [
    {descrizione:"Tasselli",quantita:1000,unita_misura:"pz"},
    {descrizione:"Pannelli",quantita:12.5,unita_misura:"mq"},
    {descrizione:"Profilo",quantita:.75,unita_misura:"ml"},
    {descrizione:"Confezioni",quantita:2,unita_misura:"conf"},
  ];
  m.invoke.mockResolvedValue({data:{success:true,ddt:{intestazione:{numero_ddt:"MISTO-2P",data_ddt:"2026-11-10"},righe_merce:merci}},error:null});
  open(null);
  fireEvent.click(screen.getByRole("button",{name:"Carica foto finta"}));
  fireEvent.click(screen.getByRole("switch",{name:"Leggi con l'AI"}));compila();
  await screen.findByDisplayValue("Tasselli");
  expect(screen.queryByRole("textbox",{name:"Quantità ricevuta"})).not.toBeInTheDocument();
  const riepilogo=screen.getByLabelText("Quantità ricevuta per unità");
  expect(riepilogo).toHaveTextContent("1.000 pz");expect(riepilogo).toHaveTextContent("12,5 mq");
  expect(riepilogo).toHaveTextContent("0,75 ml");expect(riepilogo).toHaveTextContent("2 conf");
  expect(screen.queryByDisplayValue("1015.25")).not.toBeInTheDocument();
  const salva=screen.getByRole("button",{name:"Registra bolla"});expect(salva).toBeEnabled();fireEvent.click(salva);
  await waitFor(()=>expect(m.create).toHaveBeenCalledOnce());
  expect(m.create.mock.calls[0][0]).toMatchObject({quantita_ricevuta:0,righe:merci.map(r=>expect.objectContaining(r))});
  expect(m.carica).not.toHaveBeenCalled();
});
it.each([false,true])('lettura incompleta o con proposte disattiva ricezione completa e carico (%s)',async proposte=>{
 m.invoke.mockResolvedValue({data:{success:true,ddt:{intestazione:{numero_ddt:'DA-CONTROLLARE',data_ddt:'2026-11-10'},righe_merce:[{descrizione:'Coppi',quantita:4,unita_misura:'pz'}],revisione:{completa:proposte,proposte:proposte?[{campo:'righe_merce.0.quantita'}]:[]}}},error:null});
 open(null);fireEvent.click(screen.getByRole('button',{name:'Carica foto finta'}));fireEvent.click(screen.getByRole('switch',{name:"Leggi con l'AI"}));compila();
 await screen.findByDisplayValue('Coppi');
 expect(screen.getByRole('combobox',{name:'Stato bolla'})).toHaveTextContent('In arrivo');
 expect(screen.getByRole('checkbox',{name:'Carica in magazzino'})).not.toBeChecked();
 fireEvent.click(screen.getByRole('button',{name:'Registra bolla'}));
 await waitFor(()=>expect(m.create).toHaveBeenCalledOnce());
 expect(m.create.mock.calls[0][0].stato).toBe('atteso');expect(m.carica).not.toHaveBeenCalled();
});
it('l’AI incompleta arrivata dopo mantiene stato e carico scelti esplicitamente',async()=>{
 let resolve!:(r:unknown)=>void;
 m.invoke.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 open(null);fireEvent.click(screen.getByRole('button',{name:'Carica foto finta'}));fireEvent.click(screen.getByRole('switch',{name:"Leggi con l'AI"}));compila();
 await waitFor(()=>expect(m.invoke).toHaveBeenCalledOnce());
 fireEvent.click(screen.getByRole('combobox',{name:'Stato bolla'}));fireEvent.click(await screen.findByRole('option',{name:'Parziale'}));
 const carico=screen.getByRole('checkbox',{name:'Carica in magazzino'});fireEvent.click(carico);
 expect(carico).toBeChecked();
 resolve({data:{success:true,ddt:{intestazione:{numero_ddt:'MANUALE',data_ddt:'2026-11-10'},righe_merce:[{descrizione:'Coppi manuali',quantita:4,unita_misura:'pz'}],revisione:{completa:false,proposte:[]}}},error:null});
 await screen.findByDisplayValue('Coppi manuali');
 expect(screen.getByRole('combobox',{name:'Stato bolla'})).toHaveTextContent('Parziale');
 expect(screen.getByRole('checkbox',{name:'Carica in magazzino'})).toBeChecked();
});
