import { UniformSelect } from "@/components/ui/uniform-select";
import {AssistantMenu} from './ai/AssistantMenu';
import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from 'react';
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom';
import { ArrowLeft,Gavel,Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
 const page=gareSections.find(item=>item.id===section)!;
 return <Context.Provider value={{section,href,backTo,backLabel:backLabels[navigation.origin?.section||section]}}>
  <div className="ga-workspace ga-workspace--pages">
   <div className="ga-workspace-heading"><div className="ga-workspace-title"><Gavel size={19} aria-hidden="true"/><h1>{isHub?page.title:'Gare e appalti'}</h1><span className="ga-pilot-badge">Pilota · Bozze</span></div><div className="ga-workspace-page-actions"><UniformSelect aria-label="Pagina Gare e appalti" value={section} onChange={e=>navigate(href(e.target.value as GareSection))}>{gareSections.map(item=><option value={item.id} key={item.id}>{item.title}</option>)}</UniformSelect><AssistantMenu/>{isHub&&canEdit&&<Button size="sm" asChild><Link to={`${gareRoot}/nuova`}><Plus className="h-4 w-4"/>Importa bando</Link></Button>}</div></div>
   <nav className="ga-section-links" aria-label="Sezioni gare">{gareSections.map(item=><Link aria-current={section===item.id?'page':undefined} key={item.id} to={href(item.id)}>{item.title}</Link>)}</nav>
  </div>
  <div ref={content} tabIndex={-1} id="gare-workspace-content" aria-label="Contenuto Gare e appalti" className="min-w-0 pt-4 outline-none">{children}</div>
 </Context.Provider>;
}
export function BackToGare(){const{backTo,backLabel}=useGareNavigation();return <Link to={backTo} className="mb-3 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-secondary"><ArrowLeft className="h-3.5 w-3.5"/>{backLabel}</Link>;}
