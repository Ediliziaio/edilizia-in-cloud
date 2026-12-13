import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useState} from 'react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
type Pending={signal:AbortSignal|undefined;aborted:boolean;done:boolean;respond:(revision:number,status?:number)=>void};
const mock=vi.hoisted(()=>({userId:'user',companyId:'company',pending:[] as Pending[],change:undefined as undefined|((payload:{new:unknown})=>void),disk:vi.fn(async()=>true)}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:mock.userId},effectiveCompany:{id:mock.companyId}})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true})}));
vi.mock('@/lib/queryPersister',()=>({removeIdentityQueryCache:mock.disk}));
vi.mock('@/integrations/supabase/client',async()=>{
 const {createClient}=await import('@supabase/supabase-js');
 // Real PostgREST builder/auth fetch pipeline; no HTTP leaves this test.
 const client=createClient('http://127.0.0.1:54321','test-publishable-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(input,init)=>{
  expect(String(input)).toContain('/rest/v1/commercial_access_revisions');
  return new Promise<Response>((resolve,reject)=>{
   const signal=init?.signal??undefined;
   const abort=()=>{request.aborted=true;request.done=true;reject(new DOMException('Aborted actual transport','AbortError'));};
   const request:Pending={signal,aborted:false,done:false,respond:(revision,status=200)=>{
    if(request.done)return;request.done=true;signal?.removeEventListener('abort',abort);
    resolve(new Response(JSON.stringify(status===200?[{company_id:mock.companyId,revision}]:{code:'42501',message:'Permission verification failed'}),{status,headers:{'content-type':'application/json'}}));
   }};
   mock.pending.push(request);if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  });
 }}});
 const channel={on:(_event:unknown,_filter:unknown,listener:(payload:{new:unknown})=>void)=>{mock.change=listener;return channel;},subscribe:()=>channel};
 return{supabase:{from:client.from.bind(client),rpc:client.rpc.bind(client),channel:()=>channel,removeChannel:vi.fn(async()=>{})}};
});
import {CommercialAccessBoundary} from '@/components/commercial/CommercialAccessBoundary';
const clients:QueryClient[]=[];
afterEach(async()=>{cleanup();for(const client of clients.splice(0))client.clear();await new Promise(resolve=>setTimeout(resolve,0));window.localStorage.clear();mock.pending=[];mock.change=undefined;mock.userId='user';mock.companyId='company';mock.disk.mockClear();});
function Draft(){const [value,setValue]=useState('');return <input aria-label="Private draft" value={value} onChange={event=>setValue(event.target.value)}/>;}
function setup(){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});clients.push(client);const wrap=()=> <QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/ordini']}><CommercialAccessBoundary><Draft/></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>;const view=render(wrap());return{client,view,wrap};}
async function request(index:number){await waitFor(()=>expect(mock.pending.length).toBeGreaterThan(index));return mock.pending[index];}
it('aborts the real SDK GET transport when identity changes before its response',async()=>{
 const {view,wrap}=setup();const old=await request(0);expect(old.signal).toBeDefined();mock.userId='second-user';view.rerender(wrap());
 await waitFor(()=>expect(old.aborted).toBe(true));const current=await request(1);expect(current.signal?.aborted).toBe(false);act(()=>current.respond(4));await screen.findByLabelText('Private draft');expect(mock.disk).toHaveBeenLastCalledWith('second-user');
});
it('aborts the real pending GET on a real revocation, then verifies freshly before reopening',async()=>{
 const {client}=setup();const first=await request(0);act(()=>first.respond(1));await screen.findByLabelText('Private draft');fireEvent.change(screen.getByLabelText('Private draft'),{target:{value:'Private old draft'}});client.setQueryData(['unknown-private-descendant'],'old secret');
 fireEvent.focus(window);const pending=await request(1);expect(pending.done).toBe(false);
 act(()=>mock.change!({new:{company_id:'company',revision:2,affected_user_id:'user',affected_revision:2}}));await waitFor(()=>expect(pending.aborted).toBe(true));expect(screen.queryByLabelText('Private draft')).toBeNull();
 const fresh=await request(2);act(()=>fresh.respond(2));await screen.findByLabelText('Private draft');expect(screen.getByLabelText('Private draft')).toHaveValue('');expect(client.getQueryData(['unknown-private-descendant'])).toBeUndefined();
});
it('keeps errors fail closed and recovers after focus/retry with a fresh real SDK request',async()=>{
 setup();const first=await request(0);act(()=>first.respond(1));await screen.findByLabelText('Private draft');fireEvent.change(screen.getByLabelText('Private draft'),{target:{value:'Private old draft'}});
 fireEvent.focus(window);const failed=await request(1);act(()=>failed.respond(0,403));const verification=await request(2);act(()=>verification.respond(0,403));await screen.findByRole('alert');expect(screen.queryByLabelText('Private draft')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Riprova'}));const fresh=await request(3);fireEvent.focus(window);expect(screen.queryByLabelText('Private draft')).toBeNull();expect(fresh.signal).toBeDefined();act(()=>fresh.respond(1));await screen.findByLabelText('Private draft');expect(screen.getByLabelText('Private draft')).toHaveValue('');expect(screen.queryByRole('alert')).toBeNull();
});
it('reopens after a successful automatic revision read following a failed recovery',async()=>{
 const {client}=setup();const first=await request(0);act(()=>first.respond(1));await screen.findByLabelText('Private draft');
 fireEvent.change(screen.getByLabelText('Private draft'),{target:{value:'Old private draft'}});
 fireEvent.focus(window);const failed=await request(1);act(()=>failed.respond(0,403));
 const verification=await request(2);act(()=>verification.respond(0,403));await screen.findByRole('alert');
 expect(screen.queryByLabelText('Private draft')).toBeNull();
 // The same query used by the 30-second refresh succeeds without a manual button.
 let refreshed!:Promise<unknown>;
 act(()=>{refreshed=client.refetchQueries({queryKey:['commercial-revision-schema']});});
 const fresh=await request(3);act(()=>fresh.respond(1));await act(async()=>{await refreshed;});
 expect(await screen.findByLabelText('Private draft')).toHaveValue('');
 expect(screen.queryByRole('alert')).toBeNull();
});
it('does not reopen an automatic recovery while a newer revocation is purging',async()=>{
 const {client}=setup();const first=await request(0);act(()=>first.respond(1));await screen.findByLabelText('Private draft');
 fireEvent.focus(window);const failed=await request(1);act(()=>failed.respond(0,403));
 const verification=await request(2);act(()=>verification.respond(0,403));await screen.findByRole('alert');
 act(()=>{void client.refetchQueries({queryKey:['commercial-revision-schema']});});
 const recovery=await request(3);
 let finish!: (ok:boolean)=>void;mock.disk.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
 act(()=>mock.change!({new:{company_id:'company',revision:2,affected_user_id:'user',affected_revision:2}}));
 await waitFor(()=>expect(recovery.aborted).toBe(true));act(()=>recovery.respond(1));
 expect(screen.queryByLabelText('Private draft')).toBeNull();
 act(()=>finish(true));const fresh=await request(4);expect(screen.queryByLabelText('Private draft')).toBeNull();
 act(()=>fresh.respond(2));await screen.findByLabelText('Private draft');
});
