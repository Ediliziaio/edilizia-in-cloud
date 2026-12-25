import { lazy,useState } from 'react';
import { Navigate,useLocation } from 'react-router-dom';
import { useGareNavigation } from '../GareWorkspace';
import { Button } from '@/components/ui/button';
import { OpportunitiesPage } from './TenderPortfolioPage';
import { DeadlinesPage } from './Deadlines';
import { currentGareSection,sectionHref } from '../navigation';

const SearchPage=lazy(()=>import('./TenderSearchPage').then(m=>({default:m.TenderSearchPage})));
const CompanyFilePage=lazy(()=>import('./CompanyFile').then(m=>({default:m.CompanyFilePage})));
const Market=lazy(()=>import('../dossier/MarketInsights').then(m=>({default:m.MarketInsights})));
function Archive(){
 const [open,setOpen]=useState(false);
 return <>
  <OpportunitiesPage key="concluse" scope="concluse"/>
  <Button size="sm" variant="outline" className="h-8 text-xs" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Chiudi il confronto':'Con che ribassi vincono gli altri'}</Button>
  {open&&<Market/>}
 </>;
}
export function GareHub(){
 const{section}=useGareNavigation();
 switch(section){
  case 'partecipazioni':return <OpportunitiesPage key="lavorazione" scope="lavorazione"/>;
  case 'ricerca':return <SearchPage/>;
  case 'concluse':return <Archive/>;
  case 'scadenze':return <DeadlinesPage/>;
  case 'fascicolo':return <CompanyFilePage/>;
  default:return <OpportunitiesPage key="lavorazione" scope="lavorazione"/>;
 }
}
export function GareEntry(){const location=useLocation();const params=new URLSearchParams(location.search);const section=params.get('sezione');const destination=section==='fonti'||section==='disponibili'||section==='opportunita'?section:currentGareSection(location.pathname,location.search);const href=sectionHref(destination,params);return href!==location.pathname+location.search?<Navigate to={href} replace/>:<GareHub/>;}
