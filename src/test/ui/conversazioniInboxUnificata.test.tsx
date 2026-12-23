import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
const mocks=vi.hoisted(()=>({elenco:vi.fn(),rpc:vi.fn(),overlay:vi.fn(),localEnabled:false,timeline:null as null|Record<string,unknown>[],timelineError:false,retryTimeline:vi.fn()}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'user'},effectiveCompany:{id:'company'},profile:{company_id:'company'}})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({})}));
vi.mock('@/hooks/useCompanyWhatsappLocale',()=>({useCompanyWhatsappLocale:()=>({data:{sessions:[{id:'line1',phone:'39000000000'}]}}),companyWaInvoke:async()=>({threads:[{id:'m1',session_id:'line1',chat_id:'393333333333@c.us',direction:'outbound',body:'Risposta dal telefono',created_at:'2026-12-15T12:00:00Z'}],next_cursor:null as string | null})}));
vi.mock('@/lib/companyWhatsappInboxAccess',()=>({companyWhatsappInboxAccess:()=>({canRead:mocks.localEnabled,canSend:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:mocks.rpc}}));
vi.mock('@/lib/conversazioni/adapterAziendale',()=>({adapterAziendale:()=>({elenco:mocks.elenco,aggiorna:vi.fn(async()=>{})})}));
vi.mock('@/hooks/useConversazioni',()=>({
 useConversazioniList:()=>({data:[{entita_tipo:'cliente',entita_id:'cliente1',nome:'Cliente Demo',email:'cliente@demo.invalid',ultimo_ts:'2026-12-01T10:00:00Z',ultimo_canale:'instagram',anteprima:'Foto del bagno',non_letti:1,stato:'aperta'},{entita_tipo:'contatto',entita_id:'contatto2',nome:'Archivio Demo',email:'archivio@demo.invalid',ultimo_canale:'email',non_letti:0,stato:'chiusa'}]}),
 useConversazioniTempoReale:()=>{},useConversazioneTimeline:()=>({isError:mocks.timelineError,refetch:mocks.retryTimeline,data:mocks.timeline??[{canale:'instagram',direzione:'in',controparte:'Cliente Demo',oggetto:null,testo:'Foto del bagno',ts:'2026-12-01T10:00:00Z',ref_tabella:'social_messages',ref_id:'social1'},{canale:'whatsapp',direzione:'in',controparte:'393483467567',mittente:'393483467567',destinatario:'1076592968881625',testo:'Vocale ricevuto',ts:'2026-12-01T10:01:00Z',ref_tabella:'whatsapp_messages',ref_id:'wa1'}]}),useConversazioneDettagli:()=>({data:new Map()}),useConversazioneOverlay:()=>({mutate:mocks.overlay}),useConversazioniCerca:()=>({data:{available:false,keys:new Set()}}),useAssistenteConversazione:()=>({data:null as null})
}));
vi.mock('@/pages/azienda/conversazioni/ConversazioneComposer',()=>({default:()=> <textarea aria-label="Scrivi in basso"/>}));
vi.mock('@/pages/azienda/conversazioni/ContactDetailPanel',()=>({default:()=> <aside>Dettagli cliente</aside>}));
vi.mock('@/components/whatsapp-locale/CompanyWhatsappLocaleInbox',()=>({default:({initialChat}:{initialChat:string})=> <div data-chat={initialChat}>Storico WhatsApp QR Code</div>}));
vi.mock('@/components/conversazioni/PartnerDetailPanel',()=>({PartnerDetailPanel:()=> <aside>Dettagli fornitore</aside>}));
vi.mock('@/components/conversazioni/ConversazioniAziendali',()=>({ConversazioniAziendali:({iniziale}:{iniziale:{nome:string}})=><section aria-label="Storico fornitore">{iniziale.nome}<textarea aria-label="Risposta fornitore"/></section>}));
import ConversazioniInbox from '@/pages/azienda/conversazioni/ConversazioniInbox';
const partner={tipo:'fornitore',id:'supplier1',nome:'Ferramenta DEMO',email:'vendite@demo.invalid',ultimoTs:'2026-12-02T10:00:00Z',anteprima:'Conferma ordine',nonLetti:2,stato:'aperta'};
beforeEach(()=>{sessionStorage.clear();mocks.localEnabled=false;mocks.timeline=null;mocks.timelineError=false;mocks.retryTimeline.mockClear();mocks.elenco.mockReset().mockImplementation(async(q:string,_page:number,tipo:string)=>({righe:tipo==='subappaltatore'&&!q?[{...partner,tipo:'subappaltatore',nome:'Montaggi DEMO',email:'montaggi@demo.invalid'}]:tipo==='fornitore'&&(!q||'ferramenta demo'.includes(q.toLowerCase()))?[partner]:[],altre:false}));mocks.rpc.mockReset().mockResolvedValue({data:[{id:'sys1',inviata_il:'2026-12-02T12:00:00Z',oggetto:'Preventivo spedito dal sistema',tipo_invio:'preventivo',destinatario:'cliente@demo.invalid'}],error:null as null});});
afterEach(cleanup);
function mount(){render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><ConversazioniInbox/></MemoryRouter></QueryClientProvider>);}
describe('inbox unica con esperienza della chat originale',()=>{
 it('apre direttamente la linea locale corretta dall’elenco generale',async()=>{
   mocks.localEnabled=true;mount();
   const row=await screen.findByRole('button',{name:/Risposta dal telefono/},{timeout:10000});
   expect(row).toHaveTextContent('WhatsApp QR Code +39000000000');
   expect(row).toHaveTextContent('Tu: Risposta dal telefono');
   fireEvent.click(row);
   expect(screen.getByText('Storico WhatsApp QR Code')).toHaveAttribute('data-chat','line1|393333333333@c.us');
 });
 it('mostra tutti i filtri nella vista principale e conserva il composer sotto lo storico',async()=>{mount();for(const name of ['Tutte','Aperte','Mie','Chiuse','Filtra Instagram','Filtra Messenger'])expect(screen.getByRole('button',{name})).toBeVisible();fireEvent.click(screen.getByRole('button',{name:/Cliente Demo/}));expect(await screen.findByLabelText('Scrivi in basso')).toBeVisible();expect(await screen.findByText('Preventivo spedito dal sistema')).toBeVisible();});
 it('trova un allegato e un messaggio precedenti alle ultime trenta righe e apre il messaggio dalla raccolta',async()=>{
  mocks.timeline=Array.from({length:35},(_,i)=>({canale:'email',direzione:'in',controparte:'Cliente Demo',oggetto:`Oggetto ${i}`,testo:i===0?'Computo storico del bagno':'Messaggio recente '+i,ts:`2026-11-${String(Math.min(i+1,28)).padStart(2,'0')}T10:00:00Z`,ref_tabella:'fixture',ref_id:String(i),fileAllegati:i===0?[{id:'pdf',nome:'Computo-storico.pdf',url:'https://files.demo.invalid/computo.pdf'}]:[]}));
  mount();fireEvent.click(screen.getByRole('button',{name:/Cliente Demo/}));expect(screen.queryByText('Computo storico del bagno')).toBeNull();
  fireEvent.change(screen.getByLabelText('Cerca nello storico della conversazione'),{target:{value:'computo-storico'}});expect(await screen.findByText('Computo storico del bagno')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Allegati'}));expect(await screen.findByRole('dialog')).toHaveTextContent('Computo-storico.pdf');fireEvent.click(screen.getByRole('button',{name:'Vai al messaggio'}));expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByLabelText('Cerca nello storico della conversazione')).toHaveValue('');expect(screen.getByText('Computo storico del bagno')).toBeVisible();
 });
 it('aggiorna l’indicatore bozza soltanto per l’interlocutore e l’azienda corretti',async()=>{mount();await screen.findByRole('button',{name:/Ferramenta DEMO/});sessionStorage.setItem('conv-draft:user:company:fornitore:supplier1:new',JSON.stringify({subject:'Prova',body:'Solo fornitore'}));fireEvent(window,new Event('conversation-draft-change'));expect(screen.getByRole('button',{name:/Ferramenta DEMO/})).toHaveTextContent('Bozza');expect(screen.getByRole('button',{name:/Cliente Demo/})).not.toHaveTextContent('Bozza');sessionStorage.removeItem('conv-draft:user:company:fornitore:supplier1:new');fireEvent(window,new Event('conversation-draft-change'));expect(screen.getByRole('button',{name:/Ferramenta DEMO/})).not.toHaveTextContent('Bozza');});
 it('non presenta un errore di lettura come storico vuoto e lascia aperta la bozza',async()=>{mocks.timeline=[];mocks.timelineError=true;mount();fireEvent.click(screen.getByRole('button',{name:/Cliente Demo/}));expect(await screen.findByRole('alert')).toHaveTextContent('La bozza resta conservata');expect(screen.queryByText('Nessun messaggio in questa conversazione.')).toBeNull();expect(screen.getByLabelText('Scrivi in basso')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Riprova storico'}));expect(mocks.retryTimeline).toHaveBeenCalledOnce();});
 it('mostra il numero WhatsApp una sola volta e nasconde l’identificativo tecnico',async()=>{mount();fireEvent.click(screen.getByRole('button',{name:/Cliente Demo/}));await screen.findByText('Vocale ricevuto');expect(screen.queryByText(/1076592968881625/)).toBeNull();expect(screen.getAllByText(/Cliente Demo · \+39 348 3467567/)).toHaveLength(1);expect(screen.queryByText(/393483467567 →/)).toBeNull();});
 it('mostra fornitori e clienti nello stesso elenco e apre lo storico del fornitore',async()=>{mount();fireEvent.click(await screen.findByRole('button',{name:/Ferramenta DEMO/}));expect(screen.getByRole('region',{name:'Storico fornitore'})).toBeVisible();expect(screen.getByText('Dettagli fornitore')).toBeVisible();});
 it('sostituisce un solo storico e un solo editor passando ripetutamente tra fornitori e clienti',async()=>{mount();const errors=vi.spyOn(console,'error');try{for(let i=0;i<6;i++){const name=i%2?/Montaggi DEMO/:/Ferramenta DEMO/;fireEvent.click(await screen.findByRole('button',{name}));expect(screen.getAllByRole('region',{name:'Storico fornitore'})).toHaveLength(1);expect(screen.getAllByLabelText('Risposta fornitore')).toHaveLength(1);expect(screen.getAllByText('Dettagli fornitore')).toHaveLength(1);fireEvent.click(screen.getByRole('button',{name:/Cliente Demo/}));expect(await screen.findByLabelText('Scrivi in basso')).toBeVisible();expect(screen.queryByRole('region',{name:'Storico fornitore'})).toBeNull();expect(screen.queryByLabelText('Risposta fornitore')).toBeNull();expect(screen.queryByText('Dettagli fornitore')).toBeNull();}expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key|unique.*key/i);}finally{errors.mockRestore();}});
 it('cercare un altro nome non chiude il fornitore aperto né smonta la risposta',async()=>{mount();fireEvent.click(await screen.findByRole('button',{name:/Ferramenta DEMO/}));const input=screen.getByLabelText('Risposta fornitore');fireEvent.change(input,{target:{value:'Bozza da conservare'}});fireEvent.change(screen.getByLabelText('Cerca conversazione'),{target:{value:'Altro'}});await waitFor(()=>expect(mocks.elenco).toHaveBeenCalledWith('Altro',0,'fornitore'));expect(screen.getByLabelText('Risposta fornitore')).toHaveValue('Bozza da conservare');});
 it('Aperte esclude le chiuse, Chiuse mostra l’archivio e il filtro social mantiene i clienti',async()=>{mount();await screen.findByRole('button',{name:/Ferramenta DEMO/});fireEvent.click(screen.getByRole('button',{name:'Aperte'}));expect(screen.queryByRole('button',{name:/Archivio Demo/})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Chiuse'}));expect(screen.getByRole('button',{name:/Archivio Demo/})).toBeVisible();expect(screen.queryByRole('button',{name:/Ferramenta DEMO/})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Tutte'}));fireEvent.click(screen.getByRole('button',{name:'Filtra Instagram'}));expect(screen.getByRole('button',{name:/Cliente Demo/})).toBeVisible();expect(screen.queryByRole('button',{name:/Ferramenta DEMO/})).toBeNull();});
});

it('mostra Non lette per prima e mantiene la scelta WhatsApp nella sua icona',async()=>{
 mocks.localEnabled=true;mount();
 const unread=screen.getByRole('button',{name:/^Non lette/});
 expect(unread.parentElement?.firstElementChild).toBe(unread);
 expect(screen.queryByRole('combobox',{name:'Canale o numero collegato'})).toBeNull();
 fireEvent.keyDown(screen.getByRole('button',{name:'Filtra WhatsApp'}),{key:'ArrowDown'});
 expect(await screen.findByRole('menuitem',{name:'WhatsApp Meta'})).toBeVisible();
 fireEvent.click(screen.getByRole('menuitem',{name:'WhatsApp QR Code aziendale'}));
 expect(await screen.findByText('Storico WhatsApp QR Code')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Conversazioni'}));
 expect(await screen.findByRole('button',{name:/Cliente Demo/})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:/^Non lette/}));
 expect(screen.queryByRole('button',{name:/Archivio Demo/})).toBeNull();
});
