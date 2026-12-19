import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
import { TenderSearchPage } from './TenderSearchPage';
const data={tenders:[{id:'tender',title:'Autorimesse via Marconi',authority:'Comune di Castelcovati',official_id:'BDB4703564',base_amount:381472.14,deadline_date:'2099-12-11',kind:'gara_aperta',territory:'Lombardia'}],participations:[{id:'participation',tender_id:'tender',stage:'in_preparazione'}],preferences:[] as unknown[],documents:[] as unknown[],lots:[] as unknown[]};
vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({data})}));
vi.mock('./SourcesPage',()=>({SourcesPage:()=> <p>Fonti ufficiali</p>}));
vi.mock('../ai/NaturalSearch',()=>({NaturalSearch:():null=>null}));
vi.mock('../journey/CommercialProfile',()=>({CommercialProfile:():null=>null}));
vi.mock('../dossier/SearchWatch',()=>({SearchWatch:():null=>null}));
afterEach(cleanup);
it('trova una gara attiva per CIG e riapre lo stesso fascicolo senza creare una seconda pipeline',()=>{
 render(<MemoryRouter><TenderSearchPage/></MemoryRouter>);
 fireEvent.change(screen.getByLabelText('Cerca in tutte le gare acquisite'),{target:{value:'BDB4703564'}});
 fireEvent.click(screen.getByRole('button',{name:'Cerca'}));
 expect(screen.getByRole('heading',{name:'Risultati nel tuo archivio'})).toBeVisible();
 expect(screen.getByRole('link',{name:'Continua la preparazione'})).toHaveAttribute('href','/azienda/gare/partecipazioni/participation');
 expect(screen.getByText('Nelle mie gare')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Pipeline'})).not.toBeInTheDocument();
});
it('spiega il perimetro dei risultati vuoti e permette di azzerare la ricerca',()=>{
 render(<MemoryRouter initialEntries={['/azienda/gare/cerca?q=inesistente']}><TenderSearchPage/></MemoryRouter>);
 expect(screen.getByText('Nessuna gara acquisita corrisponde alla ricerca')).toBeVisible();
 expect(screen.getByText('Fonti ufficiali')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Azzera filtri'}));
 expect(screen.getByRole('link',{name:'Autorimesse via Marconi'})).toBeVisible();
});

it('segnala un intervallo impossibile e ripristina i campi azzerati',()=>{
 render(<MemoryRouter initialEntries={['/azienda/gare/cerca?territorio=Lombardia']}><TenderSearchPage/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Filtri avanzati'}));
 fireEvent.change(screen.getByLabelText('Base minima (€)'),{target:{value:'100'}});
 fireEvent.change(screen.getByLabelText('Base massima (€)'),{target:{value:'90'}});
 fireEvent.click(screen.getByRole('button',{name:'Applica filtri'}));
 expect(screen.getByRole('alert')).toHaveTextContent('inferiore');
 fireEvent.click(screen.getByRole('button',{name:'Azzera'}));
 expect(screen.getByLabelText('Territorio')).toHaveValue('');
 expect(screen.getByLabelText('Base minima (€)')).toHaveValue(null);
});
