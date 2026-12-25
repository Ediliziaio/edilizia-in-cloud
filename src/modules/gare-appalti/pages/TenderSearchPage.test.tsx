import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
import { TenderSearchPage } from './TenderSearchPage';
const data={tenders:[{id:'tender',title:'Autorimesse via Marconi',authority:'Comune di Castelcovati',official_id:'BDB4703564',base_amount:381472.14,deadline_date:'2099-12-11',kind:'gara_aperta',territory:'Lombardia'}],participations:[{id:'participation',tender_id:'tender',stage:'in_preparazione'}],preferences:[] as unknown[],documents:[] as unknown[],lots:[] as unknown[],savedSearches:[] as unknown[]};
vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({data,member:{company:{profile:{}}},api:{},canEdit:true})}));
vi.mock('./SourcesPage',()=>({SourcesPage:()=> <p>Fonti ufficiali</p>}));
vi.mock('../ai/NaturalSearch',()=>({NaturalSearch:():null=>null}));
vi.mock('../journey/CommercialProfile',()=>({CommercialProfile:():null=>null}));
vi.mock('../dossier/SearchWatch',()=>({SearchWatch:():null=>null}));
afterEach(cleanup);
it('trova una gara già avviata per CIG e riapre la stessa pratica',()=>{
 render(<MemoryRouter><TenderSearchPage/></MemoryRouter>);
 expect(screen.queryByRole('link',{name:'Autorimesse via Marconi'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Cerca gare'),{target:{value:'BDB4703564'}});
 expect(screen.getByLabelText('Quali gare')).toHaveValue('tutte');
 expect(screen.getByRole('link',{name:'Autorimesse via Marconi'})).toHaveAttribute('href','/azienda/gare/partecipazioni/participation');
 expect(screen.getByText('In preparazione')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Fasi'})).not.toBeInTheDocument();
});
it('spiega i risultati vuoti, porta ai portali e permette di togliere i filtri',()=>{
 render(<MemoryRouter initialEntries={['/azienda/gare/cerca?q=inesistente&mostra=avviate']}><TenderSearchPage/></MemoryRouter>);
 expect(screen.getByText('Nessuna gara con questi filtri')).toBeVisible();
 expect(screen.getByRole('link',{name:'Apri i portali'})).toHaveAttribute('href','/azienda/gare/cerca?vista_ricerca=fonti');
 fireEvent.click(screen.getByRole('button',{name:'Azzera filtri'}));
 expect(screen.getByRole('link',{name:'Autorimesse via Marconi'})).toBeVisible();
});
it('segnala un intervallo impossibile e azzera i campi',()=>{
 render(<MemoryRouter initialEntries={['/azienda/gare/cerca?territorio=Lombardia']}><TenderSearchPage/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Altri filtri'}));
 fireEvent.change(screen.getByLabelText('Importo da (€)'),{target:{value:'100'}});
 fireEvent.change(screen.getByLabelText('Importo fino a (€)'),{target:{value:'90'}});
 expect(screen.getByText(/L’importo massimo è inferiore/)).toHaveAttribute('role','alert');
 fireEvent.click(screen.getByText('Azzera filtri'));
 expect(screen.getByLabelText('Importo da (€)')).toHaveValue(null);
 expect(screen.queryByText(/L’importo massimo è inferiore/)).not.toBeInTheDocument();
});
it('apre i portali ufficiali dalla stessa pagina',()=>{
 render(<MemoryRouter initialEntries={['/azienda/gare/cerca?vista_ricerca=fonti']}><TenderSearchPage/></MemoryRouter>);
 expect(screen.getByText('Fonti ufficiali')).toBeVisible();
 expect(screen.queryByLabelText('Cerca gare')).not.toBeInTheDocument();
});
