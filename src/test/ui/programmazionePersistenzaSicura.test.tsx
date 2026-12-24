import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api=vi.hoisted(()=>({rpc:vi.fn(),erroreSalva:"" as ""|"risposta"|"trasporto",erroreLeggi:false,batchRispostaPersa:false,versioneServer:1,verificaVersione:false}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"admin"},effectiveCompany:{id:"azienda"},role:"company_admin"})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewOrders:true,canEditOrders:true,isLoading:false,loadError:null as Error | null,solaLettura:false})}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/hooks/useOperai",()=>({oggiRoma:()=>"2026-12-02",useGiornataOperai:()=>({data:[] as unknown[],isLoading:false}),useOperai:()=>({data:[] as unknown[],isLoading:false}),useSquadre:()=>({data:[] as unknown[],isLoading:false}),chiaviOperai:{persone:(c:string)=>['persone',c]}}));
vi.mock("@/hooks/useMezzi",()=>({useMezzi:()=>({data:[] as unknown[],isLoading:false})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(...args:unknown[])=>{const promise=api.rpc(...args);const builder={
 setHeader:()=>builder,abortSignal:()=>builder,then:(resolve:(value:unknown)=>unknown,reject:(reason:unknown)=>unknown)=>Promise.resolve(promise).then(resolve,reject),
};return builder;},from:()=>{
 const q:Record<string,unknown>={};for(const k of ['select','eq','neq','is','in','gte','lte','order','limit','or','range','setHeader']) q[k]=()=>q;
 q.then=(ok:(x:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(ok);return q;
}}}));
import { useBozzaGiornata, useGiornatePreparate } from "@/hooks/useProgrammazioneGiornata";
const intervento:Intervento={id:'i',tipo:'altro',orderId:null,codice:null,titolo:'Da programmare',indirizzo:null,faseId:null,inizio:null,fine:null,persone:[],capoId:null,mezzi:[],note:null};
let client: QueryClient;
const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
beforeEach(()=>{
 localStorage.clear();sessionStorage.clear();api.erroreSalva='';api.erroreLeggi=false;api.batchRispostaPersa=false;api.versioneServer=1;api.verificaVersione=false;
 client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});
 api.rpc.mockReset();api.rpc.mockImplementation(async(nome:string,args:Record<string,unknown>):Promise<{data:unknown;error:unknown}>=>{
  if(nome==='programmazione_leggi')return api.erroreLeggi?{data:null,error:{code:'500',message:'rete'}}:{data:{esiste:true,versione:api.versioneServer,stato:'bozza',interventi:[intervento],utenti:{},completa:true},error:null};
  if(nome==='programmazione_salva'){
   if(api.verificaVersione && args.p_versione!==api.versioneServer)return {data:null,error:{code:'PT409'}};
   if(api.erroreSalva==='trasporto')throw new Error('connessione interrotta');
   return api.erroreSalva==='risposta'?{data:null,error:{code:'500',message:'Salvataggio fallito'}}:{data:2,error:null};
  }
  if(nome==='programmazione_pubblica')return {data:{accessi:0,avvisati:0,tolti:0,senza_app:0,persone:0},error:null};
  if(nome==='programmazione_verifica_giorni')return {data:{versioni:Object.fromEntries((args.p_giornate as Array<{giorno:string}>).map(g=>[g.giorno,0])),problemi:[]},error:null};
  if(nome==='programmazione_salva_giorni'){
   if(api.batchRispostaPersa){api.batchRispostaPersa=false;throw new Error('risposta persa dopo commit');}
   return {data:{versioni:{'2026-12-14':1},giaApplicata:true},error:null};
  }
  return{data:[],error:null};
 });
});
afterEach(()=>{cleanup();client.clear();});
const avvia=async(titolo='Da programmare')=>{
 const hook=renderHook(({giorno})=>useBozzaGiornata(giorno),{initialProps:{giorno:'2026-12-07'},wrapper});
 await waitFor(()=>expect(hook.result.current.giornata?.interventi[0].titolo).toBe(titolo));return hook;
};
describe('persistenza della programmazione',()=>{
 it.each(['risposta','trasporto'] as const)('Pubblica si interrompe se il salvataggio fallisce per %s',async(tipo)=>{
  const {result}=await avvia();api.erroreSalva=tipo;
  act(()=>result.current.cambia(g=>({...g,interventi:g.interventi.map(i=>({...i,titolo:'Modifica non salvata'}))})));
  await act(async()=>{await expect(result.current.pubblica()).rejects.toBeTruthy();});
  expect(result.current.salvataggio).toBe('errore');expect(api.rpc.mock.calls.some(c=>c[0]==='programmazione_pubblica')).toBe(false);
 });
 it('un errore avvenuto in background blocca anche una pubblicazione successiva senza nuove modifiche',async()=>{
  const {result}=await avvia();api.erroreSalva='risposta';act(()=>result.current.cambia(g=>({...g,interventi:[]})));
  await waitFor(()=>expect(result.current.salvataggio).toBe('errore'),{timeout:2000});
  await act(async()=>{await expect(result.current.pubblica()).rejects.toBeTruthy();});expect(api.rpc.mock.calls.some(c=>c[0]==='programmazione_pubblica')).toBe(false);
 });
 it('errore nel giorno A, successo B e ritorno A conservano errore e bozza A',async()=>{
  const {result,rerender}=await avvia();api.erroreSalva='risposta';act(()=>result.current.cambia(g=>({...g,interventi:g.interventi.map(i=>({...i,titolo:'Bozza A da recuperare'}))})));
  await act(async()=>{await expect(result.current.pubblica()).rejects.toBeTruthy();});
  rerender({giorno:'2026-12-08'});await waitFor(()=>expect(result.current.giornata?.giorno).toBe('2026-12-08'));
  api.erroreSalva='';act(()=>result.current.cambia(g=>({...g,interventi:[]})));await act(async()=>{await result.current.pubblica();});
  rerender({giorno:'2026-12-07'});await waitFor(()=>expect(result.current.giornata?.giorno).toBe('2026-12-07'));
  expect(result.current.giornata?.interventi[0].titolo).toBe('Bozza A da recuperare');expect(result.current.salvataggio).toBe('errore');
  await act(async()=>{await result.current.pubblica();});
  const salvataggi=api.rpc.mock.calls.filter(c=>c[0]==='programmazione_salva');expect(salvataggi.at(-1)?.[1]).toMatchObject({p_giorno:'2026-12-07',p_interventi:[expect.objectContaining({titolo:'Bozza A da recuperare'})]});
 });
 it('una risposta batch persa non aggiorna bozze e il retry conserva UUID e versioni originarie',async()=>{
  const {result}=await avvia();api.batchRispostaPersa=true;
  const giornate:Giornata[]=[{giorno:'2026-12-14',interventi:[]}];await act(async()=>{await expect(result.current.salvaAltriGiorni(giornate)).rejects.toThrow('risposta persa');});
  expect(localStorage.getItem('programmazione:azienda:2026-12-14')).toBeNull();
  await act(async()=>{await result.current.salvaAltriGiorni(giornate);});
  const chiamate=api.rpc.mock.calls.filter(c=>c[0]==='programmazione_salva_giorni');expect(chiamate).toHaveLength(2);expect(chiamate[1][1]).toEqual(chiamate[0][1]);
  expect(api.rpc.mock.calls.filter(c=>c[0]==='programmazione_verifica_giorni')).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem('programmazione:azienda:2026-12-14')!)).toEqual(giornate[0]);
 });
 it('dopo ricaricamento completo recupera la bozza non sincronizzata e salva con la vecchia versione osservata',async()=>{
  const primo=await avvia();api.erroreSalva='risposta';act(()=>primo.result.current.cambia(g=>({...g,interventi:g.interventi.map(i=>({...i,titolo:'Bozza recuperata dopo reload'}))})));
  await act(async()=>{await expect(primo.result.current.pubblica()).rejects.toBeTruthy();});primo.unmount();client.clear();
  api.erroreSalva='';const secondo=await avvia('Bozza recuperata dopo reload');expect(secondo.result.current.giornata?.interventi[0].titolo).toBe('Bozza recuperata dopo reload');
  expect(secondo.result.current.salvataggio).toBe('errore');await act(async()=>{await secondo.result.current.pubblica();});
  const salvataggi=api.rpc.mock.calls.filter(c=>c[0]==='programmazione_salva');expect(salvataggi.at(-1)?.[1]).toMatchObject({p_versione:1,p_interventi:[expect.objectContaining({titolo:'Bozza recuperata dopo reload'})]});
  expect(localStorage.getItem('programmazione:azienda:2026-12-07:in-attesa')).toBeNull();
 });
 it('un errore remoto di lettura non viene mascherato dalla vecchia copia nel browser',async()=>{
  api.erroreLeggi=true;localStorage.setItem('programmazione:azienda:2026-12-07',JSON.stringify({giorno:'2026-12-07',interventi:[]}));
  const {result}=renderHook(()=>useGiornatePreparate('azienda',['2026-12-07'],true),{wrapper});
  await waitFor(()=>expect(result.current[0].errore).toBeTruthy());expect(result.current[0].giornata).toBeNull();
 });
 it('la bozza recuperata dopo reload non prende la nuova versione server per sovrascrivere quella di un collega',async()=>{
  const primo=await avvia();api.erroreSalva='risposta';act(()=>primo.result.current.cambia(g=>({...g,interventi:g.interventi.map(i=>({...i,titolo:'Mia bozza precedente'}))})));
  await act(async()=>{await expect(primo.result.current.pubblica()).rejects.toBeTruthy();});primo.unmount();client.clear();
  api.erroreSalva='';api.versioneServer=9;api.verificaVersione=true;const secondo=await avvia('Mia bozza precedente');
  await act(async()=>{await expect(secondo.result.current.pubblica()).rejects.toMatchObject({code:'PT409'});});
  expect(secondo.result.current.salvataggio).toBe('conflitto');expect(api.rpc.mock.calls.some(c=>c[0]==='programmazione_pubblica')).toBe(false);
  expect(api.rpc.mock.calls.filter(c=>c[0]==='programmazione_salva').at(-1)?.[1]).toMatchObject({p_versione:1});
 });
});


it("la settimana senza database non usa bozze locali senza identità del precedente autore",async()=>{
 localStorage.setItem("programmazione:azienda:2026-12-07",JSON.stringify({giorno:"2026-12-07",interventi:[{...intervento,titolo:"Bozza di un precedente autore"}]}));
 const {result}=renderHook(()=>useGiornatePreparate("azienda",["2026-12-07"],false),{wrapper});
 await waitFor(()=>expect(result.current[0].caricamento).toBe(false));
 expect(result.current[0].giornata).toBeNull();expect(result.current[0].versione).toBe(0);
 expect(result.current[0].errore).toMatchObject({message:expect.stringContaining("database della programmazione")});
 expect(api.rpc).not.toHaveBeenCalled();
});

it("staff con accesso tramite RPC alle tabelle riservate, rilegge e modifica senza scritture dirette",async()=>{
 const originale=api.rpc.getMockImplementation()!;
 api.rpc.mockImplementation(async(nome:string,args:Record<string,unknown>)=>{
  if(nome==="programmazione_leggi")return {data:null,error:{code:"42501",message:"permission denied for table programmazione_giornate"}};
  if(nome==="programmazione_lettura_operativa")return {data:{esiste:true,versione:1,stato:"bozza",interventi:[intervento],utenti:{},completa:true,letturaVerificata:true},error:null};
  if(nome==="programmazione_salva_giorni")return {data:{versioni:{"2026-12-07":2},giaApplicata:false},error:null};
  return originale(nome,args);
 });
 const {result}=await avvia();
 act(()=>result.current.cambia(g=>({...g,interventi:g.interventi.map(i=>({...i,titolo:"Rettifica"}))})));
 await waitFor(()=>expect(result.current.server?.versione).toBe(2),{timeout:4000});
 expect(api.rpc).toHaveBeenCalledWith("programmazione_salva_giorni",expect.objectContaining({p_versioni:{"2026-12-07":1}}));
 expect(api.rpc.mock.calls.some(c=>c[0]==="programmazione_salva")).toBe(false);
});
it("un diniego applicativo nella copia resta definitivo anche con una bozza nel browser",async()=>{
 const {result}=await avvia();
 api.rpc.mockClear();
 localStorage.setItem("programmazione:azienda:2026-12-15",JSON.stringify({giorno:"2026-12-15",interventi:[intervento]}));
 api.rpc.mockResolvedValue({data:null,error:{code:"42501",message:"Commessa non visibile"}});
 await expect(result.current.leggiGiorno("2026-12-15")).rejects.toMatchObject({code:"42501"});
 expect(api.rpc.mock.calls.map(c=>c[0])).toEqual(["programmazione_leggi"]);
});

it("rilegge una giornata pulita aggiornata in un’altra scheda solo per la stessa azienda",async()=>{
 const originale=api.rpc.getMockImplementation()!;
 api.rpc.mockImplementation(async (nome:string,args:Record<string,unknown>)=>nome==="programmazione_modalita"?{data:{attiva:true,origine:"manuale"},error:null}:originale(nome,args));
 const {result}=await avvia();
 api.versioneServer=2;
 const evento=(azienda:string)=>act(()=>{window.dispatchEvent(new StorageEvent("storage",{key:"programmazione:aggiornata",newValue:JSON.stringify([azienda,"2026-12-07",1])}));});
 const letture=()=>api.rpc.mock.calls.filter(([nome])=>nome==="programmazione_leggi").length;
 const prima=letture();
 evento("altra");expect(letture()).toBe(prima);
 evento("azienda");
 await waitFor(()=>expect(result.current.server?.versione).toBe(2));
});

it("non mostra la copia locale dopo un diniego sulla giornata corrente",async()=>{
 localStorage.setItem("programmazione:azienda:2026-12-07",JSON.stringify({giorno:"2026-12-07",interventi:[intervento]}));
 api.rpc.mockResolvedValue({data:null,error:{code:"42501",message:"Commessa non visibile"}});
 const {result}=renderHook(()=>useBozzaGiornata("2026-12-07"),{wrapper});
 expect(result.current.giornata).toBeNull();
 await waitFor(()=>expect(result.current.errore).toBeTruthy());
 expect(result.current.giornata).toBeNull();
 expect(result.current.server).toBeNull();
 expect(api.rpc.mock.calls.filter(([nome])=>nome==="programmazione_leggi")).toHaveLength(1);
});

it("rientra sulla giornata modificata dal calendario senza ripristinare lo stato locale precedente",async()=>{
 const originale=api.rpc.getMockImplementation()!;
 let schede=[intervento];
 api.rpc.mockImplementation(async(nome:string,args:Record<string,unknown>)=>{
   if(nome==="programmazione_leggi")return {data:{esiste:true,versione:api.versioneServer,stato:"bozza",interventi:schede,utenti:{},completa:true},error:null};
   if(nome==="programmazione_salva_giorni"){
     schede=(args.p_giornate as Giornata[])[0].interventi;
     api.versioneServer=3;
     return {data:{versioni:{"2026-12-07":3}},error:null};
   }
   return originale(nome,args);
 });
 const {result}=await avvia();
 act(()=>result.current.cambia(g=>({...g,interventi:[{...intervento,titolo:"Locale"}]})));
 await waitFor(()=>expect(result.current.server?.versione).toBe(2),{timeout:2500});
 await act(async()=>{await result.current.salvaAltriGiorni([{giorno:"2026-12-07",interventi:[{...intervento,titolo:"Aggiornato",persone:["mario"]}]}],{versioni:{"2026-12-07":2}})});
 await waitFor(()=>expect(result.current.giornata?.interventi[0]).toMatchObject({titolo:"Aggiornato",persone:["mario"]}));
 expect(result.current.puoAnnullare).toBe(false);
});
