import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const m=vi.hoisted(()=>({tables:{} as Record<string,Record<string,unknown>[]>,calls:[] as {table:string,method:string,args:unknown[]}[],fail: null as string|null,cap:1000,
 rpc:{} as Record<string,unknown>}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"azienda-a"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(nome:string,args:unknown)=>{m.calls.push({table:nome,method:"rpc",args:[args]});
 return Promise.resolve(m.fail===nome?{data:null,error:{message:"Lettura non disponibile"}}:{data:m.rpc[nome]??[],error:null});},from:(table:string)=>{
 let start=0,end=999,columns="*";
 const builder:Record<string,unknown>={};
 for(const method of ["select","eq","neq","is","or","order","range"]){builder[method]=(...args:unknown[])=>{
  m.calls.push({table,method,args});
  if(method==="select") columns=String(args[0]);
  if(method==="range"){start=Number(args[0]);end=Number(args[1]);}return builder;
 };}
 builder.then=(resolve:(v:unknown)=>unknown)=>{
  if(m.fail===table && start>0)return Promise.resolve(resolve({data:null,error:{message:"Seconda pagina non disponibile"}}));
  const all=m.tables[table]??[];
  const data=all.slice(start,Math.min(end+1,start+m.cap)).map(row=>Object.fromEntries(Object.entries(row).filter(([k])=>columns.split(",").map(c=>c.trim()).includes(k))));
  return Promise.resolve(resolve({data,error:null,count:all.length}));
 };
 return builder;
}}}));
import {useCompanyStructure} from "@/hooks/controlloGestione/useCompanyStructure";
function open(){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});return renderHook(()=>useCompanyStructure(),{wrapper:({children})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});}
beforeEach(()=>{m.tables={company_costs:[],employees:[],order_employees:[],orders:[{status:"in_corso",percentuale_avanzamento:25}],costo_personale_parametri:[]};m.calls=[];m.fail=null;m.cap=1000;m.rpc={};});afterEach(cleanup);
describe("Caricamento completo struttura aziendale",()=>{
 it("porta al calcolo la quota di merce rimasta in magazzino",async()=>{
  m.tables.company_costs=[{amount:1000,recurrence:"monthly",allocations:[],quota_magazzino:300}];
  const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.monthlyStructure).toBe(700);
  expect(result.current.data?.monthlyPerActiveOrder).toBe(700);
 });
 it("include costi e commesse oltre le prime mille righe",async()=>{
  m.tables.company_costs=Array.from({length:1001},()=>({amount:100,recurrence:"monthly",quota_magazzino:0}));
  m.tables.orders=Array.from({length:1002},()=>({status:"in_corso",percentuale_avanzamento:25}));
  const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.monthlyStructure).toBe(100100);
  expect(result.current.data?.activeOrders).toBe(1002);
  expect(result.current.data?.monthlyPerActiveOrder).toBeCloseTo(100100/1002);
  for(const table of ["company_costs","orders"])expect(m.calls.some(c=>c.table===table&&c.method==="range"&&c.args[0]===1000)).toBe(true);
  expect(m.calls.filter(c=>c.method==="eq"&&c.args[0]==="company_id").every(c=>c.args[1]==="azienda-a")).toBe(true);
 });
 it("rispetta anche un limite del server inferiore a mille",async()=>{
  m.cap=2;m.tables.company_costs=Array.from({length:5},()=>({amount:100,recurrence:"monthly"}));
  const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.monthlyStructure).toBe(500);
 });
 it("una pagina fallita produce errore e non un totale parziale",async()=>{
  m.fail="company_costs";m.cap=2;m.tables.company_costs=Array.from({length:3},()=>({amount:100,recurrence:"monthly"}));
  const {result}=open();await waitFor(()=>expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
 });
 it("legge il personale d'ufficio solo in totale, coi periodi del passato",async()=>{
  m.tables.orders=[{id:"a",status:"in_corso",percentuale_avanzamento:25,work_start_date:"2024-01-01",work_end_date:"2024-02-29"}];
  m.rpc.struttura_personale_ufficio=[{dal:null,al:"2024-01-31",importo:"3100.00"}];
  const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  // Cessato a fine gennaio: gennaio resta pieno, oggi non costa più.
  expect(result.current.data?.storico.quadrature.find(q=>q.mese==="2024-01")?.origine).toBe(3100);
  expect(result.current.data?.storico.quadrature.find(q=>q.mese==="2024-02")?.origine).toBe(0);
  expect(result.current.data?.monthlyStructure).toBe(0);
  expect(m.calls.filter(c=>c.method==="rpc").every(c=>JSON.stringify(c.args)==='[{"p_company":"azienda-a"}]')).toBe(true);
 });
 it("un mese chiuso viene dalla fotografia, non dal ricalcolo",async()=>{
  m.tables.orders=[{id:"a",status:"in_corso",work_start_date:"2024-01-01"},{id:"b",status:"in_corso",work_start_date:"2024-01-01"}];
  m.tables.company_costs=[{id:"c",name:"Affitto",amount:1000,recurrence:"monthly",cost_type:"fixed",documento_data:"2024-01-01"}];
  m.rpc.struttura_fotografie=[{mese:"2024-01",revisione:1,calcolataIl:"2024-02-05T09:00:00Z",origine:100000,attribuito:100000,azienda:0,giorni_scoperti:0,
   commesse:[{order_id:"a",giorni:31,min:1,max:1,quota:100000,spese:[{categoria:"Altre spese generali",id:"c",nome:"Affitto",quota:100000}]}]}];
  const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  const righe=(id:string)=>result.current.data?.storico.perOrdine.get(id)?.righe??[];
  expect(righe("a")[0]).toMatchObject({mese:"2024-01",quota:1000,calcolataIl:"2024-02-05T09:00:00Z"});
  expect(righe("b")[0]).toMatchObject({mese:"2024-02",quota:500});
 });
 it.each(["struttura_personale_ufficio","struttura_fotografie"])("senza %s dà errore, non una quota diversa",async(nome)=>{
  m.fail=nome;const {result}=open();await waitFor(()=>expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
 });
});

it("applica il criterio aziendale sia ai mesi aperti sia alle proiezioni",async()=>{
  m.tables.cg_impostazioni=[{riparto_struttura:"valore"}];
  m.tables.company_costs=[{amount:100,recurrence:"monthly"}];
  m.tables.orders=[100,300].map(total_amount=>({id:String(total_amount),total_amount,
    status:"in_corso",percentuale_avanzamento:25,work_start_date:"2026-01-01"}));
  const {leggiStrutturaAzienda}=await import("@/hooks/controlloGestione/useCompanyStructure");
  const dati=await leggiStrutturaAzienda("azienda-a","2026-01-31");
  expect(dati.mensili?.get("100")).toBe(25);
  expect(dati.storico.perOrdine.get("300")?.totale).toBe(75);
});

it("il riparto uniforme non richiede il valore delle commesse",async()=>{
  const {leggiStrutturaAzienda}=await import("@/hooks/controlloGestione/useCompanyStructure");
  const dati=await leggiStrutturaAzienda("azienda-a","2026-01-31");
  expect(dati.criterio).toBe("uguali");
  const campi=m.calls.find(c=>c.table==="orders" && c.method==="select")?.args[0];
  expect(campi).toContain("work_start_date");
  expect(campi).not.toContain("total_amount");
});
