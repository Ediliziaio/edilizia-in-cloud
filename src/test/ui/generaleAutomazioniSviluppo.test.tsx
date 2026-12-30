import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {afterEach,describe,it,expect,vi} from "vitest";
import ChiudiVerifiche from "@/components/orders/generali/ChiudiVerifiche";
import Riparto from "@/components/orders/generali/design/RipartoFatturaUnita";
import {ripartoFatturaUnita,type Destinazione} from "@/lib/orders/generali/ripartoFatturaUnita";

const api=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),lettura:false}));
vi.mock("@/integrations/supabase/client",()=>({supabase:api}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canEditOrders:true,solaLettura:api.lettura})}));
vi.mock("@/lib/orders/officeWorkspace",()=>({invalidateOfficeWorkspace:vi.fn()}));
vi.mock("@/lib/orders/financialRefresh",()=>({refreshFinancialQueries:vi.fn()}));
vi.mock("@/hooks/useGeneraleUnita",()=>({useUnitaGenerale:()=>({data:{permessi:{importi:true},
  unita:["A","B","C"].map(orderId=>({orderId,nome:orderId,scheda:true,divisaIl:orderId==="C"?"2026":null}))}})}));
afterEach(()=>{cleanup();vi.clearAllMocks();api.lettura=false;});
describe("Verifiche di commessa",()=>{
  const vista=(client:QueryClient,aggiornando=false)=><QueryClientProvider client={client}>
    <ChiudiVerifiche id="G" versione="V" aperte={["iva"]} aggiornando={aggiornando}/>
  </QueryClientProvider>;
  function db(){
    let righe=["iva","zeri"].map(id=>({id,updated_at:"t",verifica_sviluppo:"V:"+id}));
    const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn(async()=>({data:righe})),
      update:vi.fn().mockReturnThis(),maybeSingle:vi.fn(async()=>{righe=righe.slice(0,1);return {data:{id:"zeri"}};})};
    api.from.mockReturnValue(q);
    return q;
  }
  it("non avvia alcuna chiusura in sola lettura",()=>{
    api.lettura=true;
    render(vista(new QueryClient()));
    expect(api.from).not.toHaveBeenCalled();
  });
  it("attende il ricalcolo e chiude solo la regola risolta sulla stessa revisione",async()=>{
    const q=db(),client=new QueryClient();
    const refresh=vi.spyOn(client,"refetchQueries");
    const page=render(vista(client,true));
    await waitFor(()=>expect(refresh).toHaveBeenCalled(),{timeout:5000});
    expect(q.update).not.toHaveBeenCalled();
    page.rerender(vista(client));
    await waitFor(()=>expect(q.maybeSingle).toHaveBeenCalledTimes(1),{timeout:5000});
    expect(q.eq).toHaveBeenCalledWith("verifica_sviluppo","V:zeri");
    expect(q.eq).toHaveBeenCalledWith("updated_at","t");
    expect(q.eq).toHaveBeenCalledWith("is_recurring",false);
    expect(q.eq).not.toHaveBeenCalledWith("id","iva");
  });
  it("se il piano non si aggiorna lascia aperta la verifica",async()=>{
    const q=db(),client=new QueryClient();
    vi.spyOn(client,"refetchQueries").mockRejectedValue(new Error());
    render(vista(client));
    await screen.findByText(/Chiusura automatica non verificata/,{},{timeout:5000});
    expect(q.update).not.toHaveBeenCalled();
  });
});
describe("Documento cumulativo",()=>{
  const u=Array.from({length:26},(_,i):Destinazione=>({id:String(i),nome:"Unità "+i,mq:null,valore:i+1}));
  it("conserva i centesimi e verifica basi e importi",()=>{
    const due=u.slice(0,2);
    expect(ripartoFatturaUnita(665000,u,"uguali",{}).quote.reduce((s,q)=>s+Math.round(q.importo*100),0)).toBe(66500000);
    expect(ripartoFatturaUnita(30,due,"valore",{}).quote.map(q=>q.importo)).toEqual([10,20]);
    expect(ripartoFatturaUnita(30,due,"mq",{}).errore).toBeTruthy();
    expect(ripartoFatturaUnita(30,[u[0],u[0]],"uguali",{}).errore).toBeTruthy();
    expect(ripartoFatturaUnita(30,due,"manuale",{0:"5,01",1:"24,99"}).errore).toBeNull();
    expect(ripartoFatturaUnita(30,due,"manuale",{0:"5,01",1:"25"}).errore).toContain("Eccedenza");
  });
  it("richiede conferma ed esclude le unità divise",async()=>{
    api.rpc.mockResolvedValue({data:true});
    const chiudi=vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><Riparto id="G" chiudi={chiudi}
      f={{id:"F",costo:"C",versione:"T",imponibile:100,fornitore:"Demo",numero:"1"}}/></QueryClientProvider>);
    const salva=screen.getByText("Conferma riparto");
    expect(salva).toBeDisabled();
    fireEvent.click(screen.getByText("Seleziona tutte"));
    expect(api.rpc).not.toHaveBeenCalled();
    fireEvent.click(salva);
    await waitFor(()=>expect(chiudi).toHaveBeenCalled(),{timeout:5000});
    expect(api.rpc).toHaveBeenCalledWith("sviluppo_ripartisci_fattura",{p_generale:"G",p_fattura:"F",p_costo:"C",p_versione:"T",
      p_quote:[{order_id:"A",importo:50},{order_id:"B",importo:50}]});
  });
});
