import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
const fake=vi.hoisted(()=>({revision:vi.fn(),disk:vi.fn(async()=>true)}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:'company'},user:{id:'user'}})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true})}));
vi.mock('@/lib/queryPersister',()=>({removeIdentityQueryCache:fake.disk}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({select:()=>({eq:()=>({abortSignal:()=>({maybeSingle:fake.revision})})})}),channel:()=>{const channel={on:()=>channel,subscribe:()=>channel};return channel;},removeChannel:vi.fn()}}));
import {CommercialAccessBoundary} from '@/components/commercial/CommercialAccessBoundary';
const marker=()=>window.localStorage.getItem('eic-commercial-purga-v2');
afterEach(()=>{cleanup();window.localStorage.clear();fake.revision.mockReset();fake.disk.mockReset().mockResolvedValue(true);});
function mount(){
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/']}><CommercialAccessBoundary><p>Pagina autorizzata</p></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>);
}
it('non accetta il vecchio marker ottimistico e attende la cancellazione iniziale',async()=>{
 window.localStorage.setItem('eic-commercial-purga','user:company:1');
 fake.revision.mockResolvedValue({data:{revision:1},error:null});
 let finish!:(ok:boolean)=>void;fake.disk.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
 mount();await waitFor(()=>expect(fake.disk).toHaveBeenCalledOnce());
 expect(marker()).toBeNull();expect(screen.queryByText('Pagina autorizzata')).toBeNull();
 finish(true);await screen.findByText('Pagina autorizzata');expect(marker()).toBe('user:company:1');
});
it('registra la nuova revisione solo dopo la pulizia confermata',async()=>{
 fake.revision.mockResolvedValue({data:{revision:1},error:null});mount();await screen.findByText('Pagina autorizzata');
 expect(marker()).toBe('user:company:1');
 let finish!:(ok:boolean)=>void;fake.disk.mockImplementationOnce(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
 fake.revision.mockResolvedValue({data:{revision:2},error:null});fireEvent.focus(window);
 await waitFor(()=>expect(fake.disk).toHaveBeenCalledTimes(2));expect(marker()).toBeNull();
 expect(screen.queryByText('Pagina autorizzata')).toBeNull();
 finish(true);await waitFor(()=>expect(marker()).toBe('user:company:2'));await screen.findByText('Pagina autorizzata');
});
it('una cancellazione non confermata non viene ricordata e si ripete al ricaricamento',async()=>{
 fake.revision.mockResolvedValue({data:{revision:1},error:null});fake.disk.mockResolvedValue(false);
 const first=mount();await screen.findByText('Pagina autorizzata');expect(marker()).toBeNull();first.unmount();
 mount();await screen.findByText('Pagina autorizzata');expect(fake.disk).toHaveBeenCalledTimes(2);expect(marker()).toBeNull();
});
it('un errore di cancellazione durante la revoca non certifica la nuova revisione',async()=>{
 fake.revision.mockResolvedValue({data:{revision:1},error:null});mount();await screen.findByText('Pagina autorizzata');
 fake.disk.mockResolvedValue(false);fake.revision.mockResolvedValue({data:{revision:2},error:null});fireEvent.focus(window);
 await waitFor(()=>expect(fake.disk).toHaveBeenCalledTimes(2));await screen.findByText('Pagina autorizzata');expect(marker()).toBeNull();
});
