import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {LaborApprovalDialog} from "@/components/orders/LaborApprovalDialog";
import {reviewLaborReport,type LaborReport,type LaborEmployee} from "@/lib/campo/laborCostReview";
import {SCHEMA_COME_OGGI,type CampoModulo} from "../../../supabase/functions/_shared/moduliCantiere";
const state=vi.hoisted(()=>({data:undefined as unknown,isError:false,isFetching:false,refetch:vi.fn(),approve:vi.fn(),close:vi.fn(),
  rapportino:null as unknown,schema:undefined as unknown,puoModificare:true}));
vi.mock("@/lib/campo/loadLaborReview",()=>({loadLaborReview:vi.fn()}));
vi.mock("@/components/orders/AvanzamentoDaApprovare", () => ({ AvanzamentoDaApprovare: (): null => null }));
vi.mock("@/components/orders/DettagliRapportino", () => ({
  DettagliRapportino: (): null => null,
  useRapportinoDettagli: () => ({ data: state.rapportino }),
}));
vi.mock("@/hooks/useModuliCantiere", () => ({ useModuloRapportino: () => ({ schema: state.schema, isLoading: false, isError: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: state.puoModificare }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/orders/QuadroEconomicoRapportino", () => ({ QuadroEconomicoRapportino: (): null => null }));
vi.mock("@tanstack/react-query",()=>({useQuery:()=>({data:state.data,isError:state.isError,isFetching:state.isFetching,isPending:!state.data&&!state.isError,refetch:state.refetch,error:new Error("Lettura fallita")}),
  useQueryClient:()=>({invalidateQueries:vi.fn()}),useMutation:()=>({mutate:vi.fn(),isPending:false})}));
const target:LaborReport={id:"r",company_id:"c",order_id:"A",user_id:"u",data_lavoro:"2026-09-24",stato:"inviato",updated_at:"v",ore_lavorate:4};
const employee:LaborEmployee={id:"e",user_id:"u",first_name:"Mario",last_name:"Rossi",costo_orario:25};
const draw=(costs=true)=>render(<LaborApprovalDialog companyId="c" orderId="A" reportId="r" showCosts={costs} busy={false} onApprove={state.approve} onClose={state.close}/>);
const seed=(overrides:Partial<LaborReport>={},others:LaborReport[]=[],employees=[employee],costs=true)=>{state.data={target,fingerprint:"v1",...reviewLaborReport({...target,...overrides},others,employees,costs)};};
const campoModulo=(p:Partial<CampoModulo>={}):CampoModulo=>({chiave:"pezzi",etichetta:"Pezzi posati",tipo:"number",obbligatorio:true,chi:"tutti",ditte:"tutti",quando:"sempre",livello:"rapportino",stampa:"interno",...p});
const rapportino=(p={})=>({id:"r",descrizione_lavori:"Posa",role_type:"employee",lavoro_completato:false,approvato:false,stato:"inviato",campi_extra:[] as unknown[],...p});
beforeEach(()=>{vi.clearAllMocks();state.isError=false;state.isFetching=false;state.rapportino=null;state.schema=SCHEMA_COME_OGGI;state.puoModificare=true;seed();});afterEach(cleanup);
describe("Controllo prima di approvare",()=>{
  it("confronta budget e registrato senza trasformare la stima in costo definitivo",()=>{
    state.data={...state.data as object,budget:{planned:500,registered:450}};draw();
    expect(screen.getByText("Costo previsto manodopera interna")).toBeInTheDocument();
    expect(screen.getByText("Costo consuntivo già registrato")).toBeInTheDocument();
    expect(screen.getByText(/la stima supera il costo previsto/)).toHaveTextContent("50,00");
  });
  it("mostra tariffa, ore e stima senza confonderli col budget",()=>{
    draw();expect(screen.getByText(/25,00/)).toBeInTheDocument();expect(screen.getByText(/Manodopera interna stimata/)).toHaveTextContent("100,00");
    expect(screen.getByText(/non il costo previsto né un pagamento/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Conferma approvazione"}));expect(state.approve).toHaveBeenCalledWith("v1",false);
  });
  it("richiede un riscontro esplicito per sovrapposizioni capo/operaio",()=>{
    seed({},[{...target,id:"capo",user_id:"capo",stato:"approvato",presenze:[{employee_id:"e",ore:4}]}]);draw();
    expect(screen.getByText("Possibile doppio conteggio")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Conferma approvazione"})).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));fireEvent.click(screen.getByRole("button",{name:"Conferma approvazione"}));
    expect(state.approve).toHaveBeenCalledWith("v1",true);
  });
  it("una tariffa mancante resta non determinabile, non costo zero confermato",()=>{
    seed({},[],[{...employee,costo_orario:null}]);draw();expect(screen.getByText(/Costo stimato: Non determinabile/)).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Conferma approvazione"})).toBeDisabled();
  });
  it("non carica o mostra informazioni economiche nel riepilogo operativo",()=>{
    seed({},[],[employee],false);draw(false);expect(screen.queryByText(/Costo stimato/)).not.toBeInTheDocument();
    expect(screen.queryByText(/25,00/)).not.toBeInTheDocument();expect(screen.getByText(/non visualizzare le tariffe/)).toBeInTheDocument();
  });
  it("non consente di aggirare un totale giornaliero oltre 24 ore",()=>{
    seed({ore_lavorate:20},[{...target,id:"b",order_id:"B",ore_lavorate:8}]);draw();
    expect(screen.getByRole("alert")).toHaveTextContent("24 ore");expect(screen.getByRole("button",{name:"Conferma approvazione"})).toBeDisabled();
  });
  it("errore e caricamento non diventano controllo superato",()=>{
    state.isError=true;draw();expect(screen.getByRole("alert")).toHaveTextContent("Nessuna approvazione");expect(screen.getByRole("button",{name:"Conferma approvazione"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Aggiorna controllo"}));expect(state.refetch).toHaveBeenCalled();
  });
  it("revoca la conferma degli avvisi quando cambia la versione letta",()=>{
    seed({},[{...target,id:"other"}]);const page=draw();fireEvent.click(screen.getByRole("checkbox"));
    state.data={...state.data as object,fingerprint:"v2"};page.rerender(<LaborApprovalDialog companyId="c" orderId="A" reportId="r" showCosts busy={false} onApprove={state.approve} onClose={state.close}/>);
    expect(screen.getByRole("checkbox")).not.toBeChecked();expect(screen.getByRole("button",{name:"Conferma approvazione"})).toBeDisabled();
  });
  // Il paracadute: chi approva vede cosa manca, lo può riempire qui, e approva lo stesso.
  it("senza modulo dell'azienda non cambia niente",()=>{
    state.rapportino=rapportino();draw();
    expect(screen.queryByText(/Da completare/)).toBeNull();
    expect(screen.queryByText(/che la tua azienda chiede/)).toBeNull();
  });
  it("dice cosa manca e lascia approvare lo stesso",()=>{
    state.schema={...SCHEMA_COME_OGGI,campi:[campoModulo()]};state.rapportino=rapportino();draw();
    expect(screen.getByText("Da completare: Pezzi posati")).toBeInTheDocument();
    expect(screen.getByText(/Manca 1 campo che la tua azienda chiede/)).toHaveTextContent("Pezzi posati");
    const approva=screen.getByRole("button",{name:"Conferma approvazione"});
    expect(approva).not.toBeDisabled();
    fireEvent.click(approva);expect(state.approve).toHaveBeenCalledWith("v1",false);
  });
  it("con più campi mancanti li conta",()=>{
    state.schema={...SCHEMA_COME_OGGI,campi:[campoModulo(),campoModulo({chiave:"metri",etichetta:"Metri"})]};state.rapportino=rapportino();draw();
    expect(screen.getByText(/Mancano 2 campi che la tua azienda chiede/)).toBeInTheDocument();
  });
  it("un rapportino approvato e completo non fa comparire niente",()=>{
    state.schema={...SCHEMA_COME_OGGI,campi:[campoModulo()]};
    state.rapportino=rapportino({approvato:true,stato:"approvato",campi_extra:[{chiave:"pezzi",etichetta:"Pezzi posati",tipo:"number",valore:3,stampa:"interno"}]});
    draw();
    expect(screen.queryByText(/Da completare/)).toBeNull();
    expect(screen.queryByText(/che la tua azienda chiede/)).toBeNull();
  });
  it("un rapportino approvato non accusa niente, ma si completa ancora",()=>{
    state.schema={...SCHEMA_COME_OGGI,campi:[campoModulo()]};state.rapportino=rapportino({approvato:true,stato:"approvato"});draw();
    expect(screen.queryByText(/che la tua azienda chiede/)).toBeNull();
    expect(screen.queryByText(/Da completare/)).toBeNull();
    expect(screen.getByRole("button",{name:"Compila i campi del modulo"})).toBeInTheDocument();
  });
  it("annullare non approva nulla",()=>{draw();fireEvent.click(screen.getByRole("button",{name:"Annulla"}));expect(state.close).toHaveBeenCalled();expect(state.approve).not.toHaveBeenCalled();});
});
