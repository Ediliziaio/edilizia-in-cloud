import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
import { OpportunityRow } from './OpportunityRow';
import { TenderPipelineCard } from './TenderPipelineCard';
import type { Tender,Participation } from '../types';

vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({
 member:{company:{profile:{}}},data:{preferences:[] as unknown[]},api:{},refresh:vi.fn(),
})}));
afterEach(cleanup);
const tender={id:'gara',title:'Riqualificazione scuola',authority:'Comune',territory:'Lombardia',description:'Lavori edili',base_amount:150000,deadline_date:'2099-12-10',deadline_time:'10:00',kind:'gara_aperta',timezone:'Europe/Rome',created_at:'2026-11-26'} as Tender;
const participation={id:'fascicolo',tender_id:'gara',responsible:'Anna Rossi',stage:'in_preparazione'} as Participation;

it('mantiene preferenze e dettagli nella vista elenco',()=>{
 render(<MemoryRouter><ul><OpportunityRow tender={tender} participation={participation} originals={[]}/></ul></MemoryRouter>);
 expect(screen.getByRole('link',{name:'Continua'})).toHaveAttribute('href','/azienda/gare/partecipazioni/fascicolo');
 expect(screen.getByRole('button',{name:'Salva gara'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Non pertinente'})).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:`Dettagli gara ${tender.title}`}));
 expect(screen.getByText('Fuso orario')).toBeVisible();
});

it('apre le azioni complete dalla scheda compatta della pipeline',()=>{
 render(<MemoryRouter><ul><TenderPipelineCard tender={tender} participation={participation} originalCount={4} openChecks={2}/></ul></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:`Dettagli gara ${tender.title}`}));
 expect(screen.getByRole('dialog',{name:'Dettagli gara'})).toBeVisible();
 expect(screen.getByRole('button',{name:'Salva gara'})).toBeVisible();
 expect(screen.getByRole('button',{name:'Non pertinente'})).toBeVisible();
 expect(screen.getByRole('link',{name:'Apri gestione gara ↗'})).toHaveAttribute('href','/azienda/gare/partecipazioni/fascicolo');
});
