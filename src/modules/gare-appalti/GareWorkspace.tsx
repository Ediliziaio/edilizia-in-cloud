import {AssistantMenu} from './ai/AssistantMenu';
import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from 'react';
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom';
import { ArrowLeft,Gavel } from 'lucide-react';
import { PaginaAzienda } from '@/components/shared/PaginaAzienda';
import { useWorkspace } from './WorkspaceContext';
import { currentGareSection,gareRoot,gareSections,isGarePage,sectionHref,type GareSection,type GareDestination } from './navigation';

interface Navigation {section:GareSection;href:(section:GareSection)=>string;backTo:string;backLabel:string}
const Context=createContext<Navigation|null>(null);
const backLabels:Record<GareSection,string>={ricerca:'Torna a Cerca gare',partecipazioni:'Torna alle mie gare',concluse:'Torna agli esiti',scadenze:'Torna alle scadenze',fascicolo:'Torna al fascicolo impresa'};
export function useGareNavigation(){const nav=useContext(Context);if(!nav)throw Error('Navigazione Gare non disponibile');return nav;}
export function LegacyGareSection({section}:{section:GareDestination}){const location=useLocation();return <Navigate to={sectionHref(section,new URLSearchParams(location.search))} replace/>;}

export function GareWorkspace({children}:{children:ReactNode}){
 const{canEdit}=useWorkspace();const location=useLocation();const navigate=useNavigate();
 const routeSection=currentGareSection(location.pathname,location.search);
 const isHub=isGarePage(location.pathname);
 const [navigation,setNavigation]=useState<{
  remembered:Partial<Record<GareSection,string>>;
  origin:{section:GareSection;url:string}|null;
 }>({remembered:{},origin:null});
 const section=isHub?routeSection:navigation.origin?.section||routeSection;
 const content=useRef<HTMLDivElement>(null);const previousView=useRef('');
 const view=isHub?section:location.pathname;
 useEffect(()=>{
  if(!isHub)return;
  const url=sectionHref(section,new URLSearchParams(location.search));
  const timer=setTimeout(()=>setNavigation(previous=>previous.origin?.url===url?previous:{
   remembered:{...previous.remembered,[section]:url},origin:{section,url},
  }),0);
  return ()=>clearTimeout(timer);
 },[isHub,section,location.search]);
 useEffect(()=>{
  if(previousView.current&&previousView.current!==view){window.scrollTo({top:0,behavior:'instant'});content.current?.focus({preventScroll:true});}
  previousView.current=view;
 },[view]);
 const href=(destination:GareSection)=>isHub&&destination===section?sectionHref(section,new URLSearchParams(location.search)):navigation.remembered[destination]||sectionHref(destination);
 const backTo=navigation.origin?.url||sectionHref(section);
 return <Context.Provider value={{section,href,backTo,backLabel:backLabels[navigation.origin?.section||section]}}>
  {isHub?<PaginaAzienda titolo="Gare e appalti" icona={Gavel}
   accanto={<span className="ga-pilot-badge" title="Prepari e controlli qui i documenti; l’invio si fa sul portale della gara">In prova</span>}
   schede={{label:'Sezioni gare',voci:gareSections.map(item=>({id:item.id,label:item.title,shortLabel:item.breve,icon:item.icon})),scelta:section,onCambia:id=>navigate(href(id as GareSection))}}
   azioni={<AssistantMenu/>}
   nuovo={canEdit?{etichetta:'Importa bando',onClick:()=>navigate(`${gareRoot}/nuova`)}:undefined}>
   <div ref={content} tabIndex={-1} id="gare-workspace-content" aria-label={gareSections.find(item=>item.id===section)!.title} className="min-w-0 space-y-3 outline-none">{children}</div>
  </PaginaAzienda>
  :<div ref={content} tabIndex={-1} id="gare-workspace-content" aria-label="Contenuto Gare e appalti" className="eic-workspace eic-pagina min-w-0 space-y-3 outline-none">{children}</div>}
 </Context.Provider>;
}
export function BackToGare(){const{backTo,backLabel}=useGareNavigation();return <Link to={backTo} className="hidden md:inline-flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5"/>{backLabel}</Link>;}
