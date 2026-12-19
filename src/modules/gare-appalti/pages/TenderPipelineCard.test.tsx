import { cleanup,render,screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it } from 'vitest';
import { TenderPipelineCard } from './TenderPipelineCard';
import type { Tender,Participation } from '../types';
afterEach(cleanup);
const tender={id:'gara',title:'Riqualificazione scuola',authority:'Comune',base_amount:150000,deadline_date:'2099-12-10',deadline_time:'10:00',kind:'gara_aperta',timezone:'Europe/Rome'} as Tender;
const participation={id:'fascicolo',tender_id:'gara',responsible:'Anna Rossi',stage:'in_preparazione'} as Participation;
it('raggiunge il fascicolo e le sue schede senza passaggi intermedi',()=>{
 render(<MemoryRouter><TenderPipelineCard tender={tender} participation={participation} originalCount={4} openChecks={2}/></MemoryRouter>);
 expect(screen.getByRole('link',{name:tender.title})).toHaveAttribute('href','/azienda/gare/partecipazioni/fascicolo');
 for(const [label,tab] of [['Documenti','documenti'],['Requisiti','requisiti'],['Attività','attivita'],['Assistente AI','ai'],['Revisione','revisioni']])expect(screen.getByRole('link',{name:`${label} · ${tender.title}`})).toHaveAttribute('href',`/azienda/gare/partecipazioni/fascicolo?tab=${tab}`);
 expect(screen.getByText('2 verifiche aperte')).toBeInTheDocument();
});
it('una gara ancora da valutare apre la procedura e gli originali senza inventare un fascicolo operativo',()=>{
 render(<MemoryRouter><TenderPipelineCard tender={tender} originalCount={1} openChecks={0}/></MemoryRouter>);
 expect(screen.getByRole('link',{name:tender.title})).toHaveAttribute('href','/azienda/gare/procedure/gara');
 expect(screen.getByRole('link',{name:`Documenti · ${tender.title}`})).toHaveAttribute('href','/azienda/gare/procedure/gara?tab=documenti');
 expect(screen.queryByRole('link',{name:`Assistente AI · ${tender.title}`})).not.toBeInTheDocument();
});
