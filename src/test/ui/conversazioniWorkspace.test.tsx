import { act,cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { ConversazioniWorkspace } from '@/components/conversazioni/ConversazioniWorkspace';
import { NomeRata } from '@/components/computo/NomeRata';
import { useState } from 'react';
import type { ConversazioniAdapter,Interlocutore,MessaggioAziendale } from '@/lib/conversazioni/aziendali';
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'native-unit-actor'},effectiveCompany:{id:'company'}})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({isLoading:false})}));
const p:Interlocutore={tipo:'fornitore',id:'f',nome:'Serramenti DEMO',email:'ordini@demo.invalid'};
const m:MessaggioAziendale={id:'a',fonte:'email_inbox',canale:'email',direzione:'in',testo:'Consegna martedì',oggetto:'Conferma OdA',data:'2026-12-04T10:00:00Z',allegati:['conferma.pdf']};
function adapter(rows=[m]):ConversazioniAdapter{return {elenco:vi.fn(async()=>({righe:[p],altre:false})),messaggi:vi.fn(async()=>({righe:rows,altre:false}))};}
function mount(a:ConversazioniAdapter,extra:Partial<Parameters<typeof ConversazioniWorkspace>[0]>={}){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><div style={{height:700}}><ConversazioniWorkspace adapter={a} onScrivi={vi.fn()} {...extra}/></div></QueryClientProvider>);}
Object.defineProperty(HTMLElement.prototype,'hasPointerCapture',{configurable:true,value:()=>false});
Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>{}});
afterEach(async()=>{cleanup();await new Promise(resolve=>setTimeout(resolve,0));});
describe('conversazioni condivise tra inbox e documenti',()=>{
 it('trova un fornitore iniziando a scrivere il nome',async()=>{const a=adapter();mount(a);fireEvent.change(screen.getByLabelText('Cerca cliente, fornitore o messaggio'),{target:{value:'Serram'}});await waitFor(()=>expect(a.elenco).toHaveBeenCalledWith('Serram',0));expect(await screen.findByRole('button',{name:/Serramenti DEMO/})).toBeVisible();});
 it('apre la timeline e mostra gli allegati',async()=>{mount(adapter());fireEvent.click(await screen.findByRole('button',{name:/Serramenti DEMO/}));expect(await screen.findByText('Consegna martedì')).toBeVisible();expect(screen.getByText('conferma.pdf')).toBeVisible();});
 it('mantiene storico e allegati separati tra fornitore e subappaltatore con lo stesso id',async()=>{
  const sub={...p,tipo:'subappaltatore' as const,nome:'Montaggi DEMO'};const a=adapter();
  a.elenco=vi.fn(async()=>({righe:[p,sub],altre:false}));
  a.messaggi=vi.fn(async(persona)=>({righe:[{...m,id:persona.tipo,testo:persona.tipo==='fornitore'?'Storico fornitore':'Storico subappaltatore',allegati:[persona.tipo==='fornitore'?'conferma-fornitore.pdf':'foto-montaggio.jpg']}],altre:false}));
  mount(a);for(let i=0;i<3;i++){fireEvent.click(await screen.findByRole('button',{name:/Serramenti DEMO/}));expect(await screen.findByText('conferma-fornitore.pdf')).toBeVisible();expect(screen.queryByText('foto-montaggio.jpg')).toBeNull();fireEvent.click(screen.getByRole('button',{name:/Montaggi DEMO/}));expect(await screen.findByText('foto-montaggio.jpg')).toBeVisible();expect(screen.getAllByText('Storico subappaltatore')).toHaveLength(1);expect(screen.queryByText('conferma-fornitore.pdf')).toBeNull();expect(screen.queryByText('Storico fornitore')).toBeNull();}
 });
 it('il popup parte dal documento e può mostrare tutta la conversazione',async()=>{const a=adapter();mount(a,{iniziale:p,documento:{tipo:'oda',id:'oda1',numero:'ODA-001'}});await waitFor(()=>expect(a.messaggi).toHaveBeenCalledWith(p,expect.objectContaining({id:'oda1'}),0));fireEvent.click(screen.getByRole('button',{name:'Tutta la conversazione'}));await waitFor(()=>expect(a.messaggi).toHaveBeenLastCalledWith(p,null,0));});
 it('nel popup di un documento non può cambiare per errore il destinatario',async()=>{const a=adapter();mount(a,{iniziale:p,documento:{tipo:'oda',id:'oda1',numero:'ODA-001'},bloccaInterlocutore:true});expect(await screen.findByText('Consegna martedì')).toBeVisible();expect(screen.queryByLabelText('Cerca cliente, fornitore o messaggio')).toBeNull();expect(a.elenco).not.toHaveBeenCalled();});
 it('risponde all’email selezionata senza perdere il riferimento',async()=>{const scrivi=vi.fn();mount(adapter(),{iniziale:p,onScrivi:scrivi});fireEvent.click(await screen.findByRole('button',{name:'Rispondi'}));expect(scrivi).toHaveBeenCalledWith(p,m);});
 it('distingue errore di caricamento da nessun messaggio',async()=>{const a=adapter();a.messaggi=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({righe:[m],altre:false});mount(a,{iniziale:p});expect(await screen.findByRole('alert')).toHaveTextContent('Non riesco a caricare');fireEvent.click(screen.getByRole('button',{name:'Riprova'}));expect(await screen.findByText('Consegna martedì')).toBeVisible();});
 it('non duplica lo stesso messaggio arrivato da due pagine',async()=>{const a=adapter();a.messaggi=vi.fn().mockResolvedValueOnce({righe:[m],altre:true}).mockResolvedValueOnce({righe:[m,{...m,id:'b',testo:'Secondo messaggio'}],altre:false});mount(a,{iniziale:p});fireEvent.click(await screen.findByRole('button',{name:'Carica messaggi precedenti'}));expect(await screen.findByText('Secondo messaggio')).toBeVisible();expect(screen.getAllByText('Consegna martedì')).toHaveLength(1);});
 it('cerca dentro i messaggi già caricati senza perdere la selezione',async()=>{mount(adapter([m,{...m,id:'b',testo:'Ordine annullato',oggetto:'Altro'}]),{iniziale:p});await screen.findByText('Ordine annullato');fireEvent.change(screen.getByLabelText('Cerca nello storico della conversazione'),{target:{value:'martedì'}});expect(screen.getByText((_text,el)=>el?.tagName==='P'&&el.textContent==='Consegna martedì')).toBeVisible();expect(screen.queryByText('Ordine annullato')).toBeNull();});
 it('estende la ricerca alle pagine precedenti e trova il nome di un allegato senza duplicare i risultati',async()=>{
  const a=adapter();a.messaggi=vi.fn(async(_p,_d,page)=>page===0?{righe:[m],altre:true}:{righe:[m,{...m,id:'old',testo:'Documento storico',allegati:['rilievo-vecchio.pdf']}],altre:false});mount(a,{iniziale:p});await screen.findByText('Consegna martedì');fireEvent.change(screen.getByLabelText('Cerca nello storico della conversazione'),{target:{value:'rilievo-vecchio'}});expect(screen.queryByText('Documento storico')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Cerca nelle pagine precedenti'}));expect(await screen.findByText('Documento storico')).toBeVisible();expect(screen.getAllByText('rilievo-vecchio.pdf')).toHaveLength(1);expect(screen.getByRole('status')).toHaveTextContent('storico accessibile completo');expect(a.messaggi).toHaveBeenCalledTimes(2);
 });
 it('ignora una risposta lenta della conversazione precedente',async()=>{let risolvi!:(v:{righe:MessaggioAziendale[];altre:boolean})=>void;const a=adapter();a.elenco=vi.fn(async()=>({righe:[p,{...p,id:'g',nome:'Idraulica DEMO'}],altre:false}));a.messaggi=vi.fn().mockImplementationOnce(()=>new Promise(r=>risolvi=r)).mockResolvedValue({righe:[{...m,testo:'Solo idraulica'}],altre:false});mount(a,{iniziale:p});fireEvent.click(await screen.findByRole('button',{name:/Idraulica DEMO/}));expect(await screen.findByText('Solo idraulica')).toBeVisible();risolvi({righe:[m],altre:false});await new Promise(r=>setTimeout(r,20));expect(screen.queryByText('Consegna martedì')).toBeNull();});
});
describe('nomi rate indipendenti dagli accordi',()=>{
 function Rata(){const [value,setValue]=useState('Saldo');return <NomeRata value={value} onChange={setValue} numero={1}/>;}
 it('offre una voce standard invece di obbligare a scrivere',()=>{render(<Rata/>);expect(screen.getByRole('combobox',{name:'Tipo di rata 1'})).toHaveTextContent('Saldo');expect(screen.queryByLabelText('Nome della rata 1')).toBeNull();});
 it('passa a una voce libera mantenendo il nome esistente',async()=>{render(<Rata/>);fireEvent.keyDown(screen.getByRole('combobox',{name:'Tipo di rata 1'}),{key:'ArrowDown'});fireEvent.click(await screen.findByRole('option',{name:'Voce libera'}));expect(screen.getByLabelText('Nome della rata 1')).toHaveValue('Saldo');fireEvent.change(screen.getByLabelText('Nome della rata 1'),{target:{value:'Dopo il collaudo concordato'}});expect(screen.getByLabelText('Nome della rata 1')).toHaveValue('Dopo il collaudo concordato');});
});

it("il rinnovo della conversazione non aggiunge una riga di caricamento allo storico", async () => {
  const client = new QueryClient();
  const a = adapter();
  let fine!: (valore: { righe: MessaggioAziendale[]; altre: boolean }) => void;
  a.messaggi = vi.fn().mockResolvedValueOnce({ righe: [m], altre: false })
    .mockReturnValueOnce(new Promise(resolve => { fine = resolve; }));
  render(<QueryClientProvider client={client}><ConversazioniWorkspace adapter={a} iniziale={p} onScrivi={vi.fn()} /></QueryClientProvider>);
  const riga = await screen.findByText(m.testo!);
  const rinnovo = client.invalidateQueries({ queryKey: ['filo-aziendale'] });
  await waitFor(() => expect(a.messaggi).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Caricamento messaggi…')).toBeNull();
  expect(screen.getByText(m.testo!)).toBe(riga);
  await act(async () => { fine({ righe: [m, {...m,id:'nuovo',testo:'Consegna confermata'}], altre: false }); await rinnovo; });
  expect(await screen.findByText('Consegna confermata')).toBeVisible();
});
