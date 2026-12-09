import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SourceIntake } from './SourceIntake';
import type { GareDocument } from '../types';

const mock=vi.hoisted(()=>({local:vi.fn(),refresh:vi.fn()}));
vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({api:{companyId:'company',local:mock.local},canEdit:true,refresh:mock.refresh})}));
vi.mock('../reader/SourceReader',()=>({SourceReader:()=>null}));
const entry={key:'a',path:'Modello.docx',name:'Modello.docx',size:100,supported:true,reason:null,document_kind:'modello',imported_document_id:null as string|null};
beforeEach(()=>{mock.local.mockReset();mock.refresh.mockReset().mockResolvedValue(undefined);});
afterEach(cleanup);
it('mostra un avviso di attribuzione audit senza far ripetere l’acquisizione già completata',async()=>{
 let imported=false;
 mock.local.mockImplementation(async(_service,operation)=>{
  const entries=[{...entry,imported_document_id:imported?'document':null}];
  if(operation==='catalog')return{entries,expanded_bytes:100,failures:[]};
  if(operation==='import'){
   imported=true;
   return{entries:[{...entry,imported_document_id:'document'}],expanded_bytes:100,failures:[],audit_warnings:[{path:'Modello.docx',message:'Allegato acquisito. L’attribuzione della voce nel registro non è stata aggiornata.'}]};
  }
  throw Error(`Operazione inattesa: ${operation}`);
 });
 const cache=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={cache}><SourceIntake documents={[{id:'archive',sha256:'a'.repeat(64),name:'Originali.zip'} as GareDocument]}/></QueryClientProvider>);
 fireEvent.click(screen.getByText('Acquisizione e lettura degli originali'));
 fireEvent.click(await screen.findByRole('checkbox',{name:'Acquisisci Modello.docx',exact:true}));
 fireEvent.click(screen.getByLabelText(/Confermo gli allegati selezionati/));
 fireEvent.click(screen.getByRole('button',{name:'Acquisisci 1 allegati',exact:true}));
 const warning=await screen.findByRole('alert');
 expect(warning.textContent).toContain('Modello.docx');
 expect(warning.textContent).toContain('L’attribuzione della voce nel registro non è stata aggiornata');
 expect(screen.getByText('1 allegati acquisiti · 0 da riprovare')).toBeTruthy();
 expect((screen.getByRole('checkbox',{name:'Acquisisci Modello.docx',exact:true}) as HTMLInputElement).disabled).toBe(true);
 expect(mock.local.mock.calls.filter(call=>call[1]==='import')).toHaveLength(1);
 cache.clear();
});
