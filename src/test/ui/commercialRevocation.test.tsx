import {useState} from 'react';
import {it,expect,vi,afterEach} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';
const mock=vi.hoisted(()=>({revision:vi.fn(),rpc:vi.fn(),advanced:true,disk:vi.fn(async()=>true),userId:'user',companyId:'company',change:undefined as undefined|((payload:{new:unknown})=>void),status:undefined as undefined|((status:string)=>void)}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:mock.companyId},user:{id:mock.userId}})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>mock.advanced})}));
vi.mock('@/lib/queryPersister',()=>({removeIdentityQueryCache:mock.disk}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({select:()=>({eq:()=>({abortSignal:()=>({maybeSingle:mock.revision})})})}),rpc:mock.rpc,channel:()=>{const channel={on:(_event:unknown,_filter:unknown,fn:(payload:{new:unknown})=>void)=>{mock.change=fn;return channel;},subscribe:(fn:(status:string)=>void)=>{mock.status=fn;return channel;}};return channel;},removeChannel:vi.fn()}}));
import {CommercialAccessBoundary} from '@/components/commercial/CommercialAccessBoundary';
afterEach(()=>{cleanup();try{window.localStorage.clear();}catch{/* jsdom senza storage */}mock.revision.mockReset();mock.status=undefined;mock.change=undefined;mock.userId='user';mock.companyId='company';mock.disk.mockReset().mockResolvedValue(true);mock.rpc.mockReset();mock.advanced=true;});
function Child(){const [selected,setSelected]=useState(false);const [draft,setDraft]=useState('');return <><input aria-label="Bozza" value={draft} onChange={event=>setDraft(event.target.value)}/><button onClick={()=>setSelected(true)}>{selected?'Scheda privata aperta':'Nessuna selezione'}</button></>;}
it('keeps the authorized page visible and locks it only when a focus check stalls, preserves unchanged drafts and discards state on changed permissions or network failure',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/marketing/opportunita']}><CommercialAccessBoundary><Child/></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>);
 await screen.findByRole('button',{name:'Nessuna selezione'});client.setQueryData(['marketing-opportunities','company'],[{id:'secret'}]);client.setQueryData(['warehouse-stock'],[{id:'public'}]);fireEvent.click(screen.getByRole('button',{name:'Nessuna selezione'}));fireEvent.change(screen.getByRole('textbox',{name:'Bozza'}),{target:{value:'Bozza riservata'}});await waitFor(()=>expect(mock.status).toBeDefined());
 let resolveRevision:((value:unknown)=>void)|undefined;mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{resolveRevision=resolve;}));fireEvent.blur(window);fireEvent.focus(window);
 expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).toBeNull();await waitFor(()=>expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).not.toBeNull(),{timeout:3000});expect(screen.getByLabelText('Bozza')).toBeVisible();expect((screen.getByLabelText('Bozza').closest('[aria-busy="true"]') as HTMLElement).inert).toBe(true);expect(screen.queryByRole('status')).toBeNull();
 resolveRevision!({data:{revision:1},error:null});await screen.findByRole('button',{name:'Scheda privata aperta'});expect(screen.getByRole('textbox',{name:'Bozza'})).toHaveValue('Bozza riservata');expect(client.getQueryData(['marketing-opportunities','company'])).toEqual([{id:'secret'}]);
 mock.revision.mockResolvedValue({data:{revision:2},error:null});fireEvent.focus(window);await screen.findByRole('button',{name:'Nessuna selezione'});expect(screen.getByRole('textbox',{name:'Bozza'})).toHaveValue('');expect(client.getQueryData(['marketing-opportunities','company'])).toBeUndefined();expect(client.getQueryData(['warehouse-stock'])).toBeUndefined();
 fireEvent.change(screen.getByRole('textbox',{name:'Bozza'}),{target:{value:'Altra bozza'}});client.setQueryData(['marketing-opportunities','company'],[{id:'new-private'}]);mock.revision.mockResolvedValue({data:null,error:{code:'NETWORK',message:'offline'}});fireEvent.focus(window);await screen.findByRole('alert');expect(screen.queryByRole('textbox',{name:'Bozza'})).toBeNull();await waitFor(()=>expect(client.getQueryData(['marketing-opportunities','company'])).toBeUndefined());
 mock.revision.mockResolvedValue({data:{revision:3},error:null});fireEvent.click(screen.getByRole('button',{name:'Riprova'}));await screen.findByRole('button',{name:'Nessuna selezione'});expect(screen.getByRole('textbox',{name:'Bozza'})).toHaveValue('');
});

const descendantKeys=[['quote-lines','private-quote'],['orders','detail','private-order'],['survey-media','private-survey'],['oes-sections','private-order']] as const;
function DescendantModule(){const [draft,setDraft]=useState('');const options=(queryKey:readonly string[])=>({queryKey,queryFn:async():Promise<string|null>=>null,staleTime:Infinity});const queries=[useQuery(options(descendantKeys[0])),useQuery(options(descendantKeys[1])),useQuery(options(descendantKeys[2])),useQuery(options(descendantKeys[3]))];return <><input aria-label="Bozza commessa" value={draft} onChange={event=>setDraft(event.target.value)}/>{queries.map((query,index)=><p key={index}>{query.data}</p>)}</>;}
it('revokes active quote lines, order detail, survey and nested commessa caches on a nonmarketing company route',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/commesse/private-order']}><CommercialAccessBoundary><DescendantModule/></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>);
 await screen.findByRole('textbox',{name:'Bozza commessa'});await waitFor(()=>expect(client.isFetching({predicate:query=>query.queryKey[0]!=='commercial-revision-schema'})).toBe(0));act(()=>{for(const [index,key] of descendantKeys.entries())client.setQueryData(key,`Private descendant ${index}`);client.setQueryData(['warehouse-stock'],{unrelated:'also purged'});});
 for(let index=0;index<descendantKeys.length;index++)await screen.findByText(`Private descendant ${index}`);fireEvent.change(screen.getByRole('textbox',{name:'Bozza commessa'}),{target:{value:'Private order draft'}});await waitFor(()=>expect(mock.status).toBeDefined());
 let resolveRevision:((value:unknown)=>void)|undefined;mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{resolveRevision=resolve;}));fireEvent.focus(window);await waitFor(()=>expect(screen.getByLabelText('Bozza commessa').closest('[aria-busy="true"]')).not.toBeNull(),{timeout:3000});expect(screen.getByLabelText('Bozza commessa')).toBeVisible();for(let index=0;index<descendantKeys.length;index++)expect(screen.getByText(`Private descendant ${index}`)).toBeVisible();mock.revision.mockResolvedValue({data:{revision:2},error:null});resolveRevision!({data:{revision:2},error:null});
 await waitFor(()=>{expect(screen.getByRole('textbox',{name:'Bozza commessa'})).toHaveValue('');for(let index=0;index<descendantKeys.length;index++){expect(screen.queryByText(`Private descendant ${index}`)).toBeNull();expect(client.getQueryData(descendantKeys[index])).not.toBe(`Private descendant ${index}`);}});expect(client.getQueryData(['warehouse-stock'])).toBeUndefined();
});

function UnknownCachedModule({seen}:{seen:(string|undefined|null)[]}){const query=useQuery({queryKey:['unrecognized-new-key'],queryFn:async():Promise<string|null>=>null,staleTime:Infinity});seen.push(query.data);return <p>{query.data??'Fresh authorized module'}</p>;}
function wrap(client:QueryClient,child:React.ReactNode){return <QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/commesse/private-order']}><CommercialAccessBoundary>{child}</CommercialAccessBoundary></MemoryRouter></QueryClientProvider>;}
it('removes unknown prehydrated private keys before the first protected render at a nonzero revision',async()=>{
 mock.revision.mockResolvedValue({data:{revision:7},error:null});let finishDisk:(()=>void)|undefined;mock.disk.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finishDisk=()=>resolve(true);}));const client=new QueryClient({defaultOptions:{queries:{retry:false}}});client.setQueryData(['unrecognized-new-key'],'Stale private snapshot');const seen:(string|null|undefined)[]=[];render(wrap(client,<UnknownCachedModule seen={seen}/>));await waitFor(()=>expect(mock.disk).toHaveBeenCalledWith('user'));expect(seen).toEqual([]);expect(screen.queryByText('Stale private snapshot')).toBeNull();expect(screen.getByRole('status')).toBeInTheDocument();finishDisk!();await screen.findByText('Fresh authorized module');expect(seen).not.toContain('Stale private snapshot');expect(client.getQueryData(['unrecognized-new-key'])).not.toBe('Stale private snapshot');
});
it('ricarica la pagina senza rifare la purga quando la revisione non e cambiata',async()=>{
 mock.revision.mockResolvedValue({data:{revision:7},error:null});const primo=new QueryClient({defaultOptions:{queries:{retry:false}}});const visti:(string|null|undefined)[]=[];
 render(wrap(primo,<UnknownCachedModule seen={visti}/>));await waitFor(()=>expect(mock.disk).toHaveBeenCalledTimes(1));await screen.findByText('Fresh authorized module');
 // Ricarica della pagina: client nuovo e ref azzerato, ma stessa identita e stessa revisione.
 cleanup();mock.disk.mockClear();const secondo=new QueryClient({defaultOptions:{queries:{retry:false}}});secondo.setQueryData(['unrecognized-new-key'],'Dati gia autorizzati');
 render(wrap(secondo,<UnknownCachedModule seen={visti}/>));await screen.findByText('Dati gia autorizzati');
 expect(mock.disk).not.toHaveBeenCalled();expect(secondo.getQueryData(['unrecognized-new-key'])).toBe('Dati gia autorizzati');
});
it('does not purge ordinary revision-zero data on first load',async()=>{
 mock.revision.mockResolvedValue({data:{revision:0},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});client.setQueryData(['unrecognized-new-key'],'Legacy offline catalog');const seen:(string|null|undefined)[]=[];render(wrap(client,<UnknownCachedModule seen={seen}/>));await screen.findByText('Legacy offline catalog');expect(mock.disk).not.toHaveBeenCalled();expect(client.getQueryData(['unrecognized-new-key'])).toBe('Legacy offline catalog');
});
it('clears cached descendants when the user changes within the same company and revision',async()=>{
 mock.revision.mockResolvedValue({data:{revision:4},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const seen:(string|null|undefined)[]=[];const view=render(wrap(client,<UnknownCachedModule seen={seen}/>));await screen.findByText('Fresh authorized module');act(()=>client.setQueryData(['unrecognized-new-key'],'First user private data'));await screen.findByText('First user private data');const readsBefore=seen.length;mock.userId='second-user';view.rerender(wrap(client,<UnknownCachedModule seen={seen}/>));await screen.findByText('Fresh authorized module');expect(mock.disk).toHaveBeenCalledWith('second-user');expect(seen.slice(readsBefore)).not.toContain('First user private data');expect(client.getQueryData(['unrecognized-new-key'])).not.toBe('First user private data');
});
it('ignores a previous user revision request that resolves after an account switch',async()=>{
 let finishOld:((value:unknown)=>void)|undefined;mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;})).mockResolvedValue({data:{revision:4},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const seen:(string|null|undefined)[]=[];const view=render(wrap(client,<UnknownCachedModule seen={seen}/>));await waitFor(()=>expect(finishOld).toBeDefined());mock.userId='second-user';view.rerender(wrap(client,<UnknownCachedModule seen={seen}/>));await screen.findByText('Fresh authorized module');act(()=>client.setQueryData(['unrecognized-new-key'],'Second user fresh data'));await screen.findByText('Second user fresh data');finishOld!({data:{revision:99},error:null});await waitFor(()=>expect(client.getQueryState(['commercial-revision-schema','company','user',true])?.fetchStatus).not.toBe('fetching'));expect(client.getQueryData(['unrecognized-new-key'])).toBe('Second user fresh data');expect(mock.disk).toHaveBeenCalledTimes(1);expect(mock.disk).toHaveBeenCalledWith('second-user');
});

it('preserves existing legacy behavior only when the epoch table is absent and the server feature is disabled',async()=>{
 mock.advanced=false;mock.revision.mockResolvedValue({data:null,error:{code:'42P01'}});mock.rpc.mockResolvedValue({data:[{feature_key:'crm_advanced_access',is_enabled:false}],error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});client.setQueryData(['unrecognized-new-key'],'Legacy offline catalog');const seen:(string|null|undefined)[]=[];render(wrap(client,<UnknownCachedModule seen={seen}/>));await screen.findByText('Legacy offline catalog');expect(mock.disk).not.toHaveBeenCalled();expect(mock.rpc).toHaveBeenCalledWith('resolve_company_features',{p_company_id:'company'});
});

const scoped=(revision:number,affectedUser='other-user',affectedRevision=revision)=>({company_id:'company',revision,affected_user_id:affectedUser,affected_revision:affectedRevision});
async function openDraft(client:QueryClient){
 render(wrap(client,<Child/>));await screen.findByRole('button',{name:'Nessuna selezione'});await waitFor(()=>expect(mock.change).toBeDefined());
 fireEvent.change(screen.getByRole('textbox',{name:'Bozza'}),{target:{value:'Bozza mantenuta'}});fireEvent.click(screen.getByRole('button',{name:'Nessuna selezione'}));client.setQueryData(['private-descendant'],{id:'secret'});
}
it.each(['realtime','focus'] as const)('retains the page, draft and disk marker after a contiguous other-user staff update via %s',async(source)=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);
 let finish!:(value:unknown)=>void;mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 act(()=>{if(source==='realtime')mock.change!({new:scoped(2)});else fireEvent.focus(window);});
 await waitFor(()=>expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).not.toBeNull(),{timeout:source==='focus'?3000:1000});expect(screen.getByLabelText('Bozza')).toBeVisible();expect(screen.queryByRole('status')).toBeNull();
 finish({data:scoped(2),error:null});await waitFor(()=>expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).toBeNull());
 expect(screen.getByRole('textbox',{name:'Bozza'})).toHaveValue('Bozza mantenuta');expect(screen.getByRole('button',{name:'Scheda privata aperta'})).toBeInTheDocument();expect(client.getQueryData(['private-descendant'])).toEqual({id:'secret'});expect(mock.disk).toHaveBeenCalledTimes(1);expect(window.localStorage.getItem('eic-commercial-purga-v2')).toBe('user:company:2');
 // A delayed duplicate after a polling/focus verification cannot remount the page.
 mock.revision.mockResolvedValue({data:scoped(2),error:null});act(()=>mock.change!({new:scoped(2)}));await waitFor(()=>expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).toBeNull());expect(screen.getByLabelText('Bozza')).toHaveValue('Bozza mantenuta');expect(mock.disk).toHaveBeenCalledTimes(1);
});
it.each([
 ['own actor',1,scoped(2,'user')],
 ['global writer leaves stale scope',2,scoped(3,'other-user',2)],
 ['two missed revisions',1,scoped(3)],
 ['scope metadata absent',1,{company_id:'company',revision:2}],
] as const)('purges on %s and removes active private drafts',async(_name,initial,row)=>{
 mock.revision.mockResolvedValue({data:{revision:initial},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);mock.revision.mockResolvedValue({data:row,error:null});
 act(()=>mock.change!({new:row}));await screen.findByRole('button',{name:'Nessuna selezione'});expect(screen.getByLabelText('Bozza')).toHaveValue('');expect(client.getQueryData(['private-descendant'])).toBeUndefined();expect(mock.disk).toHaveBeenCalledTimes(2);
});
it('does not trust another-user realtime scope if server confirmation is an own-user change',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);mock.revision.mockResolvedValue({data:scoped(2,'user'),error:null});act(()=>mock.change!({new:scoped(2)}));await screen.findByRole('button',{name:'Nessuna selezione'});expect(screen.getByLabelText('Bozza')).toHaveValue('');expect(client.getQueryData(['private-descendant'])).toBeUndefined();
});
it('closes on an own-user realtime change during another-user verification and ignores the older snapshot',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);
 let finishOther!:(value:unknown)=>void;let finishOwn!:(value:unknown)=>void;
 mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{finishOther=resolve;})).mockImplementationOnce(()=>new Promise(resolve=>{finishOwn=resolve;})).mockResolvedValue({data:scoped(3,'user'),error:null});
 act(()=>mock.change!({new:scoped(2)}));await waitFor(()=>expect(finishOther).toBeDefined());act(()=>mock.change!({new:scoped(3,'user')}));await waitFor(()=>expect(finishOwn).toBeDefined());expect(screen.queryByLabelText('Bozza')).toBeNull();
 await act(async()=>finishOther({data:scoped(2),error:null}));expect(screen.queryByLabelText('Bozza')).toBeNull();expect(screen.getByRole('status')).toBeInTheDocument();
 finishOwn({data:scoped(3,'user'),error:null});await screen.findByRole('button',{name:'Nessuna selezione'});expect(screen.getByLabelText('Bozza')).toHaveValue('');expect(client.getQueryData(['private-descendant'])).toBeUndefined();expect(window.localStorage.getItem('eic-commercial-purga-v2')).toBe('user:company:3');
});
it('does not certify persistent storage after a scoped update if the initial disk purge failed',async()=>{
 mock.disk.mockResolvedValue(false);mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);mock.revision.mockResolvedValue({data:scoped(2),error:null});act(()=>mock.change!({new:scoped(2)}));await waitFor(()=>expect(screen.getByLabelText('Bozza').closest('[aria-busy="true"]')).toBeNull());expect(screen.getByLabelText('Bozza')).toHaveValue('Bozza mantenuta');expect(window.localStorage.getItem('eic-commercial-purga-v2')).toBeNull();
});
it('closes if another-user realtime scope cannot be confirmed by the server',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);mock.revision.mockResolvedValue({data:null,error:{code:'NETWORK'}});act(()=>mock.change!({new:scoped(2)}));await screen.findByRole('alert');expect(screen.queryByLabelText('Bozza')).toBeNull();await waitFor(()=>expect(client.getQueryData(['private-descendant'])).toBeUndefined());
});

it('keeps an active purge closed until a snapshot started after every newer realtime event',async()=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});await openDraft(client);
 let finishFirst!:(value:unknown)=>void;let finishLatest!:(value:unknown)=>void;
 mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{finishFirst=resolve;})).mockImplementationOnce(()=>new Promise(resolve=>{finishLatest=resolve;})).mockResolvedValue({data:scoped(3,'user'),error:null});
 act(()=>mock.change!({new:scoped(2,'user')}));await waitFor(()=>expect(finishFirst).toBeDefined());act(()=>mock.change!({new:scoped(3,'user')}));
 await act(async()=>finishFirst({data:scoped(2,'user'),error:null}));await waitFor(()=>expect(finishLatest).toBeDefined());expect(screen.queryByLabelText('Bozza')).toBeNull();
 finishLatest({data:scoped(3,'user'),error:null});await screen.findByRole('button',{name:'Nessuna selezione'});expect(window.localStorage.getItem('eic-commercial-purga-v2')).toBe('user:company:3');
});
