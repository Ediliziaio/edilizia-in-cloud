import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { CollegaRicezioneAutonomaFattura } from '@/components/fatturazione/CollegaRicezioneAutonomaFattura';
const state=vi.hoisted(()=>({rpc:vi.fn(),userId:'utente'}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:state.userId}})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:state.rpc}}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=> (s:string)=>s}));
const page={servizio_pronto:true,documento_compatibile:true,riga:{numero:'1',descrizione:'Guarnizione fattura',codice:'A',unita:'m',residuo:4,prezzo_unitario:10},candidati:[{ricezione_id:'rec',receipt_date:'2026-11-30',description:'Guarnizione ricevuta',sku:'A',unit_of_measure:'m',oda_number:'ODA-1',residuo_ricezione:6,compatibile:true,unita_da_verificare:false}],altra_pagina:false};
function apri(abilitato=true){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});return render(<QueryClientProvider client={client}><CollegaRicezioneAutonomaFattura companyId="az" fatturaId="fatt" righe={[{numero_linea:1,descrizione:'Guarnizione fattura'}]} abilitato={abilitato}/></QueryClientProvider>);}
async function scegli(){fireEvent.click(screen.getByRole('button',{name:'Collega ricezione senza DDT'}));fireEvent.click(screen.getByRole('button',{name:/Guarnizione fattura/}));}
beforeEach(()=>{sessionStorage.clear();state.userId='utente';state.rpc.mockReset();state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:page,error:null}:{data:{},error:null});});
afterEach(()=>cleanup());
it('senza permessi non mostra azioni né legge dati',()=>{apri(false);expect(screen.queryByText('Collega ricezione senza DDT')).not.toBeInTheDocument();expect(state.rpc).not.toHaveBeenCalled();});
it('distingue due ricezioni dello stesso articolo e giorno con un riferimento consultabile',async()=>{
 const first={...page.candidati[0],ricezione_id:'a1234567-0000-4000-8000-000000000001'};
 const second={...first,ricezione_id:'b1234567-0000-4000-8000-000000000002'};
 state.rpc.mockResolvedValue({data:{...page,candidati:[first,second]},error:null});apri();await scegli();
 expect(await screen.findByTitle(first.ricezione_id)).toHaveTextContent('a1234567');
 expect(screen.getByTitle(second.ricezione_id)).toHaveTextContent('b1234567');
});
it('servizio mancante o incompleto lascia una schermata recuperabile senza operazioni',async()=>{
 state.rpc.mockResolvedValue({data:null,error:{code:'PGRST202'}});apri();await scegli();expect(await screen.findByText(/Lettura non disponibile/)).toBeInTheDocument();expect(screen.getByRole('button',{name:'Riprova'})).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Collega'})).not.toBeInTheDocument();
});
it('richiede conferma esplicita, mostra i residui e salva la richiesta',async()=>{
 apri();await scegli();expect(await screen.findByText(/Residuo fattura/)).toHaveTextContent('4');expect(screen.getByText(/Residuo ricezione/)).toHaveTextContent('6');
 const send=screen.getByRole('button',{name:'Collega'});expect(send).toBeDisabled();fireEvent.click(screen.getByRole('checkbox'));fireEvent.change(screen.getByLabelText('Quantità da collegare'),{target:{value:'5'}});fireEvent.click(send);expect(await screen.findByRole('alert')).toHaveTextContent('entrambi i residui');
 fireEvent.change(screen.getByLabelText('Quantità da collegare'),{target:{value:'3'}});fireEvent.click(send);
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('fattura_collega_ricezione_autonoma',expect.objectContaining({p_riga:'1',p_ricezione:'rec',p_quantita:3,p_conferma_identita:true,p_request_id:expect.any(String)})));
 expect(await screen.findByText('Collegamento registrato senza creare un nuovo carico.')).toBeInTheDocument();
});
it('errore incerto mantiene payload e chiave e riprova la richiesta identica',async()=>{
 let tentativi=0;state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:page,error:null}:++tentativi===1?{data:null,error:{code:'NETWORK'}}:{data:{},error:null});
 apri();await scegli();await screen.findByText(/Residuo fattura/);fireEvent.click(screen.getByRole('checkbox'));fireEvent.change(screen.getByLabelText('Quantità da collegare'),{target:{value:'3'}});fireEvent.click(screen.getByRole('button',{name:'Collega'}));
 fireEvent.click(await screen.findByRole('button',{name:'Verifica richiesta precedente'}));
 await waitFor(()=>expect(state.rpc.mock.calls.filter(([name])=>name==='fattura_collega_ricezione_autonoma')).toHaveLength(2));
 const calls=state.rpc.mock.calls.filter(([name])=>name==='fattura_collega_ricezione_autonoma');expect(calls[0][1]).toEqual(calls[1][1]);
 await waitFor(()=>expect(sessionStorage.getItem('eic:fattura-ricezione-autonoma:az:fatt:utente')).toBeNull());
});
it('conflitto definitivo permette di aggiornare o riprovare con la stessa chiave',async()=>{
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:page,error:null}:{data:null,error:{code:'PT409'}});
 apri();await scegli();await screen.findByText(/Residuo fattura/);fireEvent.click(screen.getByRole('checkbox'));fireEvent.change(screen.getByLabelText('Quantità da collegare'),{target:{value:'3'}});fireEvent.click(screen.getByRole('button',{name:'Collega'}));
 fireEvent.click(await screen.findByRole('button',{name:'Aggiorna e modifica richiesta'}));
 expect(sessionStorage.getItem('eic:fattura-ricezione-autonoma:az:fatt:utente')).toBeNull();
});
it('mostra le quote attive e richiede motivo e conferma per rettificare un abbinamento errato',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:{data:{},error:null});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));
 expect(screen.getByText(/Scegli se correggere un abbinamento errato/)).toBeInTheDocument();
 const send=screen.getByRole('button',{name:'Registra rettifica'});expect(send).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'2'}});fireEvent.change(screen.getByLabelText('Motivo della rettifica'),{target:{value:'Abbinamento errato'}});fireEvent.click(screen.getByLabelText('Confermo che questo collegamento era errato.'));fireEvent.click(send);
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('fattura_rettifica_ricezione_autonoma',expect.objectContaining({p_quota:'quota',p_quantita:2,p_motivo:'Abbinamento errato',p_nota:null,p_nota_riga:null,p_request_id:expect.any(String)})));
 expect(await screen.findByText('Rettifica registrata senza modificare il carico originario.')).toBeInTheDocument();
});
it('esito incerto della rettifica resta riprendibile anche se la quota non compare più',async()=>{
 const payload: { p_quota: string; p_quantita: number; p_motivo: string; p_nota: string | null; p_nota_riga: string | null; p_conferma_identita: boolean } = {p_quota:'quota',p_quantita:2,p_motivo:'Errore',p_nota:null,p_nota_riga:null,p_conferma_identita:false};
 sessionStorage.setItem('eic:rettifica-fattura-ricezione:az:fatt:utente',JSON.stringify({id:'stessa-chiave',contenuto:JSON.stringify(payload)}));
 apri();fireEvent.click(screen.getByRole('button',{name:'Collega ricezione senza DDT'}));fireEvent.click(screen.getByRole('button',{name:'Verifica rettifica precedente'}));
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('fattura_rettifica_ricezione_autonoma',expect.objectContaining({...payload,p_request_id:'stessa-chiave'})));
 await waitFor(()=>expect(sessionStorage.getItem('eic:rettifica-fattura-ricezione:az:fatt:utente')).toBeNull());
});
it('mantiene la posizione originale delle righe anche se un elemento non è leggibile',async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><CollegaRicezioneAutonomaFattura companyId="az" fatturaId="fatt" righe={[null,{descrizione:'Seconda riga'}]} abilitato /></QueryClientProvider>);
 fireEvent.click(screen.getByRole('button',{name:'Collega ricezione senza DDT'}));
 expect(screen.getByRole('button',{name:'2 · Seconda riga'})).toHaveAttribute('aria-pressed','false');
});
it('nota credito: mostra righe autorizzate, richiede identità e rispetta entrambi i residui',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 const nota={nota_id:'nota',numero_fattura:'NC-1',data_fattura:'2026-11-30',posizione:1,riga:'1',descrizione:'Guarnizione',codice:'A',unita:'m',residuo:2};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:name==='fattura_ricezione_note_candidati'?{data:{unita_da_verificare:false,candidati:[nota],altra_pagina:false},error:null}:{data:{},error:null});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));
 fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});
 fireEvent.click(await screen.findByRole('radio'));fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'3'}});fireEvent.change(screen.getByLabelText('Motivo della rettifica'),{target:{value:'Storno merce'}});
 const button=screen.getByRole('button',{name:'Registra rettifica'});expect(button).toBeDisabled();fireEvent.click(screen.getByLabelText('Ho verificato che la nota di credito riguarda lo stesso articolo della quota.'));fireEvent.click(button);
 expect(await screen.findByRole('alert')).toHaveTextContent('quantità valida');
 fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'2'}});fireEvent.click(button);
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('fattura_rettifica_ricezione_autonoma',expect.objectContaining({p_quota:'quota',p_quantita:2,p_nota:'nota',p_nota_riga:'1',p_conferma_identita:true,p_request_id:expect.any(String)})));
});
it('nota credito: se la lettura note manca non consente invio',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:{data:null,error:{code:'PGRST202'}});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});
 expect(await screen.findByText(/Lettura note non disponibile/)).toBeInTheDocument();expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeDisabled();
});
it('due rettifiche parziali consecutive aggiornano il residuo della nota prima del secondo invio',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};let residuo=2;
 const nota=()=>({nota_id:'nota',numero_fattura:'NC-1',data_fattura:'2026-11-30',posizione:1,riga:'1',descrizione:'Guarnizione',codice:'A',unita:'m',residuo});
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:name==='fattura_ricezione_note_candidati'?{data:{unita_da_verificare:false,candidati:[nota()],altra_pagina:false},error:null}:(residuo--,{data:{},error:null}));
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});
 fireEvent.click(await screen.findByRole('radio'));fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'1'}});fireEvent.change(screen.getByLabelText('Motivo della rettifica'),{target:{value:'Primo storno'}});fireEvent.click(screen.getByLabelText('Ho verificato che la nota di credito riguarda lo stesso articolo della quota.'));fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
 await screen.findByText('Rettifica registrata senza modificare il carico originario.');
 await waitFor(()=>expect(screen.getByText(/Residuo nota: 1 m/)).toBeInTheDocument());
 fireEvent.click(screen.getByRole('radio'));fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'2'}});fireEvent.change(screen.getByLabelText('Motivo della rettifica'),{target:{value:'Secondo storno'}});fireEvent.click(screen.getByLabelText('Ho verificato che la nota di credito riguarda lo stesso articolo della quota.'));fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('quantità valida');
 expect(state.rpc.mock.calls.filter(([name])=>name==='fattura_rettifica_ricezione_autonoma')).toHaveLength(1);
});
it('se arriva un DDT mantiene visibile la quota e consente rettifica, senza proporre nuovi collegamenti',async()=>{
 const p={...page,candidati:[{...page.candidati[0],puo_collegare:false,quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:{data:{},error:null});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));
 expect(screen.getByText(/collegata a un DDT/)).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Collega'})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeInTheDocument();
});
it('mostra quantità e motivo delle quote interamente rettificate senza offrire una seconda rettifica',async()=>{
 const p={...page,candidati:[{...page.candidati[0],puo_collegare:false,quote:[{quota_id:'quota',quantita:4,residuo:0,prezzo_unitario:10,rettifiche:[{quantita:4,motivo:'Abbinamento errato',created_at:'2026-11-30',nota_credito_id:null as string | null,nota_credito_riga:null as string | null}]}]}]};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:{data:{},error:null});apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));
 expect(screen.getByText('Collegamento interamente rettificato.')).toBeInTheDocument();expect(screen.getByText(/Abbinamento errato/)).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Registra rettifica'})).not.toBeInTheDocument();
});
it('ricezione con unità storica mancante richiede verifica e non è collegabile',async()=>{
 const p={...page,candidati:[{...page.candidati[0],unita_da_verificare:true}]};state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:{data:{},error:null});apri();await scegli();
 expect(await screen.findByText('Unità storica non verificata: serve una verifica separata.')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Collega'})).not.toBeInTheDocument();
});
it('nota credito su unità storica non verificata spiega il blocco e non permette invio',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:name==='fattura_ricezione_note_candidati'?{data:{unita_da_verificare:true,candidati:[]},error:null}:{data:{},error:null});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});
 expect(await screen.findByText('Unità storica non verificata: serve una verifica separata.')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeDisabled();
});
it('RPC note vecchia senza prova snapshot non mostra note e consente la rettifica manuale',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 const nota={nota_id:'nota',numero_fattura:'NC-1',data_fattura:'2026-11-30',posizione:1,riga:'1',descrizione:'Guarnizione',codice:'A',unita:'m',residuo:2};
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:name==='fattura_ricezione_note_candidati'?{data:{candidati:[nota],altra_pagina:false},error:null}:{data:{},error:null});
 apri();await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});
 expect(await screen.findByText(/Lettura note non disponibile/)).toBeInTheDocument();expect(screen.queryByRole('radio')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'manuale'}});fireEvent.change(screen.getByLabelText('Quantità da rettificare'),{target:{value:'1'}});fireEvent.change(screen.getByLabelText('Motivo della rettifica'),{target:{value:'Errore'}});fireEvent.click(screen.getByLabelText('Confermo che questo collegamento era errato.'));fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('fattura_rettifica_ricezione_autonoma',expect.objectContaining({p_nota:null,p_nota_riga:null,p_quantita:1})));
});
it('se la lettura note perde la prova, annulla la selezione già effettuata',async()=>{
 const p={...page,candidati:[{...page.candidati[0],quote:[{quota_id:'quota',quantita:4,residuo:3,prezzo_unitario:10}]}]};
 const nota={nota_id:'nota',numero_fattura:'NC-1',data_fattura:'2026-11-30',posizione:1,riga:'1',descrizione:'Guarnizione',codice:'A',unita:'m',residuo:2};let aggiornata=true;
 state.rpc.mockImplementation(async (name:string)=>name==='fattura_ricezioni_autonome_candidati'?{data:p,error:null}:name==='fattura_ricezione_note_candidati'?{data:{...(aggiornata?{unita_da_verificare:false}:{}),candidati:[nota],altra_pagina:false},error:null}:{data:{},error:null});
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});render(<QueryClientProvider client={client}><CollegaRicezioneAutonomaFattura companyId="az" fatturaId="fatt" righe={[{numero_linea:1,descrizione:'Guarnizione fattura'}]} abilitato /></QueryClientProvider>);
 await scegli();fireEvent.click(await screen.findByText(/Collegato alla fattura/));fireEvent.change(screen.getByLabelText('Tipo di rettifica'),{target:{value:'nota'}});fireEvent.click(await screen.findByRole('radio'));fireEvent.click(screen.getByLabelText('Ho verificato che la nota di credito riguarda lo stesso articolo della quota.'));
 expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeEnabled();aggiornata=false;await client.invalidateQueries({queryKey:['fattura-ricezione-note']});
 expect(await screen.findByText(/Lettura note non disponibile/)).toBeInTheDocument();await waitFor(()=>expect(screen.getByRole('button',{name:'Registra rettifica'})).toBeDisabled());expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});
it('al cambio utente riparte con stato e richieste isolate per il nuovo profilo',async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 const pannello=()=> <QueryClientProvider client={client}><CollegaRicezioneAutonomaFattura companyId="az" fatturaId="fatt" righe={[{numero_linea:1,descrizione:'Guarnizione fattura'}]} abilitato /></QueryClientProvider>;
 const vista=render(pannello());await scegli();await screen.findByText(/Residuo fattura/);fireEvent.click(screen.getByRole('checkbox'));fireEvent.change(screen.getByLabelText('Quantità da collegare'),{target:{value:'3'}});
 sessionStorage.setItem('eic:fattura-ricezione-autonoma:az:fatt:utente2',JSON.stringify({id:'utente2-key',contenuto:JSON.stringify({p_fattura:'fatt',p_riga:'1',p_ricezione:'rec',p_quantita:2,p_conferma_identita:true})}));
 state.userId='utente2';vista.rerender(pannello());expect(screen.queryByText(/Residuo fattura/)).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Collega ricezione senza DDT'}));
 expect(screen.getByText('Una richiesta precedente ha esito incerto.')).toBeInTheDocument();expect(screen.getByLabelText('Riga fattura')).toBeDisabled();
});
