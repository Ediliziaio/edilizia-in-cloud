import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RequirementForm } from './DetailForms';
import type { Participation, Requirement } from '../types';
const mock=vi.hoisted(()=>({update:vi.fn(async()=>({})),insert:vi.fn(async()=>({})),refresh:vi.fn(async()=>{}),data:{documents:[{id:'source',tender_id:'t',category:'fonte',name:'Disciplinare.pdf',version:1}],evidence:[] as unknown[],lots:[{id:'old-lot',tender_id:'t',code:'LOT-OLD',title:'Lotto esistente'}],participationLots:[] as unknown[]}}));
vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({data:mock.data,api:{update:mock.update,insert:mock.insert},refresh:mock.refresh})}));
const p={id:'p',tender_id:'t'} as Participation;
const r={id:'r',revision:4,participation_id:'p',lot_id:'old-lot',description:'Chiarire i codici',kind:'coerenza_fonti',mandatory:true,status:'da_verificare',source_document_id:'source',source_page:5,source_section:'Punto 2',source_quote:'Estratto originale',applicability:'Prima della presentazione',threshold:'A / B',unit:'',reference_period:'Prima della compilazione',expected_proof:'Conferma ufficiale',evidence_id:null,note:'Conferma da acquisire'} as Requirement;
const mount=(row:Requirement=r)=>render(<MemoryRouter><RequirementForm participation={p} requirement={row} onClose={()=>{}}/></MemoryRouter>);
beforeEach(()=>{mock.update.mockClear();mock.insert.mockClear();mock.refresh.mockClear();});afterEach(cleanup);
it('salvare una verifica conserva tipo, lotto fuori selezione e tutti i campi della fonte nel pannello chiuso',async()=>{
 const{container}=mount();
 expect(container.querySelector('details')).not.toHaveAttribute('open');
 fireEvent.change(screen.getByLabelText('Riscontro e verifiche ancora aperte'),{target:{value:'Fonte riletta; serve conferma ufficiale'}});
 fireEvent.submit(container.querySelector('form')!);
 await waitFor(()=>expect(mock.update).toHaveBeenCalledTimes(1));
 expect(mock.update).toHaveBeenCalledWith('requirements','r',expect.objectContaining({kind:'coerenza_fonti',lot_id:'old-lot',description:r.description,mandatory:true,status:'da_verificare',source_document_id:'source',source_page:5,source_section:r.source_section,source_quote:r.source_quote,threshold:r.threshold,expected_proof:r.expected_proof,note:'Fonte riletta; serve conferma ufficiale'}),4);
 expect(mock.insert).not.toHaveBeenCalled();
});
it('un tipo o ambito non più disponibile resta selezionato fino a una modifica esplicita',async()=>{
 const{container}=mount({...r,kind:'legacy-kind',lot_id:'legacy-lot'});
 fireEvent.submit(container.querySelector('form')!);
 await waitFor(()=>expect(mock.update).toHaveBeenCalledTimes(1));
 expect(mock.update).toHaveBeenCalledWith('requirements','r',expect.objectContaining({kind:'legacy-kind',lot_id:'legacy-lot'}),4);
});
it('non registra come non applicabile una verifica senza motivazione',async()=>{
 const{container}=mount();
 fireEvent.change(screen.getByLabelText('Esito della verifica manuale'),{target:{value:'non_applicabile'}});
 fireEvent.change(screen.getByLabelText('Riscontro e verifiche ancora aperte'),{target:{value:''}});
 fireEvent.submit(container.querySelector('form')!);
 expect(await screen.findByRole('alert')).toHaveTextContent('Motiva perché il requisito non è applicabile');
 expect(mock.update).not.toHaveBeenCalled();
});
