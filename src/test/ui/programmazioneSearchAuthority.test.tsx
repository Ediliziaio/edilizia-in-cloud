import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useCercaCommesse} from '@/hooks/useProgrammazioneGiornata';
const m=vi.hoisted(()=>({auth:{user:{id:'actor-a'},effectiveCompany:{id:'company-a'},role:'admin',viewAsUserId:null as string|null,viewAsRole:null as string | null},permissions:{canViewCustomers:true,canViewOrders:true,isLoading:false,loadError:null as string|null},today:'2026-12-05',calls:[] as {table:string;signal?:AbortSignal;company?:string;range?:[number,number]}[],failure:false,failureTable:'',recordQuery:false,urls:[] as string[],fasi:[] as {azienda?:string;scheda?:string}[],elencoFasi:[] as {id:string;position:number;is_support_phase:boolean}[],rows:[{id:'order-a',order_code:'RISERVATO-A',client_name:null as string | null,client_company:null as string | null,description:'Cantiere autorizzato',cliente:null as string | null}],hold:null as Promise<void>|null}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>m.auth}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>m.permissions}));
vi.mock('@/hooks/useOperai',async()=>({...await vi.importActual<typeof import('@/hooks/useOperai')>('@/hooks/useOperai'),oggiRoma:()=>m.today}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=>m.auth.effectiveCompany.id}));
vi.mock('@/integrations/supabase/client',async()=>{
 const {createClient}=await import('@supabase/supabase-js');
 const actual=createClient('http://127.0.0.1:8086/__os360','public-test-anon-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(input,init)=>{
  const url=input instanceof Request?input.url:String(input);
  if(new URL(url).pathname.endsWith('/order_statuses')){m.fasi.push({azienda:new URL(url).searchParams.get('company_id')?.replace('eq.',''),scheda:new Headers(init?.headers).get('x-azienda-scheda')??undefined});return new Response(JSON.stringify(m.elencoFasi),{status:200,headers:{'Content-Type':'application/json'}});}
  m.urls.push(url);
  return new Response(JSON.stringify(m.rows),{status:200,headers:{'Content-Type':'application/json'}});
 }}});
 return {supabase:{from:(table:string)=>{if(m.recordQuery)return actual.from(table);let signal:AbortSignal|undefined,company:string|undefined,range:[number,number]|undefined,azienda:string|undefined;const b={select:()=>b,eq:(k:string,v:string)=>{if(k==='company_id')azienda=v;return b;},is:()=>b,neq:()=>b,order:()=>b,limit:()=>b,gte:()=>b,range:(a:number,z:number)=>{range=[a,z];return b;},or:()=>b,setHeader:(_k:string,v:string)=>{company=v;return b;},abortSignal:(s:AbortSignal)=>{signal=s;return b;},then:async(ok:(v:unknown)=>unknown)=>{if(table==='order_statuses'){m.fasi.push({azienda,scheda:company});return ok({data:m.elencoFasi,error:m.failureTable===table?{message:'Offline'}:null});}m.calls.push({table,signal,company,range});if(m.hold)await m.hold;return ok({data:table==='orders'?(range?m.rows.slice(range[0],range[1]+1):m.rows):[],error:m.failure||m.failureTable===table?{message:'Offline'}:null});}};return b;}}};
});
let client:QueryClient;
function wrapper({children}:{children:React.ReactNode}){return <QueryClientProvider client={client}>{children}</QueryClientProvider>;}
beforeEach(()=>{client=new QueryClient({defaultOptions:{queries:{retry:false}}});m.auth.user.id='actor-a';m.auth.viewAsUserId=null;m.auth.effectiveCompany.id='company-a';m.permissions.canViewOrders=true;m.permissions.isLoading=false;m.permissions.loadError=null;m.calls=[];m.today='2026-12-05';m.rows=[{id:'order-a',order_code:'RISERVATO-A',client_name:null,client_company:null,description:'Cantiere autorizzato',cliente:null}];m.failure=false;m.failureTable='';m.recordQuery=false;m.urls=[];m.fasi=[];m.elencoFasi=[];m.permissions.canViewCustomers=true;m.hold=null;});
afterEach(()=>{cleanup();client.clear();vi.restoreAllMocks();});
it('non legge cantieri mentre il selettore è chiuso',async()=>{renderHook(()=>useCercaCommesse('',{enabled:false}),{wrapper});await act(async()=>{});expect(m.calls).toHaveLength(0);});
it('la ricerca reale usa header azienda e AbortSignal',async()=>{const{result}=renderHook(()=>useCercaCommesse('copertura'),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));expect(m.calls.every(c=>c.company==='company-a'&&c.signal instanceof AbortSignal)).toBe(true);expect(m.fasi).toEqual([{azienda:'company-a',scheda:'company-a'}]);});
it('il cambio view-as non riusa i nomi della precedente autorità',async()=>{const{result,rerender}=renderHook(()=>useCercaCommesse(''),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));m.auth.viewAsUserId='actor-b';rerender();expect(result.current.data).toBeUndefined();await waitFor(()=>expect(result.current.isFetching).toBe(false));expect(m.calls.filter(c=>c.table==='orders')).toHaveLength(2);});
it('revoca dei permessi nasconde risultati già letti',async()=>{const{result,rerender}=renderHook(()=>useCercaCommesse(''),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));m.permissions.canViewOrders=false;rerender();expect(result.current.data).toBeUndefined();expect(m.calls).toHaveLength(1);});
it('un errore di rinnovo non recupera il vecchio risultato',async()=>{const{result}=renderHook(()=>useCercaCommesse(''),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));m.failure=true;await act(async()=>{await result.current.refetch();});await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();expect(result.current.error).toBeTruthy();});
it('una risposta tardiva resta nascosta dopo revoca e cambio attore',async()=>{let resolve!:()=>void;m.hold=new Promise<void>(r=>resolve=r);const{result,rerender}=renderHook(()=>useCercaCommesse(''),{wrapper});await waitFor(()=>expect(m.calls).toHaveLength(1));m.auth.user.id='actor-b';m.permissions.canViewOrders=false;rerender();await act(async()=>resolve());expect(result.current.data).toBeUndefined();expect(result.current.hasNext).toBe(false);});

it('un errore nella query con filtro cliente non diventa una pagina completa vuota',async()=>{m.failureTable='orders';const{result}=renderHook(()=>useCercaCommesse('cliente'),{wrapper});await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();expect(result.current.hasNext).toBe(false);expect(m.calls.map(c=>c.table)).toEqual(['orders']);});
it('se le fasi non rispondono la ricerca lo dice, non mostra lavori finiti come aperti',async()=>{m.failureTable='order_statuses';const{result}=renderHook(()=>useCercaCommesse(''),{wrapper});await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();expect(m.calls).toHaveLength(0);});
it('senza accesso ai clienti cerca solo nei campi delle commesse autorizzate',async()=>{m.permissions.canViewCustomers=false;const{result}=renderHook(()=>useCercaCommesse('OS360'),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));expect(m.calls.map(c=>c.table)).toEqual(['orders']);});


// Il lavoro è aperto secondo la fase della commessa; il vecchio stato resta un veto. Scritto alla lettera: è il contratto con il server.
const FINITI='completato,chiuso,annullato,completed,cancelled,canceled,completata,chiusa,annullata,cancellato,cancellata,archiviato,archiviata';
const aperti=(fase:string)=>`and(or(status.is.null,status.not.in.(${FINITI})),or(and(current_status_id.is.null,or(fulfillment_status.is.null,fulfillment_status.neq.completed)),${fase}))`;
it.each([
 ['',[],'current_status_id.not.is.null'],
 ['OS360',[],'current_status_id.not.is.null'],
 ['',[{id:'f1',position:1,is_support_phase:false},{id:'f2',position:2,is_support_phase:false},{id:'f3',position:3,is_support_phase:true}],'current_status_id.not.in.(f3,f2)'],
 ['OS360',[{id:'f1',position:1,is_support_phase:false},{id:'f2',position:2,is_support_phase:false}],'current_status_id.not.in.(f2)'],
] as const)('contratto URL reale conserva stati null e compone ricerca e visibilità: «%s», fasi %j',async(term,fasi,fase)=>{
 m.recordQuery=true;m.permissions.canViewCustomers=false;m.elencoFasi=[...fasi];
 const {result}=renderHook(()=>useCercaCommesse(term),{wrapper});
 await waitFor(()=>expect(result.current.data).toHaveLength(1));
 const orderUrls=m.urls.map(raw=>new URL(raw)).filter(url=>url.pathname.endsWith('/orders'));
 expect(orderUrls).toHaveLength(1);
 const params=orderUrls[0].searchParams;
 expect(params.get('company_id')).toBe('eq.company-a');
 expect(params.get('deleted_at')).toBe('is.null');
 expect(params.has('status')).toBe(false);
 expect(params.getAll('or')).toHaveLength(1);
 const predicate=params.get('or')!;
 if(term)expect(predicate).toBe(`(and(${aperti(fase)},or(${['order_code','client_name','client_company','work_address','indirizzo_lavori','description'].map(c=>`${c}.ilike.%OS360%`).join(',')})))`);
 else expect(predicate).toBe(`(${aperti(fase)})`);
 expect(m.fasi).toEqual([{azienda:'company-a',scheda:'company-a'}]);
 expect(m.urls.some(raw=>new URL(raw).pathname.endsWith('/profiles'))).toBe(false);
});


const righe = (n:number) => Array.from({length:n},(_,k)=>({id:`order-${String(k).padStart(3,"0")}`,order_code:`OS-${k}`,client_name:null as string | null,client_company:null as string | null,description:`Cantiere ${k}`,cliente:null as string | null}));
it("una pagina espone dodici righe e usa la tredicesima solo come sentinella",async()=>{
 m.rows=righe(13);const{result}=renderHook(()=>useCercaCommesse(""),{wrapper});
 await waitFor(()=>expect(result.current.data).toHaveLength(12));expect(result.current.hasNext).toBe(true);
 expect(result.current.data?.at(-1)?.id).toBe("order-011");expect(m.calls[0].range).toEqual([0,12]);
});
it.each([0,1,12])("l'ultima pagina di %s righe non promette una pagina successiva",async n=>{
 m.rows=righe(n);const{result}=renderHook(()=>useCercaCommesse(""),{wrapper});
 await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(result.current.data).toHaveLength(n);expect(result.current.hasNext).toBe(false);
});
it("la seconda pagina usa il range server corretto e non ripete la sentinella",async()=>{
 m.rows=righe(25);const{result}=renderHook(()=>useCercaCommesse("",{pagina:1}),{wrapper});
 await waitFor(()=>expect(result.current.data).toHaveLength(12));expect(m.calls[0].range).toEqual([12,24]);
 expect(result.current.data?.[0]?.id).toBe("order-012");expect(result.current.data?.at(-1)?.id).toBe("order-023");expect(result.current.hasNext).toBe(true);
});
it("cambiare pagina nasconde righe e sentinella della pagina precedente durante il caricamento",async()=>{
 m.rows=righe(13);let pagina=0;const{result,rerender}=renderHook(()=>useCercaCommesse("",{pagina}),{wrapper});
 await waitFor(()=>expect(result.current.hasNext).toBe(true));let release!:()=>void;m.hold=new Promise<void>(r=>release=r);pagina=1;rerender();
 expect(result.current.data).toBeUndefined();expect(result.current.hasNext).toBe(false);await act(async()=>release());
 await waitFor(()=>expect(result.current.data).toHaveLength(1));expect(result.current.data?.[0]?.id).toBe("order-012");expect(result.current.hasNext).toBe(false);
});
it("revoca e errore mascherano anche hasNext",async()=>{
 m.rows=righe(13);const{result,rerender}=renderHook(()=>useCercaCommesse(""),{wrapper});await waitFor(()=>expect(result.current.hasNext).toBe(true));
 m.permissions.canViewOrders=false;rerender();expect(result.current.hasNext).toBe(false);expect(result.current.data).toBeUndefined();
 m.permissions.canViewOrders=true;rerender();await waitFor(()=>expect(result.current.hasNext).toBe(true));m.failure=true;
 await act(async()=>{await result.current.refetch();});await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();expect(result.current.hasNext).toBe(false);
});
it("range inclusivo e ordine stabile sono generati dal client reale senza conteggio totale",async()=>{
 m.recordQuery=true;const{result}=renderHook(()=>useCercaCommesse("",{pagina:2}),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 const p=new URL(m.urls[0]).searchParams;expect(p.get("offset")).toBe("24");expect(p.get("limit")).toBe("13");expect(p.get("order")).toBe("created_at.desc.nullslast,id.desc");
});
it.each(["", "copertura"])("tutti i cantieri conserva deleted_at ma non il filtro degli aperti: %s",async term=>{
 m.recordQuery=true;m.permissions.canViewCustomers=false;const{result}=renderHook(()=>useCercaCommesse(term,{stato:"tutti"}),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 const p=new URL(m.urls[0]).searchParams;expect(p.get("deleted_at")).toBe("is.null");expect(p.get("or")??"").not.toContain("status.");
 if(term)expect(p.get("or")).toContain("order_code.ilike.%copertura%");else expect(p.has("or")).toBe(false);
});
it.each([
 ["2026-12-05","2026-11-05T23:00:00.000Z"],
 ["2026-07-30","2026-06-30T22:00:00.000Z"],
 ["2026-11-15","2026-10-16T22:00:00.000Z"],
 ["2026-04-15","2026-03-16T23:00:00.000Z"],
])("recenti parte dalla prima mezzanotte italiana dei trenta giorni: %s",async(today,cutoff)=>{
 m.today=today;m.recordQuery=true;const{result}=renderHook(()=>useCercaCommesse("",{recenti:true}),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(new URL(m.urls[0]).searchParams.get("created_at")).toBe(`gte.${cutoff}`);
});
it("il filtro recenti e quello stato hanno cache distinte e non lasciano risultati vecchi",async()=>{
 let recenti=false,stato:"aperti"|"tutti"="aperti";const{result,rerender}=renderHook(()=>useCercaCommesse("",{recenti,stato}),{wrapper});await waitFor(()=>expect(result.current.data).toHaveLength(1));
 recenti=true;rerender();expect(result.current.data).toBeUndefined();await waitFor(()=>expect(m.calls).toHaveLength(2));await waitFor(()=>expect(result.current.isFetching).toBe(false));
 stato="tutti";rerender();expect(result.current.data).toBeUndefined();await waitFor(()=>expect(m.calls).toHaveLength(3));
});
it("la ricerca cliente usa un embed vuoto filtrato sul tenant, senza lookup limitati o liste UUID",async()=>{
 m.recordQuery=true;const{result}=renderHook(()=>useCercaCommesse("Cliente"),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(m.urls).toHaveLength(1);const url=new URL(m.urls[0]),p=url.searchParams;expect(url.pathname.endsWith("/orders")).toBe(true);
 expect(p.get("select")).toContain("cliente_cerca:profiles!orders_customer_id_fkey()");expect(p.get("cliente_cerca.company_id")).toBe("eq.company-a");
 expect(p.get("cliente_cerca.or")).toBe("(first_name.ilike.%Cliente%,last_name.ilike.%Cliente%,business_name.ilike.%Cliente%)");
 expect(p.get("or")).toContain("cliente_cerca.not.is.null");expect(p.get("or")).not.toContain("customer_id.in");expect(p.get("limit")).toBe("13");
});
it("senza permesso clienti non costruisce neppure l'embed di ricerca",async()=>{
 m.recordQuery=true;m.permissions.canViewCustomers=false;const{result}=renderHook(()=>useCercaCommesse("Cliente"),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 const p=new URL(m.urls[0]).searchParams;expect(p.get("select")).not.toContain("cliente_cerca");expect(p.has("cliente_cerca.or")).toBe(false);expect(p.get("or")).not.toContain("cliente_cerca");
});
it.each([-1,NaN,Infinity,Number.MAX_SAFE_INTEGER])("una pagina non valida torna alla prima: %s",async pagina=>{
 const{result}=renderHook(()=>useCercaCommesse("",{pagina}),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(m.calls[0].range).toEqual([0,12]);
});
it("quote e caratteri di grammatica non alterano il predicato PostgREST",async()=>{
 m.recordQuery=true;const{result}=renderHook(()=>useCercaCommesse('A(),%"\\B'),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 const p=new URL(m.urls[0]).searchParams;expect(p.getAll("or")).toHaveLength(1);expect(p.get("or")).toContain("status.is.null");expect(p.get("or")).not.toContain('"');expect(p.get("or")).not.toContain('\\');
});

it.each(["isLoading", "loadError"] as const)("l'autorità non confermata maschera righe e pagina successiva: %s",async campo=>{
 m.rows=righe(13);const{result,rerender}=renderHook(()=>useCercaCommesse(""),{wrapper});await waitFor(()=>expect(result.current.hasNext).toBe(true));
 if(campo==="isLoading")m.permissions.isLoading=true;else m.permissions.loadError="permessi non disponibili";
 rerender();expect(result.current.data).toBeUndefined();expect(result.current.hasNext).toBe(false);await act(async()=>{await result.current.refetch();});expect(m.calls).toHaveLength(1);
});
it("una risposta tardiva della prima pagina non sostituisce la pagina corrente",async()=>{
 m.rows=righe(25);let release!:()=>void;m.hold=new Promise<void>(r=>release=r);let pagina=0;
 const{result,rerender}=renderHook(()=>useCercaCommesse("",{pagina}),{wrapper});await waitFor(()=>expect(m.calls).toHaveLength(1));
 pagina=1;m.hold=null;rerender();await waitFor(()=>expect(result.current.data?.[0]?.id).toBe("order-012"));
 await act(async()=>release());expect(result.current.data?.[0]?.id).toBe("order-012");expect(result.current.hasNext).toBe(true);
});
