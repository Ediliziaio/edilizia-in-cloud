import {useState} from 'react';
import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
const mock=vi.hoisted(()=>({revision:vi.fn(),authorized:true,reads:[] as string[]}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:'company'},user:{id:'user'}})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true})}));
vi.mock('@/lib/queryPersister',()=>({removeIdentityQueryCache:vi.fn(async()=>true)}));
vi.mock('@/hooks/use-mobile',()=>({useIsMobile:()=>false}));
vi.mock('@/hooks/campo/useNetworkStatus',()=>({useNetworkStatus:()=>true}));
vi.mock('@/hooks/useVociImpostazioni',()=>({useVociImpostazioni:()=>({voci:[] as any[]})}));
vi.mock('@/modules/gare-appalti/useGarePilot',()=>({useGarePilot:()=>({role:null as null})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(_table:string)=>{const q={select:()=>q,eq:()=>q,abortSignal:()=>q,order:()=>q,maybeSingle:mock.revision,then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:[] as any[],error:null as null}).then(resolve)};return q;},rpc:vi.fn(),functions:{invoke:vi.fn(async()=>({data:{results:[] as any[],entity_results:[] as any[]},error:null as null}))},channel:()=>{const q={on:()=>q,subscribe:()=>q};return q;},removeChannel:vi.fn()}}));
vi.mock('@/hooks/useGlobalSearch',async()=>{const {useQuery}=await import('@tanstack/react-query');return{useGlobalSearch:(query:string,companyId:string)=>useQuery({queryKey:['global-search',companyId,query],enabled:query.length>=2,queryFn:async()=>{mock.reads.push('search');return mock.authorized?[{id:'quote',type:'quote',title:'Private showroom proposal',subtitle:'Private client',url:'/azienda/marketing/preventivi/quote',icon:'Package'}]:[] as any[];}})}});
vi.mock('@/hooks/useNotifications',async()=>{const {useQuery}=await import('@tanstack/react-query');return{useNotifications:(enabled:boolean)=>{const query=useQuery({queryKey:['notifications','user'],enabled,queryFn:async()=>{mock.reads.push('notification');return mock.authorized?[{id:'private',type:'generic',title:'Private showroom notification',message:'Private client',created_at:'2026-12-01T10:00:00Z',is_read:false,action_url:'/azienda/marketing/opportunita?opp=private'}]:[] as any[];}});return{notifications:query.data??[] as any[],unreadCount:(query.data??[] as any[]).length,unreadMessagesCount:0,isLoading:query.isPending,isError:false,isRefreshing:false,isMarkingAll:false,markAsRead:vi.fn(),markAllAsRead:vi.fn(),dismiss:vi.fn(),refresh:query.refetch};}}});
import {CommercialAccessBoundary} from '@/components/commercial/CommercialAccessBoundary';
import {NotificationsBellPopover} from '@/components/notifications/NotificationsBellPopover';
import {CommandPalette} from '@/components/CommandPalette';
beforeEach(()=>{vi.stubGlobal('ResizeObserver',class{observe(){} unobserve(){} disconnect(){}});Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});});
afterEach(async () => {
  cleanup();
  // Radix ripristina il focus con setTimeout(0). Lascia che l’evento venga
  // emesso prima che Vitest chiuda il DOM di questa suite.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  vi.unstubAllGlobals();
  mock.revision.mockReset();
  mock.authorized = true;
  mock.reads = [];
});
function HeaderFrame(){const [searchOpen,setSearchOpen]=useState(false);return <><header><NotificationsBellPopover/><button onClick={()=>setSearchOpen(true)}>Open global search</button></header><main>Company page</main><CommandPalette open={searchOpen} onOpenChange={setSearchOpen}/></>;}
describe('Header surfaces inside the company authorization epoch',()=>{it.each(['notification','search'] as const)('conceals stalled %s portals, preserves unchanged state and removes revoked private content',async(surface)=>{
 mock.revision.mockResolvedValue({data:{revision:1},error:null as null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/ordini/private']}><CommercialAccessBoundary><HeaderFrame/></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>);await screen.findByText('Company page');
 const open=async()=>{if(surface==='notification'){fireEvent.click(await screen.findByRole('button',{name:/^Notifiche/}));}else{fireEvent.click(screen.getByRole('button',{name:'Open global search'}));fireEvent.change(await screen.findByRole('combobox'),{target:{value:'Private'}});}};
 await open();const text=surface==='notification'?'Private showroom notification':'Private showroom proposal';const privateNode=await screen.findByText(text);expect(privateNode.closest('[data-commercial-portal]')).not.toBeNull();
 let finish:((value:unknown)=>void)|undefined;mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));fireEvent.focus(window);await waitFor(()=>expect(privateNode).not.toBeVisible(),{timeout:3000});expect(privateNode.closest('[aria-hidden="true"]')).not.toBeNull();expect((privateNode.closest('[data-commercial-portal]') as HTMLElement).inert).toBe(true);finish!({data:{revision:1},error:null as null});await waitFor(()=>expect(privateNode).toBeVisible());
 const before=mock.reads.filter(value=>value===surface).length;mock.authorized=false;mock.revision.mockResolvedValue({data:{revision:2},error:null as null});fireEvent.focus(window);await waitFor(()=>expect(screen.queryByText(text)).toBeNull());await screen.findByText('Company page');await open();await waitFor(()=>expect(mock.reads.filter(value=>value===surface).length).toBeGreaterThan(before));expect(screen.queryByText(text)).toBeNull();
});});
