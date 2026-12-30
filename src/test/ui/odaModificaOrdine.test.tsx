import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
vi.mock("@/components/orders/ControlloDocumentoCard", () => ({ ControlloDocumentoCard: (): null => null }));
vi.mock("@/components/acquisti/StoricoAcquistiCard",()=>({StoricoAcquistiCard:():null=>null}));
const m = vi.hoisted(() => ({aggiungi:vi.fn().mockResolvedValue(undefined),conferma:vi.fn(), cambiaStato:vi.fn(), ricevuti:0,bolle:[] as unknown[],vociListino:[] as Array<Record<string, unknown>>, status:"confermato", canEdit:true, canWarehouse:true, orderId:"commessa-1" as string | null, orderUpdate:vi.fn(), update:vi.fn().mockResolvedValue(undefined), pdf:vi.fn(), download:vi.fn(), error:vi.fn()}));
vi.mock("@/lib/documentiOperativi/pdf", () => ({generaPdfOperativo:m.pdf}));
vi.mock("@/components/orders/generali/vendita/scarica", () => ({scaricaBlob:m.download}));
vi.mock("@/components/ui/confirm-dialog", () => ({useConfirm: () => m.conferma}));
vi.mock("sonner", () => ({toast:{error:m.error,success:vi.fn()}}));
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({user:{id:"utente"},effectiveCompany:{id:"vulcano",name:"Impresa Vulcano"}})}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({canEditOrders:m.canEdit,canEditWarehouse:m.canWarehouse})}));
vi.mock("@/components/warehouse/CollegaRicezioneDdt", () => ({CollegaRicezioneDdt: (p: {abilitato:boolean; odaId:string}) => p.abilitato ? <button>Collega DDT {p.odaId}</button> : null}));
vi.mock("@/hooks/useListinoFornitore", () => ({useVociListinoFornitore: () => ({voci:m.vociListino})}));
vi.mock("@tanstack/react-query", () => ({useQuery: (o?: {queryKey?: unknown[]}) => ({data:(o?.queryKey?.[0]==="ddt-ricezione" ? m.bolle : []) as unknown[]}),useQueryClient: () => ({invalidateQueries:vi.fn()})}));
vi.mock("@/hooks/usePurchaseOrders", () => ({
 usePurchaseOrders: () => ({updateStatus:{mutate:m.cambiaStato},update:{mutate:m.orderUpdate,mutateAsync:vi.fn()}}),
 usePurchaseOrderDetail: () => ({order:{id:"oda-vulcano",company_id:"vulcano",order_id:m.orderId,status:m.status,oda_number:"ODA-2026-0005",issue_date:"2026-11-06",suppliers:{name:"KLASSE SRL"},subtotal:5198.4,total:6342.05},isLoading:false,isItemsLoading:false,
 items:[{id:"riga",description:"TEGOLE SELECTUM NERO 12 BANCALI",quantity:2880,quantity_received:m.ricevuti,unit_price:1.81,unit_of_measure:"pz",discount_percent:0,vat_rate:22,line_total:5198.4}],
 addItem:{mutate:vi.fn(),mutateAsync:m.aggiungi},updateItem:{mutateAsync:m.update},deleteItem:{mutate:vi.fn()}})
}));
vi.mock("@/components/orders/ArticleCombobox", () => ({ArticleCombobox: () => <span>Selettore articolo</span>}));
vi.mock("@/components/orders/OdaNoteCard", () => ({OdaNoteCard: (): null => null}));
vi.mock("@/components/orders/VerifyPurchaseOrderDialog", () => ({VerifyPurchaseOrderDialog: (): null => null}));
vi.mock("@/components/orders/VerificationHistoryCard", () => ({VerificationHistoryCard: (): null => null}));
vi.mock("@/components/ddt/NewDDTDialog", () => ({NewDDTDialog: (): null => null}));
vi.mock("@/components/ddt/DDTStatusBadge", () => ({DDTStatusBadge: (): null => null, metaStatoDDT: () => ({label:"Arrivata"})}));
vi.mock("@/components/orders/OdaAccountingCard", () => ({OdaAccountingCard: (): null => null}));
vi.mock("@/components/orders/OdaImpattoCommessaCard", () => ({OdaImpattoCommessaCard: (): null => null}));
vi.mock("@/components/orders/CommessaCombobox", () => ({CommessaCombobox: (): null => null}));
vi.mock("@/components/orders/OdaDocumentoCard", () => ({OdaDocumentoCard: (): null => null}));
vi.mock("@/components/documentiOperativi/DocumentoInvioDialog", () => ({DocumentoInvioDialog: (): null => null}));
import PurchaseOrderDetail from "@/pages/azienda/PurchaseOrderDetail";
afterEach(cleanup);
beforeEach(() => {m.ricevuti=0;m.bolle=[];m.vociListino=[];m.status="confermato";m.canEdit=true;m.canWarehouse=true;m.orderId="commessa-1";m.orderUpdate.mockReset();m.cambiaStato.mockClear();m.update.mockClear();m.pdf.mockReset().mockResolvedValue(new Blob(["%PDF-test"],{type:"application/pdf"}));m.download.mockReset();m.error.mockReset();});
const apri = () => render(<MemoryRouter><PurchaseOrderDetail /></MemoryRouter>);
function azioneMenu(nome:string){
 fireEvent.keyDown(screen.getByRole('button',{name:'Altre azioni'}),{key:'ArrowDown'});
 fireEvent.click(screen.getByRole('menuitem',{name:nome}));
}

it.each(["inviato","confermato","parziale"])("l’ordine %s si può modificare dal dettaglio senza tornare in bozza", (status) => {
 m.status = status;
 apri();
 expect(screen.queryByLabelText("Quantità", {exact:true})).not.toBeInTheDocument();
 azioneMenu("Modifica ordine");
 expect(screen.getByLabelText("Quantità", {exact:true})).toHaveValue("2880");
 expect(screen.getByLabelText("Prezzo di acquisto")).toHaveValue("1,81");
 expect(screen.getByRole("button", {name:/Aggiungi/})).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button", {name:"Torna all’ordine"}));
 expect(screen.queryByLabelText("Quantità", {exact:true})).not.toBeInTheDocument();
});
it.each(["annullato"])("l’ordine %s resta chiuso", (status) => {
 m.status=status;apri();expect(screen.queryByRole("button",{name:"Modifica ordine"})).not.toBeInTheDocument();
});
it("un ordine ricevuto permette il collegamento DDT senza nuova ricezione", () => {
 m.status="ricevuto";m.ricevuti=2880;apri();
 expect(screen.getByRole("button",{name:"Collega DDT oda-vulcano"})).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Arrivata merce"})).not.toBeInTheDocument();
});
it.each([["parziale", 1200, true], ["ricevuto", 2880, false]])("ordine %s con una bolla già registrata: la prossima si registra dal menu solo se manca merce", (status, ricevuti, possibile) => {
 m.status=status as string;m.ricevuti=ricevuti as number;m.bolle=[{id:"ddt-1",numero_ddt:"15",data_ricezione:"2026-11-10",stato:"ricevuto",arrivo:"tutta"}];apri();
 fireEvent.keyDown(screen.getByRole("button",{name:"Altre azioni"}),{key:"ArrowDown"});
 if (possibile) expect(screen.getByRole("menuitem",{name:"Registra bolla"})).toBeInTheDocument();
 else expect(screen.queryByRole("menuitem",{name:"Registra bolla"})).not.toBeInTheDocument();
});
it("non offre il collegamento DDT a chi non può modificare il magazzino", () => {
 m.status="ricevuto";m.canWarehouse=false;apri();
 expect(screen.queryByRole("button",{name:"Collega DDT oda-vulcano"})).not.toBeInTheDocument();
});
it("chi non ha il permesso di modifica non può attivare l’editor", () => {
 m.canEdit=false;apri();expect(screen.queryByRole("button",{name:"Modifica ordine"})).not.toBeInTheDocument();
});

it("l’ordine della segnalazione salva la nuova quantità dalla schermata di dettaglio", async () => {
 apri();azioneMenu("Modifica ordine");
 const field=screen.getByLabelText("Quantità",{exact:true});
 fireEvent.change(field,{target:{value:"3000"}});fireEvent.blur(field);
 await waitFor(() => expect(m.update).toHaveBeenCalledWith({id:"riga",updates:{quantity:3000}}));
});

it.each(["bozza","confermato"])("scarica il PDF dell’ordine %s senza inviare email", async (status) => {
 m.status=status;apri();azioneMenu("Scarica PDF");
 await waitFor(() => expect(m.download).toHaveBeenCalledWith(expect.any(Blob),expect.stringContaining("ODA-2026-0005")));
 expect(m.pdf).toHaveBeenCalledWith(expect.objectContaining({tipo:"materiali",numero:"ODA-2026-0005",righe:[expect.objectContaining({quantita:2880,prezzo:1.81})]}),expect.objectContaining({id:"vulcano"}));
 expect(screen.queryByRole("button",{name:"Prepara email"})).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Altre azioni"})).toBeEnabled();
});
it("se la generazione fallisce mostra l’errore e permette di riprovare", async () => {
 m.pdf.mockRejectedValueOnce(new Error("Modello non disponibile"));apri();
 azioneMenu("Scarica PDF");
 await waitFor(() => expect(m.error).toHaveBeenCalledWith("Impossibile scaricare il PDF",{description:"Modello non disponibile"}));
 expect(m.download).not.toHaveBeenCalled();expect(screen.getByRole("button",{name:"Altre azioni"})).toBeEnabled();
});

it("l’acquisto per magazzino può essere scollegato dalla commessa dal riquadro info",()=>{
 apri();fireEvent.click(screen.getByRole("button",{name:"Togli dalla commessa: è per il magazzino"}));
 expect(m.orderUpdate).toHaveBeenCalledWith({id:"oda-vulcano",updates:{order_id:null,delivery_address:null,document_details:{destinazioneTipo:"magazzino"}}},expect.any(Object));
});
it("un ordine senza commessa è un acquisto generico valido",()=>{
 m.orderId=null;apri();expect(screen.getByText("Nessuna commessa necessaria. Potrai collegarla anche in seguito.")).toBeInTheDocument();expect(screen.getByRole("button",{name:"Altre azioni"})).toBeEnabled();
});

const voceListino = (prezzo: number, listinoScadutoIl: string | null) => ([{
  id: "voce", codice: null as string | null, descrizione: "TEGOLE SELECTUM NERO 12 BANCALI",
  unita: "pz" as string | null, prezzo, sconto_pct: 0, listinoScadutoIl,
}]);

it("il prezzo di un listino in vigore si propone senza riserve", () => {
  m.vociListino = voceListino(1.5, null);
  apri();
  azioneMenu("Modifica ordine");
  expect(screen.getByRole("button", {name: /Usa listino/})).toHaveTextContent("Usa listino: 1,50");
  expect(screen.getByRole("button", {name: /Usa listino/})).not.toHaveTextContent("non aggiornato");
  expect(screen.queryByText(/Listino scaduto il/)).not.toBeInTheDocument();
});

it("il prezzo di un listino scaduto si propone lo stesso, ma detto chiaramente", () => {
  // Meglio un prezzo vecchio, con scritto che e' vecchio, che nessun prezzo:
  // chi compra ha comunque un punto di partenza.
  m.vociListino = voceListino(1.5, "2026-11-30");
  apri();
  azioneMenu("Modifica ordine");
  expect(screen.getByRole("button", {name: /Usa listino/})).toHaveTextContent("Usa listino: 1,50 € (non aggiornato)");
  expect(screen.getByText("Listino scaduto il 30/11/2026: controlla il prezzo col fornitore.")).toBeInTheDocument();
});

it("mantiene le righe parziali e nasconde quelle ricevute nel filtro residui", () => {
  m.ricevuti = 2800;
  const view = apri();
  fireEvent.click(screen.getByRole("button", { name: "Solo righe da ricevere" }));
  const articoli = () => within(screen.getByRole("region", { name: "Articoli dell’ordine" }));
  expect(articoli().getByRole("cell", { name: "80" })).toBeVisible();
  m.ricevuti = 2880;
  view.rerender(<MemoryRouter><PurchaseOrderDetail /></MemoryRouter>);
  expect(screen.getByText("Tutti gli articoli sono stati ricevuti.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Solo righe da ricevere" }));
  const riga = articoli().getByRole("row", { name: /TEGOLE SELECTUM NERO 12 BANCALI/ });
  const colonnaRicevuto = articoli().getByRole("columnheader", { name: "Ricevuto" }) as HTMLTableCellElement;
  expect(within(riga).getAllByRole("cell")[colonnaRicevuto.cellIndex].textContent).toBe("2.880");
  expect(within(riga).queryByLabelText("Quantità ricevuta")).not.toBeInTheDocument();
});

it("registra la conferma dell’ordine inviato solo dopo la scelta esplicita", async () => {
  m.status = "inviato";
  m.conferma.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  apri();
  const registra = screen.getByRole("button", { name: "Registra conferma fornitore" });
  fireEvent.click(registra);
  await waitFor(() => expect(m.conferma).toHaveBeenCalledTimes(1));
  expect(m.cambiaStato).not.toHaveBeenCalled();
  fireEvent.click(registra);
  await waitFor(() => expect(m.cambiaStato).toHaveBeenCalledWith(
    { id: "oda-vulcano", status: "confermato" }, expect.anything(),
  ));
});

it("un ordine ricevuto permette di correggere il prezzo senza cambiare la ricezione",async()=>{
 m.status="ricevuto";m.ricevuti=2880;apri();
 azioneMenu("Modifica ordine");
 expect(screen.getByLabelText("Quantità",{exact:true})).toBeDisabled();
 expect(screen.queryByRole("button",{name:/^Aggiungi/})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Prezzo di acquisto"),{target:{value:"2"}});
 fireEvent.blur(screen.getByLabelText("Prezzo di acquisto"));
 await waitFor(()=>expect(m.update).toHaveBeenCalledWith({id:"riga",updates:{unit_price:2,price_pending:false}}));
 expect(m.cambiaStato).not.toHaveBeenCalled();
});

it("crea la fornitura a corpo senza moltiplicare il prezzo per i pezzi",async()=>{
  apri();
  azioneMenu("Modifica ordine");
  fireEvent.click(screen.getByText("+ Fornitura a corpo"));
  const modal = within(await screen.findByRole("dialog"));
  const description = "7 travi HEB 140\n2 tubolari\n4 piastre";
  fireEvent.change(modal.getByLabelText("Articoli e quantità"), {target:{value:description}});
  fireEvent.change(modal.getByLabelText("Totale imponibile (€)"), {target:{value:"390,00"}});
  fireEvent.click(modal.getByRole("button",{name:"Aggiungi"}));
  await waitFor(()=>expect(m.aggiungi).toHaveBeenCalledWith(expect.objectContaining({
    purchase_order_id:"oda-vulcano",quantity:1,unit_price:390,unit_of_measure:"corpo",description,price_pending:false,vat_rate:22
  })));
});

it("separa i pezzi senza moltiplicare il prezzo per i pezzi",async()=>{
  apri();
  azioneMenu("Modifica ordine");
  fireEvent.click(screen.getByText("+ Fornitura a corpo"));
  const modal = within(await screen.findByRole("dialog"));
  const description = "7 travi HEB 140\n2 tubolari\n4 piastre";
  fireEvent.change(modal.getByLabelText("Articoli e quantità"), {target:{value:description}});
  fireEvent.change(modal.getByLabelText("Totale imponibile (€)"), {target:{value:"390,00"}});
  fireEvent.click(modal.getByRole("checkbox"));
  fireEvent.click(modal.getByRole("button",{name:"Aggiungi"}));
  await waitFor(()=>expect(m.aggiungi).toHaveBeenCalledWith([
    expect.objectContaining({quantity:1,unit_price:390}),
    ...[7,2,4].map(quantity=>expect.objectContaining({quantity,unit_price:0,price_pending:false}))
  ]));
});

it("«Segna ordine come ricevuto» su un ordine arrivato in parte chiede conferma prima di registrare il resto", async () => {
 m.status="parziale";m.ricevuti=1200;m.conferma.mockReset().mockResolvedValue(false);apri();
 azioneMenu("Segna ordine come ricevuto");
 await waitFor(()=>expect(m.conferma).toHaveBeenCalledTimes(1));
 expect(m.cambiaStato).not.toHaveBeenCalled();
 m.conferma.mockResolvedValue(true);
 azioneMenu("Segna ordine come ricevuto");
 await waitFor(()=>expect(m.cambiaStato).toHaveBeenCalledTimes(1));
});
