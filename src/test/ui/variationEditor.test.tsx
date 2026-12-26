import "@testing-library/jest-dom/vitest";
import {useState} from "react";
import {act,cleanup,render,screen,fireEvent,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {OdVSection} from "@/components/orders/OdVSection";
import {VariationEditor} from "@/components/orders/VariationEditor";
import {emptyVariationDraft} from "@/lib/orders/variationDraft";
import { setupRadixMenus, scegliNelMenu } from "@/test/helpers/radixMenus";
setupRadixMenus();
const mock=vi.hoisted(()=>({request:vi.fn(),open:vi.fn(),canEdit:true,importi:true as boolean|undefined,insert:vi.fn(),invoke:vi.fn(),refetch:vi.fn(),rows:[] as unknown[],session:vi.fn(),query:vi.fn()}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditOrders:mock.canEdit,canViewOrderAmounts:mock.importi})}));
vi.mock("@/hooks/useCondizioniDocumento",()=>({useCondizioniDocumento:()=>({disponibile:false,modello:null as null,clausole:[] as unknown[],testo:"",caricamento:false})}));
vi.mock("@/hooks/useCompanyAnagraficaForTemplate",()=>({useCompanyAnagraficaForTemplate:():null=>null}));
vi.mock("@/hooks/useVariationTemplates",()=>({useVariationTemplates:()=>({data:[] as unknown[],isError:false,refetch:vi.fn()})}));
vi.mock("@/hooks/useOrderVariations",()=>({useOrderVariations:()=>({data:mock.rows,isLoading:false,isError:false,refetch:mock.refetch})}));
vi.mock("@/components/shared/EntityCustomFieldsSection",()=>({EntityCustomFieldsSection:(): null =>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:async()=>({data:false,error:null as null}),auth:{getSession:()=>mock.session()},functions:{invoke:mock.invoke},from:(table:string)=> table === "ordini_variazione" ? {insert:(payload:unknown)=>{mock.insert(payload);return {select:()=>({single:()=>mock.query(payload)})};}} : table === "order_work_phase_voci" ? {select:()=>({eq:()=>({eq:()=>({eq:()=>({order:()=>({range:async()=>({data:[] as unknown[],error:null as null})})})})})})} : {select:()=>({eq:()=>({eq:()=>({order:async()=>({data:[{id:"phase",name:"Opere murarie"}],error:null as null})})})})}}}));
vi.mock("@/hooks/useVariationWorkflow",()=>({useVariationWorkflow:()=>({request:mock.request,open:mock.open})}));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel",()=>({PdfBlobLivePreviewPanel:()=> <div>PDF conservato</div>}));
beforeEach(()=>{vi.clearAllMocks();mock.canEdit=true;mock.importi=true;mock.rows=[];mock.session.mockResolvedValue({data:{session:{user:{id:"user"}}}});mock.query.mockImplementation(async payload=>({data:{id:"created",...payload},error:null as null}));});
afterEach(cleanup);
const draw=()=>render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><OdVSection orderId="order" companyId="company" context={{currentNet:1000,vatRate:10,customerName:"Mario",companyName:"Impresa DEMO",orderCode:"ORD-DEMO"}}/></QueryClientProvider>);
const fill=()=>{fireEvent.change(screen.getByLabelText("Titolo *"),{target:{value:"TEST extra"}});fireEvent.change(screen.getByLabelText("Descrizione dei lavori *"),{target:{value:"TEST modifica"}});fireEvent.change(screen.getByLabelText(/IVA esclusa/),{target:{value:"120,50"}});};
describe("Composizione della variante",()=>{
  it("salva una bozza sul server senza creare link né inviare email",async()=>{
    mock.request.mockImplementation(async(id,action,payload)=>({success:true,variation:{id,status:"bozza",numero_odv:1},workspace:{revision:1,content:payload.content},document:null}));
    draw();fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fill();
    fireEvent.change(screen.getByLabelText(/Note interne/),{target:{value:"INTERNO"}});
    fireEvent.click(screen.getByRole("button",{name:"Salva bozza e chiudi"}));
    await waitFor(()=>expect(mock.request).toHaveBeenCalledOnce());
    expect(mock.request.mock.calls[0][1]).toBe("save");
    expect(mock.request.mock.calls[0][2].content).toMatchObject({title:"TEST extra",internalNotes:"INTERNO",amount:"120,50"});
    expect(mock.insert).not.toHaveBeenCalled();expect(mock.invoke).not.toHaveBeenCalled();
  });
  it("a chi non vede gli importi della commessa il contratto resta «—», mai zero o la sola variante",()=>{
    mock.rows=[{id:"ok",status:"approvato",titolo:"Massetto",descrizione:"Extra",impatto_economico:3200,numero_odv:1}];
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><OdVSection orderId="order" companyId="company" context={{currentNet:undefined}}/></QueryClientProvider>);
    for(const titolo of ["Contratto iniziale","Contratto aggiornato"]){
      const cella=screen.getByText(titolo).closest(".dato");
      expect(cella).toHaveTextContent("—");expect(cella).not.toHaveTextContent("€");
    }
  });
  const dueVarianti=(impatto_economico:number|null)=>[{id:"ok",status:"approvato",titolo:"Massetto",descrizione:"Solo posa",impatto_economico,impatto_giorni:2,numero_odv:1,firma_token:null as null},
    {id:"att",status:"in_attesa",titolo:"Bagno",descrizione:"Solo posa",impatto_economico,impatto_giorni:0,numero_odv:2,firma_token:null as null}];
  // Il PDF riporta il prezzo, e senza l'importo non si sa se è una riduzione, che lavori non ne crea: li fa chi lo vede.
  const SOLO_CON_IMPORTO=["Crea la fase",/PDF del lavoro extra/];
  it("con gli importi il registro li somma, prepara il PDF e crea la fase",async()=>{
    mock.rows=dueVarianti(400);draw();
    expect(screen.getByText("Lavori extra approvati (1)").closest(".dato")).toHaveTextContent("+400,00");
    for(const nome of SOLO_CON_IMPORTO)expect(await screen.findByRole("button",{name:nome})).toBeInTheDocument();
  });
  // Il permesso si legge dal browser, l'importo dal database: basta che uno dei due dica di no.
  it.each([["il permesso manca",false],["il database non li manda",undefined]])("gli importi delle varianti che non arrivano sono «—», mai 0,00 €: %s",async(_caso,importi)=>{
    mock.importi=importi;
    mock.rows=dueVarianti(null);
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><OdVSection orderId="order" companyId="company" context={{currentNet:undefined}}/></QueryClientProvider>);
    for(const titolo of ["Contratto iniziale","Lavori extra approvati (1)","In attesa di firma (1)","Contratto aggiornato"])expect(screen.getByText(titolo).closest(".dato")).toHaveTextContent("—");
    expect(document.body).not.toHaveTextContent(/€|0,00/);
    for(const titolo of ["Massetto","Bagno"])expect(screen.getAllByText(titolo).length).toBeGreaterThan(0);
    expect(document.body).toHaveTextContent("+2");
    // Aspetta le fasi: prima di averle il pulsante «Crea la fase» non c'è per nessuno.
    await act(async()=>{await new Promise(fatto=>setTimeout(fatto,50));});
    expect(document.body).not.toHaveTextContent("Avanzamento delle fasi non disponibile");
    for(const nome of SOLO_CON_IMPORTO)expect(screen.queryByRole("button",{name:nome})).not.toBeInTheDocument();
  });
  it("permessi di sola lettura non espongono la creazione",()=>{mock.canEdit=false;draw();expect(screen.queryByRole("button",{name:"Nuovo lavoro extra"})).not.toBeInTheDocument();});
  it("un conflitto mantiene i dati digitati e non prepara il PDF",async()=>{
    mock.request.mockRejectedValue(new Error("Bozza modificata da un altro utente. Riaprila"));
    draw();fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fill();
    fireEvent.click(screen.getByRole("button",{name:"Avanti: guarda il PDF"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("altro utente");
    expect(screen.getByLabelText("Titolo *")).toHaveValue("TEST extra");
    expect(mock.open).not.toHaveBeenCalled();expect(mock.insert).not.toHaveBeenCalled();
  });
  it("il doppio clic non produce due salvataggi concorrenti",async()=>{
    mock.request.mockReturnValue(new Promise(()=>{}));draw();fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fill();
    fireEvent.click(screen.getByRole("button",{name:"Salva bozza e chiudi"}));fireEvent.click(screen.getByRole("button",{name:"Salva bozza e chiudi"}));
    expect(mock.request).toHaveBeenCalledOnce();expect(screen.getByRole("button",{name:"Salva bozza e chiudi"})).toBeDisabled();
  });
  it("rifiuta una proposta incompleta prima di inviare al server",async()=>{
    draw();fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fireEvent.click(screen.getByRole("button",{name:"Avanti: guarda il PDF"}));
    expect(await screen.findByRole("alert")).toBeInTheDocument();expect(mock.request).not.toHaveBeenCalled();
  });
  it("le bozze già salvate si riaprono senza alterare lo stato",async()=>{
    mock.rows=[{id:"draft",status:"bozza",titolo:"Bozza salvata",descrizione:"Extra",impatto_economico:50,numero_odv:1}];
    mock.request.mockResolvedValue({success:true,variation:{id:"draft",status:"bozza",numero_odv:1},workspace:{revision:2,content:{...emptyVariationDraft(),title:"Bozza salvata",description:"Extra",amount:"50"}},document:null});
    draw();fireEvent.click(screen.getByRole("button",{name:"Riprendi bozza"}));
    await waitFor(()=>expect(screen.getByLabelText("Titolo *")).toHaveValue("Bozza salvata"));
    expect(mock.request).toHaveBeenCalledExactlyOnceWith("draft","load");expect(mock.insert).not.toHaveBeenCalled();
  });
  it("una proposta già registrata si scarica anche senza token, senza alcuna scrittura o invio",async()=>{
    mock.rows=[{id:"odv",order_id:"order",company_id:"company",status:"in_attesa",titolo:"Extra registrato",descrizione:"Opere extra",motivazione:null,impatto_economico:75,impatto_giorni:2,numero_odv:4,firma_token:null,created_at:"2026-10-09T08:30:00Z",note_interne:"SEGRETO",firma_cliente:null}];
    draw();fireEvent.click(screen.getByRole("button",{name:"PDF del lavoro extra"}));
    expect(screen.queryByRole("button",{name:"Invia per email"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Prepara il PDF"}));
    const link=await screen.findByRole("link",{name:"Scarica il PDF"});
    const pdf=atob(link.getAttribute("href")!.split(",")[1]);expect(pdf).toContain("N. 4");expect(pdf).toContain("2 giorni");expect(pdf).not.toContain("SEGRETO");
    expect(link.getAttribute("download")).toContain("lavoro-extra-ORD-DEMO-4");expect(mock.insert).not.toHaveBeenCalled();expect(mock.invoke).not.toHaveBeenCalled();expect(mock.session).not.toHaveBeenCalled();
  });
  it("rifiuto e data corrotta non vengono presentati come firme",()=>{
    mock.rows=[{id:"odv",status:"rifiutato",titolo:"Extra",descrizione:"Opere",impatto_economico:50,numero_odv:1,firmato_il:"2026-10-13T23:30:00Z"},
      {id:"bad",status:"approvato",titolo:"Altro",descrizione:"Opere",impatto_economico:10,numero_odv:2,firmato_il:"broken"}];
    draw();expect(screen.getByText("Rifiutato 14/10/2026")).toBeInTheDocument();expect(screen.queryByText(/^Firmato/)).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"PDF del lavoro extra"})).not.toBeInTheDocument();
  });
});
describe("Dettaglio voci e riservatezza",()=>{
  function Editor(){const [draft,setDraft]=useState(emptyVariationDraft);return <VariationEditor draft={draft} setDraft={setDraft} phases={[]} context={{}} busy={false} review={false} onBack={()=>{}}/>;}
  it("prezzo a corpo resta semplice e voci sono disponibili solo su richiesta",async()=>{
    render(<Editor/>);expect(screen.queryByLabelText("Quantità")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("radio",{name:"Voce per voce, come un computo"}));expect(screen.getByLabelText("Quantità")).toHaveValue("1");fireEvent.click(screen.getByRole("button",{name:"Rimuovi voce 1"}));expect(screen.queryByLabelText("Quantità")).not.toBeInTheDocument();
  });
  it("il PDF disponibile segue il contenuto attuale, escludendo costo e note interne",async()=>{
    function Preview(){const [draft,setDraft]=useState({...emptyVariationDraft(),title:"Extra TEST",description:"Contenuto cliente",amount:"25",internalNotes:"SEGRETO_NON_ESPORTARE",estimatedCost:"123,45"});const [review,setReview]=useState(true);return <><VariationEditor draft={draft} setDraft={setDraft} phases={[]} context={{vatRate:10}} busy={false} review={review} onBack={()=>setReview(false)}/>{!review&&<button onClick={()=>setReview(true)}>Rivedi</button>}</>;}
    render(<Preview/>);fireEvent.click(screen.getByRole("button",{name:"Prepara anteprima PDF"}));
    const href=(await screen.findByRole("link",{name:"Scarica PDF pronto"})).getAttribute("href")!;
    const pdf=atob(href.split(",")[1]);expect(pdf).toContain("Contenuto cliente");expect(pdf).not.toContain("SEGRETO_NON_ESPORTARE");expect(pdf).not.toContain("123,45");
    fireEvent.click(screen.getByRole("button",{name:"Modifica bozza"}));fireEvent.change(screen.getByLabelText("Descrizione dei lavori *"),{target:{value:"Nuovo contenuto cliente"}});fireEvent.click(screen.getByRole("button",{name:"Rivedi"}));
    expect(screen.queryByRole("link",{name:"Scarica PDF pronto"})).not.toBeInTheDocument();
  });
  it("lavoro extra: si sceglie dove va nelle Lavorazioni e chi lo farà; la riduzione non lo chiede", async () => {
    function Prova({ kind }: { kind: "aggiunta" | "riduzione" }) {
      const [draft, setDraft] = useState<ReturnType<typeof emptyVariationDraft>>({ ...emptyVariationDraft(), kind, title: "Pavimento cucina" });
      return <><VariationEditor draft={draft} setDraft={setDraft} phases={[{ id: "f1", name: "Pavimenti" }]} context={{}} busy={false} review={false} onBack={() => {}}
        chiPuo={{ persone: [{ id: "p1", nome: "Mario Rossi" }], ditte: [{ id: "d1", nome: "Squadra A", squadra: true }, { id: "d2", nome: "Ditta B" }] }} />
        <output data-testid="stato">{JSON.stringify({ destinazione: draft.destinazione ?? null, chi: draft.chi ?? [] })}</output></>;
    }
    const { unmount } = render(<Prova kind="aggiunta" />);
    expect(screen.getByRole("button", { name: "In una fase nuova" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Si chiamerà «Lavoro extra · Pavimento cucina»/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dentro una fase che c'è già" }));
    expect(screen.getByRole("combobox", { name: "In quale fase" })).toHaveTextContent("Pavimenti");
    await scegliNelMenu("Chi lo farà", "Mario Rossi");
    await scegliNelMenu("Chi lo farà", "Squadra A");
    expect(JSON.parse(screen.getByTestId("stato").textContent!)).toEqual({ destinazione: "fase", chi: [{ tipo: "persona", id: "p1", nome: "Mario Rossi" }, { tipo: "ditta", id: "d1", nome: "Squadra A" }] });
    fireEvent.click(screen.getByRole("button", { name: "Togli Mario Rossi" }));
    expect(JSON.parse(screen.getByTestId("stato").textContent!).chi).toHaveLength(1);
    unmount();
    render(<Prova kind="riduzione" />);
    expect(screen.queryByRole("group", { name: "Nelle Lavorazioni" })).not.toBeInTheDocument();
  });
});

describe("Lavoro extra in tre passi (06/11/2026)",()=>{
  const docFinto={id:"doc",source_revision:1,document_hash:"h".repeat(64),attachments:[] as unknown[]};
  const rispondi=(stato="bozza")=>mock.request.mockImplementation(async(id,action,payload)=>({
    success:true,
    variation:{id,status:action==="publish"?"in_attesa":stato,numero_odv:7,link_expires_at:null},
    workspace:{revision:1,content:action==="save"?payload.content:{...emptyVariationDraft(),title:"TEST extra",description:"TEST modifica",amount:"120,50"}},
    document:action==="save"?null:docFinto,
  }));
  const vaiAManda=async()=>{
    fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fill();
    fireEvent.click(screen.getByRole("button",{name:"Avanti: guarda il PDF"}));
    await screen.findByRole("button",{name:"Avanti: mandalo"});
    fireEvent.click(screen.getByRole("button",{name:"Avanti: mandalo"}));
  };

  it("«Avanti» salva, prepara il PDF e porta al passo Rivedi: niente link, niente email",async()=>{
    rispondi();mock.open.mockResolvedValue({blob:new Blob(["x"]),name:"p.pdf",url:"blob:x"});
    draw();fireEvent.click(screen.getByRole("button",{name:"Nuovo lavoro extra"}));fill();
    fireEvent.click(screen.getByRole("button",{name:"Avanti: guarda il PDF"}));
    await waitFor(()=>expect(mock.open).toHaveBeenCalled());
    expect(mock.request.mock.calls.map(c=>c[1])).toEqual(["save","document"]);
    expect(mock.invoke).not.toHaveBeenCalled();
    expect(await screen.findByText("Contratto se accetta")).toBeInTheDocument();
  });

  it("«Mandalo al cliente» è un clic solo: pubblica e manda la firma elettronica col codice",async()=>{
    rispondi();mock.open.mockResolvedValue({blob:new Blob(["x"]),name:"p.pdf",url:"blob:x"});
    mock.invoke.mockResolvedValue({data:{token:"tok",otp_inviato:true,request_id:"req"},error:null});
    draw();await vaiAManda();
    const email=await screen.findByLabelText("Email del cliente");
    fireEvent.change(email,{target:{value:"cliente@esempio.it"}});
    fireEvent.change(screen.getByLabelText("Chi firma"),{target:{value:"Mario Rossi"}});
    fireEvent.click(screen.getByRole("button",{name:/Mandalo al cliente da firmare/}));
    await waitFor(()=>expect(mock.invoke).toHaveBeenCalledWith("fea-richiedi-firma",expect.objectContaining({
      body:expect.objectContaining({tipo_documento:"odv",documento_id:expect.any(String),signer_email:"cliente@esempio.it",signer_name:"Mario Rossi"}),
    })));
    expect(mock.request.mock.calls.map(c=>c[1])).toEqual(["save","document","publish"]);
  });

  it("senza email non parte niente: lo dice e non pubblica due volte",async()=>{
    rispondi();mock.open.mockResolvedValue({blob:new Blob(["x"]),name:"p.pdf",url:"blob:x"});
    draw();await vaiAManda();
    fireEvent.change(await screen.findByLabelText("Email del cliente"),{target:{value:"non-una-email"}});
    fireEvent.click(screen.getByRole("button",{name:/Mandalo al cliente da firmare/}));
    expect(await screen.findByRole("alert")).toHaveTextContent("email del cliente");
    expect(mock.invoke).not.toHaveBeenCalled();
    expect(mock.request.mock.calls.map(c=>c[1])).toEqual(["save","document"]);
  });

  it("una variante già mandata si apre sul passo Manda, senza ricreare niente",async()=>{
    mock.rows=[{id:"odv",status:"in_attesa",titolo:"Extra",descrizione:"x",impatto_economico:75,numero_odv:4}];
    rispondi("in_attesa");
    draw();fireEvent.click(screen.getByRole("button",{name:"Documento e approvazione"}));
    expect(await screen.findByText(/Mandata al cliente: aspetta la firma/)).toBeInTheDocument();
    expect(mock.request.mock.calls.map(c=>c[1])).toEqual(["load"]);
    expect(mock.invoke).not.toHaveBeenCalled();
  });
});

describe("Le voci della variante, riordinate (09/11/2026)", () => {
  function Editor() {
    const [draft, setDraft] = useState(emptyVariationDraft);
    return <VariationEditor draft={draft} setDraft={setDraft} phases={[]} context={{}} busy={false} review={false} onBack={() => {}} />;
  }
  const conUnaVoce = async () => {
    render(<Editor />);
    // Dal 26/11/2026 scegliere «voce per voce» crea già la prima riga: non serve aggiungerla.
    fireEvent.click(screen.getByRole("radio", { name: "Voce per voce, come un computo" }));
  };

  it("l'unità si sceglie da un menu, non si scrive", async () => {
    await conUnaVoce();
    const menu = screen.getByRole("combobox", { name: "U.M." });
    expect(menu).toHaveTextContent("mq");
    await scegliNelMenu("U.M.", /^ml/);
    expect(screen.getByRole("combobox", { name: "U.M." })).toHaveTextContent("ml");
  });

  it("il totale delle voci si vede mentre si scrive", async () => {
    await conUnaVoce();
    fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Prezzo unitario €"), { target: { value: "25" } });
    expect(screen.getByLabelText("Importo voce 1")).toHaveTextContent("100,00");
    expect(screen.getByLabelText("Totale delle voci")).toHaveTextContent("100,00");
  });

  it("si toglie una voce anche col pulsante stretto", async () => {
    await conUnaVoce();
    expect(screen.getByLabelText("Quantità")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi voce 1" }));
    expect(screen.queryByLabelText("Quantità")).not.toBeInTheDocument();
    // Niente voci, niente totale: non resta una riga vuota con «0,00».
    expect(screen.queryByLabelText("Totale delle voci")).not.toBeInTheDocument();
  });

  it("ogni campo resta leggibile da chi usa il lettore di schermo", async () => {
    await conUnaVoce();
    for (const nome of ["Voce 1", "Quantità", "Prezzo unitario €"]) {
      expect(screen.getByLabelText(nome)).toBeInTheDocument();
    }
    expect(screen.getByRole("combobox", { name: "U.M." })).toBeInTheDocument();
  });
});

describe("Registro lavori extra",()=>{
  it("filtra per numero e stato senza sommare le bozze alle firme",()=>{
    mock.rows=[{id:"b",numero_odv:1,status:"bozza",titolo:"Intonaco",impatto_economico:100},{id:"p",numero_odv:2,status:"in_attesa",titolo:"Pittura",impatto_economico:20}];
    draw();
    expect(screen.getByText("In attesa di firma (1)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cerca lavori extra"),{target:{value:"#2"}});
    expect(screen.queryByText("Intonaco")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:/^Bozze ?1$/}));
    expect(screen.getByText("Nessuna corrispondenza.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Azzera filtri"));
    expect(screen.getByText("Intonaco")).toBeInTheDocument();
  });
  it.each(["annullato","rifiutato"])("non ripropone invio o accettazione per %s",async status=>{
    const variation={id:"e",numero_odv:5,status,titolo:"Pittura",impatto_economico:30};
    mock.rows=[variation];
    mock.request.mockResolvedValue({variation});
    draw();
    fireEvent.click(screen.getByRole("button",{name:"Documento e approvazione"}));
    expect(await screen.findByText(status==="annullato"?"Lavoro extra annullato":"Lavoro extra rifiutato")).toBeInTheDocument();
    expect(screen.queryByText("Mandalo al cliente da firmare")).not.toBeInTheDocument();
    expect(screen.queryByText("Accettala tu, senza documento")).not.toBeInTheDocument();
  });
});

it("le altre strade stanno nel menu «Importa», gli invii nel menu della riga",async()=>{
  mock.rows=[{id:"p",numero_odv:4,status:"in_attesa",titolo:"Pittura",impatto_economico:20,created_at:new Date().toISOString(),firma_token:"attivo",current_document_id:"doc"}];
  draw();
  expect(screen.queryByRole("button",{name:/Leggi/})).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("button",{name:"Importa"}),{key:"Enter"});
  expect(await screen.findByRole("menuitem",{name:"Lavoro extra da PDF, foto o email"})).toBeInTheDocument();
  expect(screen.queryByRole("menuitem",{name:"Lavoro extra da un preventivo accettato"})).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("menu"),{key:"Escape"});
  await waitFor(()=>expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  fireEvent.keyDown(screen.getByRole("button",{name:"Altre azioni su #4 Pittura"}),{key:"Enter"});
  for(const nome of ["Invia per email","Copia link","Apri link firma","Campi personalizzati"])
    expect(await screen.findByRole("menuitem",{name:nome})).toBeInTheDocument();
  mock.invoke.mockResolvedValue({data:{success:true},error:null});
  fireEvent.click(screen.getByRole("menuitem",{name:"Invia per email"}));
  await waitFor(()=>expect(mock.invoke).toHaveBeenCalledWith("invia-odv",{body:{odv_id:"p"}}));
});

it("nasconde l'invio del vecchio link trascorsi 30 giorni senza scadenza esplicita",()=>{
  mock.rows=[{id:"old",numero_odv:3,status:"in_attesa",titolo:"Ripristino",impatto_economico:50,created_at:"2020-01-01T10:00:00Z",firma_token:"vecchio",current_document_id:"doc"}];
  draw();
  expect(screen.getByText("Link scaduto o non valido")).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Copia link"})).not.toBeInTheDocument();
});

it("se il caricamento fallisce evita di sovrascrivere la variante e permette il recupero",async()=>{
  const variation={id:"e",numero_odv:7,status:"bozza",titolo:"Pittura",impatto_economico:30};
  mock.rows=[variation];
  mock.request.mockRejectedValueOnce(new Error("Disconnesso")).mockResolvedValueOnce({variation});
  draw();
  fireEvent.click(screen.getByText("Riprendi bozza"));
  const errore=await screen.findByRole("alert");
  expect(errore).toHaveTextContent("Disconnesso");
  expect(screen.queryByRole("button",{name:/Avanti: guarda il PDF/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Riprova"}));
  expect(await screen.findByLabelText("Titolo *")).toHaveValue("Pittura");
  expect(mock.request.mock.calls.map(c=>c[1])).toEqual(["load","load"]);
});
