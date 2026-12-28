import 'fake-indexeddb/auto';
import { cleanup,fireEvent,render,screen,waitFor,act } from '@testing-library/react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
const m=vi.hoisted(()=>({insert:vi.fn(),upload:vi.fn(),remove:vi.fn(),invoke:vi.fn()}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'user'},effectiveCompany:{id:'company'}})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>({select:()=>({eq:()=>({eq:()=>({eq:async()=>({data:[{id:'account',provider:'imap',email_address:'azienda@demo.invalid',signature_text:'Mario Rossi',signature_html:'<p>Mario Rossi</p>'}],error:null as null})})})}),insert:m.insert}),storage:{from:()=>({upload:m.upload,remove:m.remove})},functions:{invoke:m.invoke}}}));
vi.mock('@/pages/azienda/email/components/RichTextEditor',()=>({RichTextEditor:({value,onChange}:{value:string;onChange:(html:string,text:string)=>void})=><textarea aria-label="Editor messaggio" value={value} onChange={e=>onChange(e.target.value,e.target.value.replace(/<[^>]*>/g,''))}/>}));
vi.mock('@/pages/azienda/email/components/RecipientField',()=>({RecipientField:({value,onChange,ariaLabel}:{value:string;onChange:(v:string)=>void;ariaLabel:string})=><input aria-label={ariaLabel} value={value} onChange={e=>onChange(e.target.value)}/>}));
vi.mock('@/components/email/EmailTemplatePicker',()=>({EmailTemplatePicker:():null=>null}));
vi.mock('@/components/email/OrderDocumentAttacher',()=>({OrderDocumentAttacher:():null=>null}));
import { EmailComposeDialog,type ComposeContext } from '@/pages/azienda/email/components/EmailComposeDialog';
import { contestoBozza,salvaBozzaEmail,leggiFileBozza } from '@/lib/conversazioni/bozzaEmail';
const context:ComposeContext={mode:'new',initialTo:['sub@demo.invalid'],initialSubject:'Sopralluogo',initialBody:'Testo già scritto'};
const snapshot=vi.fn();
function mount(c=context,callback?:typeof snapshot){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><EmailComposeDialog open context={c} companyIdOverride="company" onOpenChange={vi.fn()} onDraftChange={callback}/></MemoryRouter></QueryClientProvider>);}
beforeEach(()=>{sessionStorage.clear();snapshot.mockReset();Object.values(m).forEach(fn=>fn.mockReset());});
afterEach(()=>{cleanup();vi.useRealTimers();});
it('legge il testo iniziale anche per una nuova email',async()=>{mount();expect(screen.getByLabelText('Editor messaggio')).toHaveValue('<p>Testo già scritto</p>');expect(screen.getByLabelText('Oggetto')).toHaveValue('Sopralluogo');});
it('usa la stessa bozza e conserva oggetto corpo destinatari e file senza upload o nuove email',async()=>{
 const key='conv-draft:user:company:subappaltatore:test-editor:new';const file=new File(['pdf-demo'],'rilievo.pdf',{type:'application/pdf'});
 const c=contestoBozza({subject:'Sopralluogo',body:'Testo già scritto',accountId:'account'},context,[file],key);mount(c,snapshot);
 await waitFor(()=>expect(snapshot).toHaveBeenLastCalledWith(expect.objectContaining({accountId:'account'})));
 expect(screen.getByLabelText('Editor messaggio')).toHaveValue('<p>Testo già scritto</p>');expect(screen.getByRole('button',{name:'Apri allegato rilievo.pdf'})).toBeVisible();
 fireEvent.change(screen.getByLabelText('Oggetto'),{target:{value:'Oggetto aggiornato'}});fireEvent.change(screen.getByLabelText('Editor messaggio'),{target:{value:'<p><strong>Testo esteso</strong></p>'}});
 fireEvent.click(screen.getByRole('button',{name:'Cc/Ccn'}));fireEvent.change(screen.getByLabelText('Destinatari in copia'),{target:{value:'tecnico@demo.invalid'}});
 await waitFor(()=>expect(snapshot).toHaveBeenLastCalledWith(expect.objectContaining({subject:'Oggetto aggiornato',bodyText:'Testo esteso',cc:['tecnico@demo.invalid'],files:[file]})));
 const saved=snapshot.mock.lastCall![0];await salvaBozzaEmail(key,saved);expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({subject:'Oggetto aggiornato',body:'Testo esteso',bodyHtml:'<p><strong>Testo esteso</strong></p>',cc:['tecnico@demo.invalid']});expect((await leggiFileBozza(key))[0].name).toBe('rilievo.pdf');
 vi.useFakeTimers();await act(async()=>{vi.advanceTimersByTime(6000);});expect(m.insert).not.toHaveBeenCalled();expect(m.upload).not.toHaveBeenCalled();expect(m.invoke).not.toHaveBeenCalled();
});
it('non aggiunge ripetutamente il testo originale quando si riapre una risposta',()=>{const c=contestoBozza({subject:'Re: Ordine',body:'Risposta modificata',bodyHtml:'<p>Risposta modificata</p>'},{mode:'reply',source:{id:'email',thread_id:'thread',from_email:'fornitore@demo.invalid',from_name:'Fornitore',to_email:'azienda@demo.invalid',subject:'Ordine',received_at:'2026-12-01',raw_text:'Testo originale',raw_html:null}},[],'reply-key');mount(c,snapshot);expect(screen.getByLabelText('Editor messaggio')).toHaveValue('<p>Risposta modificata</p>');expect(screen.getByLabelText('Editor messaggio')).not.toHaveValue(expect.stringContaining('Testo originale'));});
it('mostra la firma della casella e la mette nell’email inviata, ma non nella bozza',async()=>{
 m.insert.mockReturnValue({select:()=>({single:async()=>({data:{id:'out'},error:null as null})})});m.invoke.mockResolvedValue({data:{ok:true},error:null});
 mount();expect(await screen.findByText('Mario Rossi')).toBeVisible();expect(screen.getByLabelText('Editor messaggio')).toHaveValue('<p>Testo già scritto</p>');
 fireEvent.click(screen.getByRole('button',{name:'Invia'}));await waitFor(()=>expect(m.insert).toHaveBeenCalledTimes(1));
 expect(m.insert.mock.calls[0][0].body_text).toBe('Testo già scritto\n\n-- \nMario Rossi');expect(m.insert.mock.calls[0][0].body_html).toContain('Mario Rossi');
});
it('«Togli firma» vale per questa email',async()=>{
 m.insert.mockReturnValue({select:()=>({single:async()=>({data:{id:'out'},error:null as null})})});m.invoke.mockResolvedValue({data:{ok:true},error:null});
 mount();fireEvent.click(await screen.findByRole('button',{name:'Togli firma'}));fireEvent.click(screen.getByRole('button',{name:'Invia'}));
 await waitFor(()=>expect(m.insert).toHaveBeenCalledTimes(1));expect(m.insert.mock.calls[0][0].body_text).toBe('Testo già scritto');
});
