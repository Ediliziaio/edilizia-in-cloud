import { UniformSelect } from "@/components/ui/uniform-select";
import { Link,useSearchParams } from 'react-router-dom';
import { Search,ArrowRight,GitBranch,List,FolderOpen,ClipboardCheck,Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FoldPanel } from '../ui/FoldPanel';
import { useWorkspace } from '../WorkspaceContext';
import { Panel,Empty } from '../components';
import { requirementOpen } from '../tender-ux';
import { deadlineState } from '../operations';
import { stageLabels,type Participation } from '../types';
import { concludedStages } from '../portfolio';
import { PortfolioMetrics } from '../ui/GareVisuals';
import { ParticipationBoard,ParticipationCard,type ParticipationListRow } from './PortfolioPipeline';
export { OpportunitiesPage } from './TenderPortfolioPage';

export function ParticipationsPage() {
 const { data } = useWorkspace();
 const [params,setParams] = useSearchParams();
 const search=params.get('q')||'',stage=params.get('stato')||'',owner=params.get('responsabile')||'';
 const view=params.get('vista')==='elenco'?'elenco':'pipeline';
 const now=new Date();
 const set=(key:string,value:string)=>setParams(current=>{
  const next=new URLSearchParams(current);
  if(value)next.set(key,value);
  else next.delete(key);
  return next;
 },{replace:true});
 const reset=()=>setParams(current=>{
  const next=new URLSearchParams(current);
  ['q','stato','responsabile'].forEach(key=>next.delete(key));
  return next;
 },{replace:true});
 const tenders=new Map(data.tenders.map(t=>[t.id,t]));
 const allRows:ParticipationListRow[]=data.participations.flatMap(participation=>{
  const tender=tenders.get(participation.tender_id);
  if(!tender)return [];
  const expired=participation.stage!=='presentata'&&!concludedStages.includes(participation.stage)&&deadlineState(tender,now).expired;
  const open=data.requirements.filter(r=>r.participation_id===participation.id&&requirementOpen(r)).length;
  const tasks=data.tasks.filter(t=>t.participation_id===participation.id&&!t.completed).length;
  return [{participation,tender,expired,next:nextParticipationAction(participation,expired,open,tasks)}];
 });
 const rows=allRows.filter(({participation:p,tender})=>
  (!stage||p.stage===stage)&&(!owner||p.responsible===owner)
  &&(!search||`${tender.title} ${tender.authority} ${p.responsible}`.toLocaleLowerCase('it').includes(search.toLocaleLowerCase('it')))
 ).sort((a,b)=>(a.tender.deadline_date||'9999').localeCompare(b.tender.deadline_date||'9999'));
 const owners=[...new Set(allRows.map(row=>row.participation.responsible).filter(Boolean))].sort();

 return <div className="ga-participation-layout">
  {!allRows.length?<section className="ga-participation-start" aria-labelledby="ga-first-participation">
   <div className="ga-start-intro">
    <span className="ga-start-icon"><FolderOpen size={24} aria-hidden="true"/></span>
    <h2 id="ga-first-participation">Prepara la tua prima partecipazione</h2>
    <p>Scegli una gara oppure aggiungi un bando che hai già trovato.</p>
    <div className="ga-start-actions">
     <Button asChild><Link to="/azienda/gare?sezione=opportunita">Apri le opportunità<ArrowRight size={15}/></Link></Button>
     <Button variant="outline" asChild><Link to="/azienda/gare/nuova"><Plus size={15}/>Ho già un bando</Link></Button>
    </div>
   </div>
   <ol className="ga-start-steps" aria-label="Come preparare una partecipazione">
    <li><Search size={18} aria-hidden="true"/><div><strong>Scegli la gara</strong><span>Fonti ufficiali e scadenze</span></div></li>
    <li><FolderOpen size={18} aria-hidden="true"/><div><strong>Prepara il fascicolo</strong><span>Requisiti, moduli e documenti</span></div></li>
    <li><ClipboardCheck size={18} aria-hidden="true"/><div><strong>Revisiona l’offerta</strong><span>Controlli prima del caricamento</span></div></li>
   </ol>
  </section>:<Panel className="ga-participation-list" title="Fascicoli dell’impresa" action={
   <div className="ga-view-switch" role="group" aria-label="Vista partecipazioni">
    <button type="button" aria-pressed={view==='pipeline'} onClick={()=>set('vista','pipeline')}><GitBranch size={14} aria-hidden="true"/>Pipeline</button>
    <button type="button" aria-pressed={view==='elenco'} onClick={()=>set('vista','elenco')}><List size={14} aria-hidden="true"/>Elenco</button>
   </div>
  }>
   <div className="ga-participation-filters">
    <div className="ga-opportunity-search"><Search size={16} aria-hidden="true"/>
     <Input aria-label="Cerca partecipazioni" placeholder="Cerca gara, ente o responsabile" value={search} onChange={e=>set('q',e.target.value)}/>
    </div>
    <UniformSelect aria-label="Stato della partecipazione" value={stage} onChange={e=>set('stato',e.target.value)}>
     <option value="">Tutti gli stati</option>
     {Object.entries(stageLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </UniformSelect>
    <UniformSelect aria-label="Responsabile della partecipazione" value={owner} onChange={e=>set('responsabile',e.target.value)}>
     <option value="">Tutti i responsabili</option>
     {owners.map(value=><option key={value}>{value}</option>)}
    </UniformSelect>
   </div>
   <div className="ga-participation-count">
    <span role="status">{rows.length===1?'1 fascicolo':`${rows.length} fascicoli`}</span>
    {(search||stage||owner)&&<button type="button" onClick={reset}>Azzera filtri</button>}
   </div>
   {!rows.length?<Empty title="Nessun fascicolo trovato">Modifica i filtri per ritrovare le partecipazioni.</Empty>
    :view==='pipeline'?<ParticipationBoard rows={rows} selectedStage={stage} onStage={value=>set('stato',value)}/>
    :<ul className="ga-participation-records" aria-label="Elenco partecipazioni">
     {rows.map(row=><li key={row.participation.id}><ParticipationCard row={row} showStage/></li>)}
    </ul>}
  </Panel>}
  {!!allRows.length&&<FoldPanel title="Riepilogo del portafoglio">
   <PortfolioMetrics title="Stato dei fascicoli" description=""/>
  </FoldPanel>}
 </div>;
}

function nextParticipationAction(p:Participation,expired:boolean,open:number,tasks:number) {
 if(p.stage==='esito')return 'Leggi l’esito';
 if(p.stage==='presentata')return 'Controlla ricevuta ed esito';
 if(concludedStages.includes(p.stage))return 'Leggi la motivazione';
 if(expired)return 'Verifica la scadenza';
 if(p.decision==='approfondisci')return 'Conferma la decisione';
 if(open)return open===1?'Verifica 1 requisito':`Verifica ${open} requisiti`;
 if(tasks)return tasks===1?'Completa 1 attività':`Completa ${tasks} attività`;
 return 'Apri il controllo finale';
}

export { DeadlinesPage } from './Deadlines';
