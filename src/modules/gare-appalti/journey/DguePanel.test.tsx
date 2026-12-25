import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DguePanel } from './DguePanel';
import type { Participation } from '../types';

const state = vi.hoisted(() => ({ local: vi.fn(), refresh: vi.fn() }));
vi.mock('../WorkspaceContext', () => {
  const context = {
    api: { companyId: 'company', local: state.local }, canEdit: true,
    member: { user_id: 'editor' }, refresh: state.refresh,
    data: { documents: [{ id: 'source', tender_id: 'tender', category: 'fonte', name: 'Request.xml' }], journeys: [] as unknown[], lots: [] as unknown[] },
  };
  return { useWorkspace: () => context };
});
vi.mock('../office/DgueCases', () => ({ DgueCases: (): null => null }));
vi.mock('../review/ReviewDialog', () => ({ ReviewDialog: (): null => null }));

const request = {
  questions: [{ id: 'q', label: 'Informazione della prova', criterion: 'Criterio', criterion_id: 'c', group_key: 'g', type: 'DESCRIPTION', supported: true, conditions: [] as unknown[] }],
  groups: [{ key: 'g', instructions: [] as unknown[], repeatable: false }], warnings: [] as unknown[], lots: [{ id: 'LOT-1', label: 'Lotto 1' }], drafts: [] as unknown[], can_generate: true,
};
const currentCase = {
  id: 'case', subject_id: 'subject', source_id: 'source', revision: 5, role: 'SC',
  identity: { name: 'Impresa sintetica', tax_id: 'LAB-NON-REALE', signer: 'Mario Prova', country: 'IT' },
  answers: { q: 'Risposta salvata' }, repetitions: {}, lot_ids: ['LOT-1'],
};
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: vi.fn((key: string, value: string) => storage.set(key, value)), removeItem: (key: string) => storage.delete(key) });
  state.local.mockReset().mockImplementation(async (_service, operation, body) => {
    if (operation === 'dgue-inspect') return request;
    if (operation === 'case-list') return [currentCase];
    if (operation === 'case-save') return { ...currentCase, answers: body.answers, revision: 6 };
    if (operation === 'case-check') return { items: [], complete: 1, inactive: 0, pending: 0, can_compile: true };
    throw Error(`Operazione inattesa: ${operation}`);
  });
  state.refresh.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function mount() {
  render(<MemoryRouter initialEntries={['/?prepara_vista=dgue&request=source&caso=case']}><DguePanel participation={{ id: 'participation', tender_id: 'tender' } as Participation}/></MemoryRouter>);
  await screen.findByDisplayValue('Risposta salvata');
}
it('controlla il DGUE già salvato senza incrementare la revisione del caso o rigenerare il file', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Controlla risposte' }));
  await waitFor(() => expect(state.local).toHaveBeenCalledWith('office', 'case-check', expect.objectContaining({ id: 'case', expected_revision: 5 })));
  expect(state.local.mock.calls.some(call => ['case-save', 'case-compile'].includes(call[1]))).toBe(false);
});
it('salva prima le risposte modificate e controlla la nuova revisione senza generare una Response', async () => {
  await mount();
  fireEvent.change(screen.getByRole('textbox', { name: 'Informazione della prova · Risposta testuale' }), { target: { value: 'Risposta modificata in prova' } });
  fireEvent.click(screen.getByRole('button', { name: 'Controlla risposte' }));
  await waitFor(() => expect(state.local).toHaveBeenCalledWith('office', 'case-check', expect.objectContaining({ expected_revision: 6 })));
  const operations = state.local.mock.calls.filter(call => ['case-save', 'case-check', 'case-compile'].includes(call[1])).map(call => call[1]);
  expect(operations).toEqual(['case-save', 'case-check']);
  expect(state.local.mock.calls.find(call => call[1] === 'case-save')?.[2].answers.q).toBe('Risposta modificata in prova');
});

it('un conflitto concorrente conserva i valori in una copia e permette di riaprire il caso aggiornato',async()=>{
 const original=state.local.getMockImplementation()!;let reads=0;
 state.local.mockImplementation(async(service,operation,body)=>{
  if(operation==='case-list')return [{...currentCase,revision:++reads===1?5:6,answers:{q:reads===1?'Risposta salvata':'Risposta dell’altro terminale'}}];
  if(operation==='case-save')throw Error('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
  return original(service,operation,body);
 });
 await mount();
 fireEvent.change(screen.getByRole('textbox',{name:'Informazione della prova · Risposta testuale'}),{target:{value:'Valori locali da non perdere'}});
 fireEvent.click(screen.getByRole('button',{name:'Controlla risposte'}));
 await screen.findByText('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
 fireEvent.click(screen.getByRole('button',{name:'Conserva copia e ricarica caso'}));
 await screen.findByDisplayValue('Risposta dell’altro terminale');
 const writes=vi.mocked(localStorage.setItem).mock.calls;
 expect(writes.some(([key,value])=>key.includes(':backup:case:')&&JSON.parse(value).answers.q==='Valori locali da non perdere')).toBe(true);
 expect(state.local.mock.calls.filter(call=>call[1]==='case-save')).toHaveLength(1);
 expect(state.local.mock.calls.some(call=>call[1]==='case-compile')).toBe(false);
});

it('non sostituisce i valori locali se il browser non riesce a conservare la copia di recupero',async()=>{
 const original=state.local.getMockImplementation()!;
 state.local.mockImplementation(async(service,operation,body)=>{
  if(operation==='case-save')throw Error('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
  return original(service,operation,body);
 });
 await mount();
 fireEvent.change(screen.getByRole('textbox',{name:'Informazione della prova · Risposta testuale'}),{target:{value:'Valori da conservare anche senza spazio'}});
 fireEvent.click(screen.getByRole('button',{name:'Controlla risposte'}));
 await screen.findByText('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
 vi.mocked(localStorage.setItem).mockImplementation(()=>{throw Error('Quota superata');});
 fireEvent.click(screen.getByRole('button',{name:'Conserva copia e ricarica caso'}));
 await screen.findByText('Impossibile conservare la copia nel browser. Scarica i valori di lavoro prima di ricaricare.');
 expect(screen.getByDisplayValue('Valori da conservare anche senza spazio')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Scarica copia conservata'})).toBeTruthy();
 expect(state.local.mock.calls.filter(call=>call[1]==='case-list')).toHaveLength(1);
 expect(state.local.mock.calls.some(call=>call[1]==='case-compile')).toBe(false);
});

it('se il ricaricamento del caso fallisce mantiene i valori e la copia per riprovare',async()=>{
 const original=state.local.getMockImplementation()!;let reads=0;
 state.local.mockImplementation(async(service,operation,body)=>{
  if(operation==='case-save')throw Error('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
  if(operation==='case-list'&&++reads>1)throw Error('Servizio temporaneamente non disponibile');
  return original(service,operation,body);
 });
 await mount();
 fireEvent.change(screen.getByRole('textbox',{name:'Informazione della prova · Risposta testuale'}),{target:{value:'Valori conservati senza collegamento'}});
 fireEvent.click(screen.getByRole('button',{name:'Controlla risposte'}));
 await screen.findByText('Il fascicolo DGUE è cambiato: salva una copia e ricarica');
 fireEvent.click(screen.getByRole('button',{name:'Conserva copia e ricarica caso'}));
 await screen.findByText('Servizio temporaneamente non disponibile');
 expect(screen.getByDisplayValue('Valori conservati senza collegamento')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Conserva copia e ricarica caso'}).hasAttribute('disabled')).toBe(false);
 expect(vi.mocked(localStorage.setItem).mock.calls.some(([key,value])=>key.includes(':backup:case:')&&JSON.parse(value).answers.q==='Valori conservati senza collegamento')).toBe(true);
 expect(state.local.mock.calls.some(call=>call[1]==='case-compile')).toBe(false);
});

it('mostra il rilievo sui lotti e porta alla checklist senza selezionarli',async()=>{
 const original=state.local.getMockImplementation()!;
 state.local.mockImplementation(async(service,operation,body)=>{
  if(operation==='case-list')return [{...currentCase,lot_ids:[]}];
  if(operation==='case-check')return {items:[{id:'scope:lots',state:'invalid',error:'Confermare i lotti effettivi della Request'}],complete:1,inactive:0,pending:1,can_compile:false};
  return original(service,operation,body);
 });
 await mount();
 fireEvent.click(screen.getByRole('button',{name:'Controlla risposte'}));
 const report=await screen.findByRole('region',{name:'Risultati del controllo DGUE'});
 const finding=within(report).getByRole('button',{name:/Lotti a cui partecipate.*Confermare i lotti effettivi/});
 expect(screen.getByRole('button',{name:'Crea il file DGUE'})).toBeDisabled();
 fireEvent.click(finding);
 const lot=screen.getByRole('checkbox',{name:'Lotto 1'});
 await waitFor(()=>expect(lot).toHaveFocus());
 expect(lot).not.toBeChecked();
 expect(state.local.mock.calls.some(call=>['case-save','case-compile'].includes(call[1]))).toBe(false);
});

it('apre il criterio e indica solo il campo della ripetizione segnalata',async()=>{
 const original=state.local.getMockImplementation()!;
 const repeated={...request.questions[0],id:'Q2',label:'Dettaglio della prova',criterion:'Requisiti ripetibili',criterion_id:'c2',group_key:'g:0:0'};
 state.local.mockImplementation(async(service,operation,body)=>{
  if(operation==='dgue-inspect')return {...request,questions:[...request.questions,repeated],groups:[...request.groups,{key:'g:0:0',criterion:'Requisiti ripetibili',criterion_id:'c2',instructions:[],repeatable:true,question_ids:['Q2']}]};
  if(operation==='case-list')return [{...currentCase,answers:{...currentCase.answers,Q2:'Dato originale'},repetitions:{'g:0:0':[{Q2:'Prima aggiunta'},{}]}}];
  if(operation==='case-check')return {items:[{id:'g:0:0:2:Q2',question_id:'Q2',repeat_group:'g:0:0',occurrence:2,state:'invalid',error:'Risposta obbligatoria'}],complete:3,inactive:0,pending:1,can_compile:false};
  return original(service,operation,body);
 });
 await mount();
 fireEvent.click(screen.getByRole('button',{name:'Controlla risposte'}));
 const report=await screen.findByRole('region',{name:'Risultati del controllo DGUE'});
 fireEvent.click(within(report).getByRole('button',{name:/Dettaglio della prova.*voce aggiunta 2.*Risposta obbligatoria/i}));
 const field=document.getElementById('dgue-repeat-g:0:0:2:Q2')!;
 expect(field.closest('details')).toHaveAttribute('open');
 const control=within(field).getByRole('textbox',{name:'Dettaglio della prova · Risposta testuale'});
 await waitFor(()=>expect(control).toHaveFocus());
 expect(control).toHaveValue('');
 expect(within(field).getByRole('alert')).toHaveTextContent('Risposta obbligatoria');
 expect(document.getElementById('dgue-repeat-g:0:0:1:Q2')).not.toHaveTextContent('Risposta obbligatoria');
 expect(screen.getByDisplayValue('Dato originale')).toBeInTheDocument();
 expect(state.local.mock.calls.some(call=>['case-save','case-compile'].includes(call[1]))).toBe(false);
});

it('mostra una domanda per volta e tiene le risposte andando avanti e indietro',async()=>{
 const original=state.local.getMockImplementation()!;
 const second={...request.questions[0],id:'q2',label:'Sei in regola con i contributi',criterion:'Contributi',criterion_id:'c2',type:'INDICATOR'};
 state.local.mockImplementation(async(service,operation,body)=>operation==='dgue-inspect'?{...request,questions:[...request.questions,second]}:original(service,operation,body));
 await mount();
 expect(screen.queryByRole('heading',{name:second.label})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Avanti'}));
 expect(screen.getByRole('heading',{name:second.label})).toBeInTheDocument();
 expect(screen.queryByDisplayValue('Risposta salvata')).not.toBeInTheDocument();
 // Nessuna risposta scelta da sola; la scelta si può togliere.
 const yes=screen.getByRole('button',{name:'Sì'});
 expect(yes).toHaveAttribute('aria-pressed','false');
 fireEvent.click(yes);expect(yes).toHaveAttribute('aria-pressed','true');
 fireEvent.click(yes);expect(yes).toHaveAttribute('aria-pressed','false');
 fireEvent.click(screen.getByRole('button',{name:'No'}));
 fireEvent.click(screen.getByRole('button',{name:'Indietro'}));
 expect(screen.getByDisplayValue('Risposta salvata')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Salva le risposte'}));
 await waitFor(()=>expect(state.local.mock.calls.find(call=>call[1]==='case-save')?.[2].answers).toEqual({q:'Risposta salvata',q2:'false'}));
});
