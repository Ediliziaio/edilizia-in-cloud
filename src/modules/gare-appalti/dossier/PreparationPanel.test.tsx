import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { act,cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { MemoryRouter,useLocation } from 'react-router-dom';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { PreparationPanel } from './PreparationPanel';
import type { GareDocument,Participation } from '../types';

const state=vi.hoisted(()=>({rpc:vi.fn(),refresh:vi.fn(),analysisError:false,questionOnly:false,done:false,execution:undefined as {status:string;message:string;lease_expires_at:string;progress:number}|undefined,docs:[] as GareDocument[],local:vi.fn()}));
const source={id:'source',sha256:'hash',name:'Disciplinare.pdf',tender_id:'tender',category:'fonte'};
const citation={document_id:'source',document_name:'Disciplinare.pdf',sha256:'hash',quote:'È richiesta la domanda di partecipazione.',page:15,section:'Documentazione',grounded:true};
const run={id:'run',status:'waiting_review',snapshot:{sources:[source]},steps:{inventory:{status:'done'}},result:{analysis_ids:['job'],questions:[{id:'raw',title:'OCCUPATI',detail:'Domanda del modulo',area:'moduli'}],warnings:['Limite tecnico da approfondire']}};
vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({canEdit:true,data:{documents:[source,...state.docs],requirements:[] as unknown[],documentRequests:[] as unknown[]},refresh:state.refresh,api:{local:state.local,companyId:'company',client:{rpc:state.rpc,from:(_table:string)=>({select:()=>({eq:()=>({order:()=>({limit:async()=>({data:[{...run,status:state.done?'done':run.status,...state.execution}],error:null as null})})}),in:async()=>({data:state.analysisError?null:[{id:'job',input:{},result:{requirements:state.questionOnly?[{id:'question',description:'Deve subappaltare',citation:{...citation,document_name:'DGUEREQUEST.pdf',quote:'L’operatore intende subappaltare parte del contratto a terzi?'}}]:[],required_documents:[{id:'proposal',title:'Domanda di partecipazione',citation}]}}],error:state.analysisError?Error('Non disponibile'):null})})})}}})}));
vi.mock('../reader/SourceReader',()=>({SourceReader:():null=>null}));
let client:QueryClient;
beforeEach(()=>{state.analysisError=false;state.questionOnly=false;state.done=false;state.execution=undefined;state.docs=[];state.local.mockReset().mockResolvedValue({});state.rpc.mockReset().mockResolvedValue({error:null});state.refresh.mockReset().mockResolvedValue(undefined);client=new QueryClient({defaultOptions:{queries:{retry:false}}});});
afterEach(()=>{cleanup();client.clear();vi.restoreAllMocks();});
function Location(){const location=useLocation();return <output aria-label="URL">{location.search}</output>;}
function mount(){render(<QueryClientProvider client={client}><MemoryRouter><PreparationPanel participation={{id:'participation',tender_id:'tender'} as Participation}/><Location/></MemoryRouter></QueryClientProvider>);}
it('mostra il worker fino alla scadenza e permette una nuova analisi se il perimetro della ripresa è cambiato',async()=>{
 const deadline=Date.now()+60_000;
 state.execution={status:'running',message:'Lettura delle fonti',lease_expires_at:new Date(deadline).toISOString(),progress:37};
 mount();await screen.findByRole('heading',{name:'Elaborazione in corso'});
 expect(screen.getByRole('button',{name:'Interrompi'})).toBeVisible();
 await waitFor(()=>expect(client.isFetching()).toBe(0));
 const queryKey=['gare','company','preparation','participation'];
 const before=client.getQueryData(queryKey);
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
 vi.spyOn(Date,'now').mockReturnValue(deadline+1);
 await act(async()=>{await client.refetchQueries({queryKey});});
 expect(client.getQueryData(queryKey)).toBe(before);
 await screen.findByRole('heading',{name:'Elaborazione interrotta'});
 expect(screen.getByText(/37%/)).toBeVisible();
 expect(state.local).not.toHaveBeenCalled();
 state.local.mockRejectedValueOnce(Object.assign(Error('Fonti, patrimonio o perimetro sono cambiati: avvia una nuova preparazione.'),{status:409}));
 fireEvent.click(screen.getByRole('button',{name:'Riprendi dai passaggi salvati'}));
 await waitFor(()=>expect(state.local).toHaveBeenCalledWith('preparation','resume',expect.objectContaining({id:'run',participation_id:'participation'})));
 expect(await screen.findByRole('alert')).toHaveTextContent(/patrimonio o perimetro sono cambiati/);
 fireEvent.click(screen.getByRole('button',{name:'Nuova analisi'}));
 await waitFor(()=>expect(state.local).toHaveBeenCalledWith('preparation','start',expect.objectContaining({
  participation_id:'participation',force:true,operation_id:expect.any(String),
 })));
 expect(state.local.mock.calls.find(call=>call[1]==='start')?.[2]).not.toHaveProperty('base_run_id');
});

it('riusa il riferimento di una nuova analisi se la prima risposta viene persa',async()=>{
 state.local.mockRejectedValueOnce(Error('Connessione interrotta')).mockResolvedValue({id:'new-run'});
 mount();await screen.findByRole('button',{name:'Fonti e dettagli dell’analisi'});
 fireEvent.click(screen.getByRole('button',{name:'Fonti e dettagli dell’analisi'}));
 fireEvent.click(screen.getByRole('button',{name:'Nuova analisi'}));
 await screen.findByRole('alert');
 fireEvent.click(screen.getByRole('button',{name:'Nuova analisi'}));
 await waitFor(()=>expect(state.local).toHaveBeenCalledTimes(2));
 const [first,second]=state.local.mock.calls.map(call=>call[2]);
 expect(first.operation_id).toMatch(/^[a-f0-9-]{36}$/);
 expect(second.operation_id).toBe(first.operation_id);
});
it('nasconde il dettaglio grezzo e richiede una selezione esplicita prima di applicare le proposte',async()=>{
 mount();await screen.findByRole('heading',{name:'Rivedi 1 proposta per questa gara'});
 expect(screen.queryByText('OCCUPATI')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Rivedi proposte'}));
 expect(screen.getByRole('button',{name:'Aggiungi 0 proposte al fascicolo'})).toBeDisabled();
 fireEvent.click(screen.getByText('Leggi la fonte · pagina 15'));
 expect(screen.getByText(citation.quote)).toBeVisible();
 fireEvent.click(screen.getByRole('checkbox',{name:'Proposta di documento Domanda di partecipazione'}));
 fireEvent.click(screen.getByRole('checkbox',{name:'Ho riletto le fonti delle proposte selezionate'}));
 fireEvent.click(screen.getByRole('button',{name:'Aggiungi 1 proposte al fascicolo'}));
 await waitFor(()=>expect(state.rpc).toHaveBeenCalledWith('gare_apply_ai_proposals',{jid:'job',requirement_ids:[],document_ids:['proposal']}));
});
it('mantiene le domande e i limiti disponibili nel dettaglio senza occupare il riepilogo',async()=>{
 mount();await screen.findByRole('button',{name:'Rivedi proposte'});
 fireEvent.click(screen.getByRole('button',{name:'Fonti e dettagli dell’analisi'}));
 expect(screen.getByText('OCCUPATI')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'← Torna al riepilogo'}));
 expect(screen.queryByText('OCCUPATI')).not.toBeInTheDocument();
});
it('non interpreta un errore di lettura come assenza di proposte',async()=>{
 state.analysisError=true;mount();
 await screen.findByRole('heading',{name:'Le proposte non sono disponibili'});
 expect(screen.getByRole('button',{name:'Rivedi proposte'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Ricarica proposte'})).toBeVisible();
 expect(screen.queryByRole('link',{name:'Compila i moduli'})).not.toBeInTheDocument();
});

it('una domanda DGUE non può essere selezionata come obbligo, neppure con seleziona tutte',async()=>{
 state.questionOnly=true;mount();await screen.findByRole('heading',{name:'Rivedi 2 proposte per questa gara'});
 fireEvent.click(screen.getByRole('button',{name:'Rivedi proposte'}));
 expect(screen.getByRole('checkbox',{name:'Proposta di requisito Deve subappaltare'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Seleziona tutte'}));
 expect(screen.getByRole('checkbox',{name:'Proposta di requisito Deve subappaltare'})).not.toBeChecked();
 expect(screen.getByRole('button',{name:'Aggiungi 1 proposte al fascicolo'})).toBeEnabled();
});
it('conclude l’analisi con una nota senza applicare automaticamente le proposte e conduce ai moduli',async()=>{
 mount();await screen.findByRole('heading',{name:'Rivedi 1 proposta per questa gara'});
 fireEvent.click(screen.getByRole('button',{name:'Rivedi proposte'}));
 fireEvent.click(screen.getByRole('button',{name:'Concludi analisi e passa ai moduli'}));
 const note='Proposte confrontate con le fonti e lasciate fuori in questa prova.';
 fireEvent.change(screen.getByRole('textbox',{name:/Risultati verificati, elementi applicati e attività ancora da completare/}),{target:{value:note}});
 fireEvent.click(screen.getByRole('checkbox',{name:'Ho controllato i risultati; questa verifica non dichiara pronta o presentata l’offerta'}));
 fireEvent.click(screen.getByRole('button',{name:'Registra revisione'}));
 await waitFor(()=>expect(state.local).toHaveBeenCalledWith('preparation','complete',{id:'run',note,confirmed:true}));
 expect(state.rpc).not.toHaveBeenCalled();
 await waitFor(()=>expect(screen.getByLabelText('URL')).toHaveTextContent('prepara_vista=moduli'));
});

it('il profilo portale del DGUE non rimanda ai moduli completi e i questionari parziali non contano come bozze',async()=>{
 state.done=true;
 state.docs=[
  {id:'word',name:'Modulo.docx',participation_id:'participation',category:'amministrativa',unresolved_fields:0},
  {id:'xml',name:'Response.xml',participation_id:'participation',category:'amministrativa',unresolved_fields:1,generation_snapshot:{dgue_case_id:'case',source_id:'source'}},
  {id:'working',name:'Questionario.json',participation_id:'participation',category:'amministrativa',unresolved_fields:9,generation_snapshot:{answers:{}}},
 ] as unknown as GareDocument[];
 mount();await screen.findByRole('heading',{name:'Le bozze sono pronte da leggere'});
 expect(screen.getByRole('link',{name:'Apri revisione'})).toHaveAttribute('href','/azienda/gare/partecipazioni/participation?tab=panoramica&fase_lavoro=revisiona');
 expect(screen.queryByRole('link',{name:'Compila i moduli'})).not.toBeInTheDocument();
 expect(screen.getByText('Compatibilità del DGUE con il portale ancora da verificare in revisione.')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Fonti e dettagli dell’analisi'}));
 expect(screen.getByText(/proposte non aggiunte/)).toBeVisible();
 expect(screen.getByRole('heading',{name:/Rilievi dell’analisi salvata/})).toBeVisible();
});
it('un DGUE con dati incompleti riapre il suo operatore e la sua Request',async()=>{
 state.done=true;state.docs=[{id:'xml',name:'Response.xml',participation_id:'participation',category:'amministrativa',unresolved_fields:2,generation_snapshot:{dgue_case_id:'case',source_id:'source'}}] as unknown as GareDocument[];
 mount();await screen.findByRole('heading',{name:'Completa il DGUE'});
 const href=screen.getByRole('link',{name:'Riprendi DGUE'}).getAttribute('href')!;
 expect(href).toContain('prepara_vista=dgue');expect(href).toContain('request=source');expect(href).toContain('caso=case');
 expect(screen.queryByRole('link',{name:'Compila i moduli'})).not.toBeInTheDocument();
});
it('i veri campi mancanti in un modulo mantengono il passaggio alla compilazione',async()=>{
 state.done=true;state.docs=[{id:'word',name:'Modulo.docx',participation_id:'participation',category:'amministrativa',unresolved_fields:1}] as unknown as GareDocument[];
 mount();await screen.findByRole('heading',{name:'Completa i moduli'});
 expect(screen.getByRole('link',{name:'Compila i moduli'})).toHaveAttribute('href','/azienda/gare/partecipazioni/participation?tab=panoramica&fase_lavoro=prepara&prepara_vista=moduli');
});
