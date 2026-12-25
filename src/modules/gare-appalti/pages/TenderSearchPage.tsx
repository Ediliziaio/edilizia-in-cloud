import { useSearchParams } from 'react-router-dom';
import { VisteElenco } from '@/components/orders/BarraElenco';
import { SearchWatch } from '../dossier/SearchWatch';
import { CommercialProfile } from '../journey/CommercialProfile';
import { SourcesPage } from './SourcesPage';
import { OpportunitiesPage } from './TenderPortfolioPage';

const viste = [{ id: 'acquisite', nome: 'Gare trovate' }, { id: 'fonti', nome: 'Portali dove cercare' }, { id: 'preferenze', nome: 'Cosa cerco' }] as const;

/** Cerca gare: l'elenco è la prima cosa che si vede; portali e preferenze stanno a un clic. */
export function TenderSearchPage() {
 const [params, setParams] = useSearchParams();
 const vista = viste.find(item => item.id === params.get('vista_ricerca'))?.id || 'acquisite';
 return <>
  <VisteElenco label="Strumenti di ricerca gare" valore={vista} viste={viste} onCambia={id => setParams(current => { const next = new URLSearchParams(current); if (id === 'acquisite') next.delete('vista_ricerca'); else next.set('vista_ricerca', id); return next; })}/>
  {vista === 'fonti' ? <SourcesPage compact/> : vista === 'preferenze' ? <div className="space-y-3"><CommercialProfile/><SearchWatch/></div> : <OpportunitiesPage scope="disponibili"/>}
 </>;
}
