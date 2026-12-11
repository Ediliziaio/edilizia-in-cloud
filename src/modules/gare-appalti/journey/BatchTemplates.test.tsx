import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { BatchTemplates } from './BatchTemplates';
import type { Participation } from '../types';

const local = vi.hoisted(() => vi.fn());
const model = {
  id:'contract',name:'Modulo QA',format:'docx_tokens',revision:4,constraints:{},mapping:{nota:'Testo QA'},
  fields:[{key:'nota',label:'Nota',supported:true,required:true}],
};
vi.mock('../WorkspaceContext', () => ({
  useWorkspace: () => ({
    api:{local}, canEdit:true, refresh:async () => {}, member:{company:{profile:{}}},
    data:{documents:[{id:'source',tender_id:'tender',category:'fonte',name:'Modulo.docx',version:1}]},
  }),
}));
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
let root:Root;
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  local.mockReset();
});

it('la compilazione multipla invia la revisione aperta e riusa quella restituita',async()=>{
  local.mockImplementation(async(_area,route,body)=>{
    if(route==='inspect') return model;
    if(route==='fill') return {document:{id:'draft',name:'Bozza QA'},contract_revision:body.expected_revision+1};
    throw Error('Percorso non atteso');
  });
  const host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  act(()=>root.render(<MemoryRouter><BatchTemplates participation={{id:'participation',tender_id:'tender'} as Participation}/></MemoryRouter>));
  await act(async()=>host.querySelector<HTMLInputElement>('input[name=models]')!.click());
  const submit=async(label:string)=>{
    const form=[...host.querySelectorAll('form')].find(element=>element.textContent?.includes(label))!;
    await act(async()=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
  };
  await submit('Leggi i campi dei modelli selezionati');
  const category=host.querySelector<HTMLSelectElement>('select[name=category]')!;
  category.value='tecnica';
  host.querySelector<HTMLInputElement>('input[name=signature]')!.checked=true;
  await submit('Conferma dati e prepara le bozze');
  await submit('Conferma dati e prepara le bozze');

  const calls=local.mock.calls.filter(call=>call[1]==='fill').map(call=>call[2]);
  expect(calls.map(c=>c.expected_revision)).toEqual([4,5]);
  expect(calls[1]).toMatchObject({values:{nota:'Testo QA'},category:'tecnica',signature_required:true,required_fields:['nota']});
});
