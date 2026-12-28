import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const m=vi.hoisted(()=>({signed:vi.fn(),company:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{storage:{from:()=>({createSignedUrl:m.signed})}}}));
vi.mock('@/hooks/useCompanyWhatsappLocale',()=>({companyWaInvoke:m.company}));
import { AllegatiMessaggio } from '@/components/conversazioni/AllegatiMessaggio';
import { allegatoMedia,leggiAllegati,tipoAllegato,urlMediaSicuro } from '@/lib/conversazioni/allegati';
beforeEach(()=>{m.signed.mockReset().mockResolvedValue({data:{signedUrl:'https://files.demo.invalid/audio.wav'},error:null});m.company.mockReset().mockResolvedValue({url:'https://files.demo.invalid/file.jpg'});vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
function mount(files:Parameters<typeof AllegatiMessaggio>[0]['files']){render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><AllegatiMessaggio companyId="company" files={files}/></QueryClientProvider>);}
describe('allegati leggibili e audio riproducibili',()=>{
 it('mostra il player con riproduzione, pausa, avanzamento e velocità',async()=>{mount([{id:'audio',nome:'Nota vocale.wav',mime:'audio/wav',bucket:'whatsapp-media',path:'company/audio.wav'}]);fireEvent.click(await screen.findByRole('button',{name:'Riproduci Nota vocale.wav'}));expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();const audio=screen.getByLabelText('Audio Nota vocale.wav') as HTMLAudioElement;fireEvent.play(audio);expect(screen.getByRole('button',{name:'Pausa Nota vocale.wav'})).toBeVisible();Object.defineProperty(audio,'duration',{value:120,configurable:true});fireEvent.durationChange(audio);expect(screen.getByLabelText('Avanzamento audio')).toHaveAttribute('max','120');fireEvent.change(screen.getByLabelText('Avanzamento audio'),{target:{value:'45'}});expect(audio.currentTime).toBe(45);fireEvent.click(screen.getByLabelText('Velocità di riproduzione'));expect(audio.playbackRate).toBe(1.5);expect(m.signed).toHaveBeenCalledWith('company/audio.wav',600);});
 it('ingrandisce le immagini senza lasciare la conversazione',async()=>{mount([{id:'img',nome:'Bagno attuale.jpg',mime:'image/jpeg',url:'https://files.demo.invalid/bagno.jpg'}]);fireEvent.click(await screen.findByRole('button',{name:'Ingrandisci Bagno attuale.jpg'}));expect(within(screen.getByRole('dialog')).getByRole('img',{name:'Bagno attuale.jpg'})).toBeVisible();});
 it('mostra nome, dimensione e apertura del PDF',async()=>{mount([{id:'pdf',nome:'Conferma ordine.pdf',mime:'application/pdf',dimensione:20480,url:'https://files.demo.invalid/documento.pdf'}]);expect(await screen.findByRole('link',{name:'Apri o scarica Conferma ordine.pdf'})).toHaveAttribute('href','https://files.demo.invalid/documento.pdf');expect(screen.getByText('PDF · 20 KB')).toBeVisible();});
 it('spiega i file mancanti e non disegna un player inutilizzabile',()=>{mount([{id:'missing',nome:'Vecchio audio',mime:'audio/ogg'}]);expect(screen.getByText('File non disponibile o collegamento scaduto.')).toBeVisible();expect(screen.queryByRole('button',{name:/Riproduci/})).toBeNull();});
 it('rinnova il collegamento quando il file privato non è disponibile',async()=>{m.signed.mockResolvedValueOnce({data:null,error:new Error('expired')});mount([{id:'pdf',nome:'Ordine.pdf',path:'company/doc.pdf',bucket:'email-attachments'}]);expect(await screen.findByText('File non disponibile o collegamento scaduto.')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Riprova'}));expect(await screen.findByRole('link',{name:'Apri o scarica Ordine.pdf'})).toBeVisible();expect(m.signed).toHaveBeenCalledTimes(2);});
 it('gli allegati WhatsApp QR Code passano dall’azione autorizzata del messaggio',async()=>{mount([{id:'wa',nome:'Foto.jpg',mime:'image/jpeg',companyWaMessageId:'message-id'}]);await screen.findByRole('img',{name:'Foto.jpg'});expect(m.company).toHaveBeenCalledWith('media','company',{message_id:'message-id'});});
});
describe('metadati e collegamenti sicuri',()=>{
 it('rifiuta schemi eseguibili e credenziali inserite negli URL',()=>{for(const u of ['javascript:alert(1)','data:text/html,test','file:///tmp/test','https://user:password@example.com/a'])expect(urlMediaSicuro(u)).toBeUndefined();expect(urlMediaSicuro('https://files.demo.invalid/doc.pdf')).toBeTruthy();});
 it('riconosce file, audio e immagini anche con URL firmati',()=>{const files=leggiAllegati([{filename:'Voce.ogg',mime:'audio/ogg',size:1024,storage_path:'company/audio.ogg'}]);expect(tipoAllegato(files[0])).toBe('audio');expect(tipoAllegato({id:'i',nome:'Immagine',url:'https://files.demo.invalid/img.webp?signature=synthetic'})).toBe('image');expect(allegatoMedia(null,'[Audio]')?.nome).toBe('Messaggio vocale');expect(allegatoMedia(null,'Solo testo','id','text')).toBeUndefined();expect(allegatoMedia(null,'Sì','id','interactive')).toBeUndefined();expect(allegatoMedia(null,'Ciao','id','template')).toBeUndefined();});
});

describe('anteprima PDF multicanale',()=>{
 it('riconosce file social e URL firmati senza esporre la firma nel nome',()=>{
   const files=leggiAllegati([{payload:{url:'https://files.demo.invalid/document.pdf?key=private'}},'https://files.demo.invalid/doc.pdf']);
   expect(files.map(tipoAllegato)).toEqual(['pdf','pdf']);
   expect(files[0].nome).toBe('document.pdf');
 });
 it('rifiuta una pagina HTML con estensione pdf e mantiene il download',async()=>{
   const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('<html>Expired</html>'));
   mount([{id:'pdf',nome:'Prova.pdf',url:'https://files.demo.invalid/test.pdf'}]);
   fireEvent.click(await screen.findByRole('button',{name:'Anteprima PDF'}));
   const dialog=await screen.findByRole('dialog');
   expect(await within(dialog).findByText('Anteprima non disponibile')).toBeVisible();
   expect(within(dialog).getByRole('link')).toBeVisible();
   expect(mock).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({credentials:'omit',referrerPolicy:'no-referrer'}));
 });
 it('legge i byte originali anche quando arrivano come file binario',async()=>{
   const {leggiPdf}=await import('@/components/conversazioni/PdfMessaggio');
   vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('%PDF-1.7\n%%EOF'));
   const file=await leggiPdf('https://files.demo.invalid/test.pdf','Prova.pdf',new AbortController().signal);
   expect(file.type).toBe('application/pdf');
   expect(file.name).toBe('Prova.pdf');
 });
});

describe('collegamento scaduto',()=>{
 const wa=[{id:'wa',nome:'Contratto.pdf',mime:'application/pdf',companyWaMessageId:'message-id'}];
 it('dopo nove minuti «Apri o scarica» chiede un collegamento nuovo prima di aprire il file',async()=>{
   m.company.mockResolvedValueOnce({url:'https://files.demo.invalid/vecchio.pdf'}).mockResolvedValueOnce({url:'https://files.demo.invalid/nuovo.pdf'});
   const scheda={opener:window as unknown,location:{href:''},close:vi.fn()};
   const apri=vi.spyOn(window,'open').mockReturnValue(scheda as unknown as Window);
   mount(wa);const link=await screen.findByRole('link',{name:'Apri o scarica Contratto.pdf'});
   const dopo=Date.now()+600000;vi.spyOn(Date,'now').mockReturnValue(dopo);
   expect(fireEvent.click(link)).toBe(false);
   await vi.waitFor(()=>expect(scheda.location.href).toBe('https://files.demo.invalid/nuovo.pdf'));
   expect(apri).toHaveBeenCalledTimes(1);expect(scheda.opener).toBeNull();
 });
 it('un collegamento ancora buono si apre direttamente',async()=>{
   const apri=vi.spyOn(window,'open').mockReturnValue(null);
   mount(wa);const link=await screen.findByRole('link',{name:'Apri o scarica Contratto.pdf'});
   link.addEventListener('click',e=>{expect(e.defaultPrevented).toBe(false);});
   fireEvent.click(link);expect(apri).not.toHaveBeenCalled();expect(m.company).toHaveBeenCalledTimes(1);
 });
});
