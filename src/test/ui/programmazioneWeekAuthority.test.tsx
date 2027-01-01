import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {salvaBozza,useGiornatePreparate} from '@/hooks/useProgrammazioneGiornata';
import type {Giornata} from '@/lib/programmazione/giornata';
const C='d2000000-0000-4000-a000-000000000002',DAY='2026-12-04';
const m=vi.hoisted(()=>({auth:{user:{id:'actor-a'},effectiveCompany:{id:'d2000000-0000-4000-a000-000000000002'},role:'company_admin',viewAsUserId:null as string|null,viewAsRole:null as string | null},permissions:{canViewOrders:true,isAdmin:true,canEditOrders:true,isLoading:false,loadError:null as string|null,solaLettura:false},calls:[] as {signal?:AbortSignal;company?:string}[],failure:false,hold:null as Promise<void>|null}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>m.auth}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>m.permissions}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=>m.auth.effectiveCompany.id}));
vi.mock('@/lib/programmazione/disponibilita',()=>({programmazioneAssente:()=>false,funzioneMancante:()=>false,segnaProgrammazioneAssente:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:()=>{let signal:AbortSignal|undefined,company:string|undefined;const b={setHeader:(_k:string,v:string)=>{company=v;return b;},abortSignal:(s:AbortSignal)=>{signal=s;return b;},then:async(ok:(v:unknown)=>unknown)=>{m.calls.push({signal,company});if(m.hold)await m.hold;return ok({data:{esiste:true,completa:true,versione:1,interventi:[{id:'secret-intervention',tipo:'altro',orderId:null,codice:null,titolo:'Cantiere noto al precedente profilo',indirizzo:null,faseId:null,inizio:null,fine:null,persone:[],mezzi:[],capoId:null,note:null}]},error:m.failure?{code:'42501',message:'Accesso revocato'}:null});}};return b;}}}));
let client:QueryClient;
function wrapper({children}:{children:React.ReactNode}){return <QueryClientProvider client={client}>{children}</QueryClientProvider>;}
beforeEach(()=>{client=new QueryClient({defaultOptions:{queries:{retry:false}}});m.auth.user.id='actor-a';m.auth.viewAsUserId=null;m.auth.effectiveCompany.id=C;Object.assign(m.permissions,{canViewOrders:true,isAdmin:true,canEditOrders:true,isLoading:false,loadError:null,solaLettura:false});m.calls=[];m.failure=false;m.hold=null;localStorage.clear();});
afterEach(()=>{cleanup();client.clear();localStorage.clear();});
it('settimana: cambio view-as non espone il precedente programma della stessa azienda',async()=>{const{result,rerender}=renderHook(()=>useGiornatePreparate(C,[DAY],true),{wrapper});await waitFor(()=>expect(result.current[0].giornata?.interventi).toHaveLength(1));m.auth.viewAsUserId='actor-b';rerender();expect(result.current[0].giornata).toBeNull();await waitFor(()=>expect(m.calls).toHaveLength(2));});
it('settimana: revoca dinamica nasconde programma e versione precedenti',async()=>{const{result,rerender}=renderHook(()=>useGiornatePreparate(C,[DAY],true),{wrapper});await waitFor(()=>expect(result.current[0].giornata?.interventi).toHaveLength(1));m.permissions.canViewOrders=false;rerender();expect(result.current[0].giornata).toBeNull();expect(result.current[0].versione).toBe(0);expect(m.calls).toHaveLength(1);});
it('settimana: errore di rinnovo non recupera il vecchio DTO',async()=>{const{result}=renderHook(()=>useGiornatePreparate(C,[DAY],true),{wrapper});await waitFor(()=>expect(result.current[0].giornata?.interventi).toHaveLength(1));m.failure=true;await act(async()=>{await client.invalidateQueries({queryKey:['programmazione','preparata']});});await waitFor(()=>expect(result.current[0].errore).toBeTruthy());expect(result.current[0].giornata).toBeNull();expect(result.current[0].versione).toBe(0);});
it('settimana: risposta tardiva non riappare dopo revoca e cambio attore',async()=>{let release!:()=>void;m.hold=new Promise<void>(r=>release=r);const{result,rerender}=renderHook(()=>useGiornatePreparate(C,[DAY],true),{wrapper});await waitFor(()=>expect(m.calls).toHaveLength(1));m.auth.user.id='actor-b';m.permissions.canViewOrders=false;rerender();await act(async()=>release());await waitFor(()=>expect(result.current[0].caricamento).toBe(false));expect(result.current[0].giornata).toBeNull();});
it('settimana: native reader usa header azienda e AbortSignal',async()=>{const{result}=renderHook(()=>useGiornatePreparate(C,[DAY],true),{wrapper});await waitFor(()=>expect(result.current[0].giornata?.interventi).toHaveLength(1));expect(m.calls.every(c=>c.company===C&&c.signal instanceof AbortSignal)).toBe(true);});
it('settimana: permesso negato non legge neppure una bozza locale del tenant',async()=>{salvaBozza(C,{giorno:DAY,interventi:[{id:'local',tipo:'altro',orderId:null,codice:null,titolo:'Bozza riservata',indirizzo:null,faseId:null,inizio:null,fine:null,persone:[],mezzi:[],capoId:null,note:null}]} as Giornata);m.permissions.canViewOrders=false;const{result}=renderHook(()=>useGiornatePreparate(C,[DAY],false),{wrapper});await waitFor(()=>expect(result.current[0].caricamento).toBe(false));expect(result.current[0].giornata).toBeNull();expect(m.calls).toHaveLength(0);});

it("durante il rinnovo la settimana resta visibile ma le operazioni attendono la conferma", async () => {
  const { result, rerender } = renderHook(() => ({
    vista: useGiornatePreparate(C, [DAY], true, false, "vista")[0],
    verifica: useGiornatePreparate(C, [DAY], true)[0],
  }), { wrapper });
  await waitFor(() => expect(result.current.vista.giornata?.interventi).toHaveLength(1));
  let release!: () => void;
  m.hold = new Promise<void>(resolve => { release = resolve; });
  const rinnovo = client.invalidateQueries({ queryKey: ["programmazione", "preparata"] });
  await waitFor(() => expect(result.current.verifica.caricamento).toBe(true));
  expect(result.current.verifica.giornata).toBeNull();
  expect(result.current.vista.caricamento).toBe(false);
  expect(result.current.vista.giornata?.interventi).toHaveLength(1);
  m.permissions.canViewOrders = false;
  rerender();
  expect(result.current.vista.giornata).toBeNull();
  await act(async () => { release(); await rinnovo; });
  expect(result.current.vista.giornata).toBeNull();
});
