import {useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
const mock=vi.hoisted(()=>({revision:vi.fn()}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:'company'},user:{id:'user'}})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>true})}));
vi.mock('@/lib/queryPersister',()=>({removeIdentityQueryCache:vi.fn(async()=>true)}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({select:()=>({eq:()=>({abortSignal:()=>({maybeSingle:mock.revision})})})}),channel:()=>{const channel={on:()=>channel,subscribe:()=>channel};return channel;},removeChannel:vi.fn()}}));
import {CommercialAccessBoundary} from '@/components/commercial/CommercialAccessBoundary';
afterEach(()=>{cleanup();window.localStorage.clear();mock.revision.mockReset();});
function Contatore(){const [clic,setClic]=useState(0);return <button onClick={()=>setClic(n=>n+1)}>Clic ricevuti: {clic}</button>;}
// jsdom non applica `inert`: qui si scarta il clic come farebbe il browser.
function inerte(node:HTMLElement|null):boolean{for(let n=node;n;n=n.parentElement)if(n.inert)return true;return false;}
function clicca(){const bottone=screen.getByRole('button',{name:/Clic ricevuti/});if(!inerte(bottone))fireEvent.click(bottone);}
async function apri(){
 mock.revision.mockResolvedValue({data:{revision:1},error:null});const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/azienda/automazioni']}><CommercialAccessBoundary><Contatore/></CommercialAccessBoundary></MemoryRouter></QueryClientProvider>);
 await screen.findByText('Clic ricevuti: 0');
}
/** Torna sulla finestra lasciando in sospeso la risposta del server. */
async function tornaSullaFinestra(){
 let rispondi!:(value:unknown)=>void;const letture=mock.revision.mock.calls.length;
 mock.revision.mockImplementationOnce(()=>new Promise(resolve=>{rispondi=resolve;}));
 act(()=>{fireEvent.focus(window);});await waitFor(()=>expect(mock.revision.mock.calls.length).toBeGreaterThan(letture));
 return rispondi;
}
it('il primo clic al ritorno sulla finestra arriva mentre il controllo e ancora in corso',async()=>{
 await apri();const rispondi=await tornaSullaFinestra();
 clicca();expect(screen.getByText('Clic ricevuti: 1')).toBeVisible();
 await act(async()=>rispondi({data:{revision:1},error:null}));
 clicca();expect(screen.getByText('Clic ricevuti: 2')).toBeVisible();
});
it.each([
 ['revocato',{data:{revision:2},error:null}],
 ['non verificabile',{data:null,error:{code:'NETWORK',message:'offline'}}],
] as const)('un accesso %s chiude la pagina appena arriva la risposta, anche dopo il primo clic',async(_nome,risposta)=>{
 await apri();const rispondi=await tornaSullaFinestra();clicca();
 mock.revision.mockImplementation(()=>new Promise(()=>{}));
 await act(async()=>rispondi(risposta));
 await waitFor(()=>expect(screen.queryByRole('button',{name:/Clic ricevuti/})).toBeNull());
});
it('se il server non risponde entro il limite la pagina si blocca, e si riapre a conferma avvenuta',async()=>{
 await apri();const rispondi=await tornaSullaFinestra();
 const bottone=screen.getByRole('button',{name:/Clic ricevuti/});expect(inerte(bottone)).toBe(false);
 await waitFor(()=>expect(inerte(bottone)).toBe(true),{timeout:3000});
 clicca();expect(screen.getByText('Clic ricevuti: 0')).toBeVisible();
 await act(async()=>rispondi({data:{revision:1},error:null}));await waitFor(()=>expect(inerte(bottone)).toBe(false));
 clicca();expect(screen.getByText('Clic ricevuti: 1')).toBeVisible();
});
