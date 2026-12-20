import {it,vi,expect,afterEach} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {ConfrontoPreventiviDitte} from "@/components/orders/ConfrontoPreventiviDitte";
import type {RichiestaDaLavorazioni} from "@/lib/subappaltatori/richiesteDaLavorazioni";
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string,p:Record<string,string>={})=>s.replace(/\{(\w+)\}/g,(_,k)=>p[k])}));
afterEach(cleanup);
const preventivo=(id:string,prezzo:number):RichiestaDaLavorazioni=>({
  id,dittaId:id,ditta:id,creataIl:"2026-01-01",periodo:{dal:null,al:null},
  righe:[{id:"1",ambito:"v:1",descrizione:"Intonaco",fase:"Muri",unita:"mq",quantita:100,comprende:"posa"}],
  offerta:{data:"2026-01-01",riferimento:"",prezzi:{"1":prezzo}}
});
it("blocca le quantità eccedenti e mantiene intatta l’offerta iniziale",()=>{
 const apri=vi.fn(), a=preventivo("Alfa",18), b=preventivo("Beta",22);
 render(<ConfrontoPreventiviDitte richieste={[b,a]} residui={new Map([["v:1",100]])} apri={apri} occupato={false}/>);
 fireEvent.click(screen.getByText(/Confronta offerte/));
 fireEvent.change(screen.getByLabelText("Quota per Alfa"),{target:{value:"60"}});
 fireEvent.change(screen.getByLabelText("Quota per Beta"),{target:{value:"40,1"}});
 expect(screen.getAllByText("Rivedi quota")[0]).toBeDisabled();
 fireEvent.change(screen.getByLabelText("Quota per Beta"),{target:{value:"40"}});
 fireEvent.click(screen.getAllByText("Rivedi quota")[0]);
 expect(apri.mock.calls[0][0].righe[0].quantita).toBe(60);
 expect(a.righe[0].quantita).toBe(100);
});
it("separa la posa dalla fornitura e posa",()=>{
 const a=preventivo("Alfa",18), b=preventivo("Beta",22);
 b.righe[0].comprende="fornitura_e_posa";
 render(<ConfrontoPreventiviDitte richieste={[a,b]} residui={new Map([["v:1",100]])} apri={vi.fn()} occupato={false}/>);
 expect(screen.queryByText(/Confronta offerte/)).toBeNull();
});
it("conserva le quote di due voci per la seconda ditta dopo il primo contratto",()=>{
 const apri=vi.fn(), a=preventivo("Alfa",18), b=preventivo("Beta",22);
 for(const r of [a,b]){
  r.righe.push({...r.righe[0],id:"2",ambito:"v:2",descrizione:"Pittura",quantita:80});
  r.offerta!.prezzi["2"]=9;
 }
 const vista=(residuo:number,seconda:number)=><ConfrontoPreventiviDitte richieste={[a,b]} residui={new Map([["v:1",residuo],["v:2",seconda]])} apri={apri} occupato={false}/>;
 const {rerender}=render(vista(100,80));
 fireEvent.click(screen.getByText(/Confronta offerte/));
 const quota=(id:string,v:string,n:string)=>fireEvent.change(screen.getByLabelText("Quota per "+id+" · "+v),{target:{value:n}});
 quota("Alfa","Intonaco","60");quota("Beta","Intonaco","40");
 quota("Alfa","Pittura","10");quota("Beta","Pittura","71");
 expect(screen.getAllByText(/Rivedi computo/)[0]).toBeDisabled();
 quota("Beta","Pittura","70");
 fireEvent.click(screen.getAllByText(/Rivedi computo/)[0]);
 expect(apri.mock.calls[0][0].righe).toMatchObject([{quantita:60},{quantita:10}]);
 a.contrattoId="contratto";
 rerender(vista(40,70));
 fireEvent.click(screen.getAllByText(/Rivedi computo/)[0]);
 expect(apri.mock.calls[1][0].righe).toMatchObject([{quantita:40},{quantita:70}]);
});
it("riprende la simulazione e conferma due bozze in una singola operazione",()=>{
 const a=preventivo("Alfa",18),b=preventivo("Beta",20),crea=vi.fn(async()=>{});
 a.righe[0].quantita=60;
 render(<ConfrontoPreventiviDitte richieste={[a,b]} residui={new Map([["v:1",100]])} vendita={new Map([["v:1",30]])} archivio="test-quote" apri={vi.fn()} crea={crea} occupato={false}/>);
 fireEvent.click(screen.getByText(/Confronta offerte/));
 for(const label of ["Proponi prezzo più basso","Salva simulazione","Azzera quote","Riprendi simulazione"])fireEvent.click(screen.getByText(label));
 expect(screen.getByLabelText("Quota per Beta")).toHaveValue("40");
 fireEvent.click(screen.getByText(/Rivedi le bozze/));
 expect(crea).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("Crea tutte le bozze"));
 expect(crea).toHaveBeenCalledWith([expect.objectContaining({id:"Alfa",quote:[expect.objectContaining({quantita:60})]}),expect.objectContaining({id:"Beta",quote:[expect.objectContaining({quantita:40})]})]);
 localStorage.removeItem("test-quote");
});
