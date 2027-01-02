import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import { MemoryRouter,useLocation } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
import { OpportunitiesPage } from './TenderPortfolioPage';
import type { Tender,Participation,Workspace } from '../types';

vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({
 data,canEdit:true,member:{company:{profile:{}}},api:{},refresh:vi.fn(),
})}));
afterEach(cleanup);
const tender=(id:string,date='2099-12-10')=>({id,title:`Gara ${id}`,authority:'Comune',territory:'Lombardia',description:'Lavori edili',base_amount:1000,deadline_date:date,kind:'gara_aperta',timezone:'Europe/Rome',created_at:'2026-11-26'}) as Tender;
const participation=(id:string,stage:Participation['stage'])=>({id:`p-${id}`,tender_id:id,stage,responsible:'Anna'}) as Participation;
const data={
 tenders:[tender('nuova'),tender('attiva','2020-01-01'),tender('presentata'),tender('ritirata'),tender('scaduta','2020-01-01')],
 participations:[participation('attiva','in_preparazione'),participation('presentata','presentata'),participation('ritirata','ritirata')],
 documents:[],requirements:[],preferences:[],lots:[],tasks:[],evidence:[],documentRequests:[],technicalCriteria:[],participationLots:[],journeys:[],submissions:[],
 savedSearches:[{id:'saved',name:'Gara nuova',filters:{q:'nuova'}}],
} as unknown as Workspace;
function Url(){const location=useLocation();return <output aria-label="URL">{location.pathname+location.search}</output>;}

it('Le mie gare contiene solo partecipazioni attive in elenco, e nelle cinque fasi a un clic',()=>{
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OpportunitiesPage/><Url/></MemoryRouter></QueryClientProvider>);
 expect(screen.getByRole('link',{name:'Gara attiva'})).toHaveAttribute('href','/azienda/gare/partecipazioni/p-attiva');
 expect(screen.getByRole('link',{name:'Gara presentata'})).toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Gara nuova'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Gara ritirata'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Gara scaduta'})).not.toBeInTheDocument();
 expect(screen.getByRole('table',{name:'Le mie gare'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Fasi'}));
 expect(screen.getAllByRole('heading')).toHaveLength(5);
 expect(screen.getByRole('link',{name:'Gara attiva'})).toHaveAttribute('href','/azienda/gare/partecipazioni/p-attiva');
});

it('i bandi acquisiti sono un elenco di sole gare da valutare e caricare una ricerca conserva questa vista',()=>{
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/azienda/gare/cerca?vista_ricerca=acquisite']}><OpportunitiesPage scope="disponibili"/><Url/></MemoryRouter></QueryClientProvider>);
 expect(screen.getByRole('link',{name:'Gara nuova'})).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Fasi'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Gara attiva'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Carica ricerca salvata'),{target:{value:'saved'}});
 expect(screen.getByLabelText('URL')).toHaveTextContent('vista_ricerca=acquisite');
 expect(screen.getByLabelText('URL')).toHaveTextContent('q=nuova');
 expect(screen.getByRole('link',{name:'Gara nuova'})).toBeInTheDocument();
});

it('i bandi ancora da valutare restano visibili anche se il link eredita un responsabile',()=>{
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/azienda/gare/cerca?vista_ricerca=acquisite&responsabile=Anna']}><OpportunitiesPage scope="disponibili"/></MemoryRouter></QueryClientProvider>);
 expect(screen.getByRole('link',{name:'Gara nuova'})).toBeVisible();
 expect(screen.queryByLabelText('Responsabile')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Rimuovi filtro Responsabile'})).not.toBeInTheDocument();
});

it('l’archivio conserva ritiri e bandi scaduti mai avviati con uno stato distinto e filtrabile',()=>{
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OpportunitiesPage scope="concluse"/></MemoryRouter></QueryClientProvider>);
 expect(screen.getByRole('link',{name:'Gara ritirata'})).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Gara scaduta'})).toBeInTheDocument();
 expect(within(screen.getByRole('table',{name:'Gare archiviate'})).getByText('Scaduta · valutazione non avviata')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Fasi'})).not.toBeInTheDocument();
 Element.prototype.scrollIntoView = vi.fn();
 fireEvent.click(screen.getByRole('combobox',{name:'Stato archivio'}));
 fireEvent.click(screen.getByRole('option',{name:/^Scaduta/}));
 expect(screen.queryByRole('link',{name:'Gara ritirata'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Gara scaduta'})).toBeInTheDocument();
});
