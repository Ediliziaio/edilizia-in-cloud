import { UniformSelect } from "@/components/ui/uniform-select";
import { useMemo,useState } from 'react';
import { Link } from 'react-router-dom';
import { Search,Columns3,List,SlidersHorizontal,ChartNoAxesCombined,X,Plus,ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspace } from '../WorkspaceContext';
import { EditorDialog,Empty } from '../components';
import { activeTenderDocuments,requirementOpen } from '../tender-ux';
import { afterDays } from '../portfolio';
import { calendarDate } from '../operations';
import { money,dateLabel } from '../domain';
import { NaturalSearch } from '../ai/NaturalSearch';
import { PortfolioMetrics } from '../ui/GareVisuals';
import { watchedTenders } from '../dossier/search-watch';
import { SavedSearches } from './SearchTools';
import { TodayActions } from './TodayActions';
import { OpportunityPipeline } from './OpportunityPipeline';
import { OpportunityRow } from './OpportunityRow';
import { TenderPipelineCard } from './TenderPipelineCard';
import { usePortfolioQuery } from './usePortfolioQuery';
import { inOpportunityScope,archiveStatus,archiveLabels,opportunityPhase,opportunityPhaseFilter,opportunityPhases,opportunityKinds,type OpportunityScope } from './opportunity-pipeline';

const filterNames:Record<string,string>={q:'Ricerca',territorio:'Territorio',tipo:'Tipo',importo_min:'Base minima',importo_max:'Base massima',entro:'Entro',fonte:'Fonte',salvate:'Salvate',escluse:'Non pertinenti',fase_opportunita:'Fase',responsabile:'Responsabile',esito_archivio:'Stato'};
const workingPhases=opportunityPhases.filter(p=>!['nuove','concluse'].includes(p.id));

export function OpportunitiesPage({scope='lavorazione'}:{scope?:OpportunityScope}){
 const {data,canEdit}=useWorkspace();
 const {params,set,clear:clearQuery}=usePortfolioQuery();
 const [summary,setSummary]=useState(false);
 const working=scope==='lavorazione';
 const archived=scope==='concluse';
 const canFilterOwner=scope!=='disponibili';
 const owner=canFilterOwner?params.get('responsabile'):null;
 const view=working?(params.get('vista_opportunita')||'pipeline'):'elenco';
 const candidate=opportunityPhaseFilter(params.get('fase_opportunita'));
 const phase=working&&workingPhases.some(p=>p.id===candidate)?candidate:'';
 const clear=()=>clearQuery(Object.keys(filterNames));
 const participations=new Map(data.participations.map(p=>[p.tender_id,p]));
 const base=watchedTenders(data,params).filter(t=>inOpportunityScope(scope,t,participations.get(t.id))&&(!owner||participations.get(t.id)?.responsible===owner)&&(!archived||!params.get('esito_archivio')||archiveStatus(t,participations.get(t.id))===params.get('esito_archivio')));
 const tenders=base.filter(t=>!phase||opportunityPhase(t,participations.get(t.id))===phase);
 const originals=useMemo(()=>{
  const grouped=new Map<string,ReturnType<typeof activeTenderDocuments>>();
  for(const doc of activeTenderDocuments(data.documents.filter(d=>d.category==='fonte')))grouped.set(doc.tender_id,[...(grouped.get(doc.tender_id)||[]),doc]);
  return grouped;
 },[data.documents]);
 const openChecks=new Map<string,number>();
 for(const r of data.requirements.filter(requirementOpen))openChecks.set(r.participation_id,(openChecks.get(r.participation_id)||0)+1);
 const activeIds=new Set(tenders.filter(t=>opportunityPhase(t,participations.get(t.id))!=='concluse').map(t=>participations.get(t.id)?.id));
 const today=calendarDate(new Date());
 const soon=tenders.filter(t=>t.deadline_date&&t.deadline_date>=today&&t.deadline_date<=afterDays(today,7)&&!['presentata','concluse'].includes(opportunityPhase(t,participations.get(t.id)))).length;
 const checks=data.requirements.filter(r=>activeIds.has(r.participation_id)&&requirementOpen(r)).length;
 const activeFilters=[...params].filter(([key,value])=>filterNames[key]&&value&&(key!=='fase_opportunita'||!!phase)&&(key!=='esito_archivio'||archived)&&(key!=='responsabile'||canFilterOwner));
 const known=tenders.filter(t=>Number(t.base_amount)>0);
 const total=known.reduce((sum,t)=>sum+Math.round(Number(t.base_amount)*100),0)/100;
 const saved=new Set(data.preferences.filter(p=>p.state==='saved').map(p=>p.tender_id));
 const stats=[{label:scope==='disponibili'?'Da valutare':working?'Gare attive':'Archiviate',value:String(tenders.length),color:'#4285d0'},
  {label:known.length===tenders.length?'Valore a base di gara':`Base nota · ${known.length} su ${tenders.length}`,value:known.length?money(total):'—',color:'#9a6dcc'},
  {label:archived?'Esiti registrati':'In scadenza · 7 giorni',value:String(archived?tenders.filter(t=>archiveStatus(t,participations.get(t.id))==='esito').length:soon),color:'#d99026'},
  {label:scope==='disponibili'?'Salvate':archived?'Scadute · mai avviate':'Verifiche aperte',value:String(scope==='disponibili'?tenders.filter(t=>saved.has(t.id)).length:archived?tenders.filter(t=>archiveStatus(t,participations.get(t.id))==='scaduta').length:checks),color:'#d26150'}];
 const emptyHref=archived?'/azienda/gare':'/azienda/gare/cerca';
 const emptyAction=archived?'Le mie gare':'Cerca gare';

 return <div className="ga-portfolio-page">
  <div className="ga-portfolio-stats" aria-label="Riepilogo delle gare filtrate">{stats.map(stat=><div key={stat.label} style={{borderLeftColor:stat.color}}><strong>{stat.value}</strong><span>{stat.label}</span></div>)}</div>
  {working&&<TodayActions compact/>}
  <div className="ga-portfolio-toolbar">
   {working?<div className="ga-portfolio-views" role="group" aria-label="Vista gare">
    <button type="button" aria-pressed={view==='pipeline'} onClick={()=>set('vista_opportunita','pipeline')}><Columns3 size={15}/>Pipeline</button>
    <button type="button" aria-pressed={view==='elenco'} onClick={()=>set('vista_opportunita','elenco')}><List size={15}/>Elenco</button>
   </div>:<strong className="ga-portfolio-list-title">{archived?'Archivio':'Bandi da valutare'}</strong>}
   <span className="ga-portfolio-result" role="status">{tenders.length} {tenders.length===1?'gara':'gare'}</span>
   <div className="ga-opportunity-search ga-portfolio-search"><Search size={14}/><Input aria-label="Cerca gare" placeholder="Cerca gara, ente o CIG" value={params.get('q')||''} onChange={e=>set('q',e.target.value)}/></div>
   {working&&<UniformSelect aria-label="Fase della gara" value={phase} onChange={e=>set('fase_opportunita',e.target.value)}><option value="">Tutte le fasi</option>{workingPhases.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</UniformSelect>}
   {archived&&<UniformSelect aria-label="Stato archivio" value={params.get('esito_archivio')||''} onChange={e=>set('esito_archivio',e.target.value)}><option value="">Tutti gli stati</option>{Object.entries(archiveLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</UniformSelect>}
   <details className="ga-portfolio-filters"><summary><SlidersHorizontal size={14}/>Filtri{activeFilters.length>0&&<b>{activeFilters.length}</b>}</summary><div className="ga-portfolio-filter-body">
    <label>Territorio<UniformSelect aria-label="Filtra territorio" value={params.get('territorio')||''} onChange={e=>set('territorio',e.target.value)}><option value="">Tutti i territori</option>{[...new Set(data.tenders.map(t=>t.territory))].sort().map(value=><option key={value}>{value}</option>)}</UniformSelect></label>
    <label>Tipologia<UniformSelect aria-label="Tipo di opportunità" value={params.get('tipo')||''} onChange={e=>set('tipo',e.target.value)}><option value="">Tutte le tipologie</option>{Object.entries(opportunityKinds).map(([value,label])=><option value={value} key={value}>{label}</option>)}</UniformSelect></label>
    <label>Base minima (€)<Input type="number" min="0" value={params.get('importo_min')||''} onChange={e=>set('importo_min',e.target.value)}/></label>
    <label>Base massima (€)<Input type="number" min="0" value={params.get('importo_max')||''} onChange={e=>set('importo_max',e.target.value)}/></label>
    <label>Presentazione entro<Input type="date" value={params.get('entro')||''} onChange={e=>set('entro',e.target.value)}/></label>
    <label>Fonte<UniformSelect value={params.get('fonte')||''} onChange={e=>set('fonte',e.target.value)}><option value="">Tutte le fonti</option>{[...new Set(data.tenders.map(t=>t.source))].map(value=><option key={value}>{value}</option>)}</UniformSelect></label>
    {canFilterOwner&&<label>Responsabile<UniformSelect value={owner||''} onChange={e=>set('responsabile',e.target.value)}><option value="">Tutti i responsabili</option>{[...new Set(data.participations.map(p=>p.responsible).filter(Boolean))].sort().map(value=><option key={value}>{value}</option>)}</UniformSelect></label>}
    <div className="ga-portfolio-search-tools"><NaturalSearch/><SavedSearches/></div>
   </div></details>
   {working&&<button type="button" className="ga-portfolio-summary-button" onClick={()=>setSummary(true)}><ChartNoAxesCombined size={15}/>Riepilogo</button>}
  </div>
  {!!activeFilters.length&&<div className="ga-portfolio-active-filters" aria-label="Filtri attivi">{activeFilters.map(([key,value])=><button type="button" key={key} aria-label={`Rimuovi filtro ${filterNames[key]}`} onClick={()=>set(key,'')}>{filterNames[key]} · {key==='entro'?dateLabel(value):key==='fase_opportunita'?opportunityPhases.find(p=>p.id===value)?.label||value:key==='esito_archivio'?archiveLabels[value as keyof typeof archiveLabels]||value:['salvate','escluse'].includes(key)?'Sì':value}<X size={11}/></button>)}<button type="button" onClick={clear}>Azzera filtri</button></div>}
  {!base.length?<Empty title={scope==='disponibili'?'Nessun bando da valutare':working?'Nessuna gara in lavorazione':'Nessuna gara archiviata'}>
   {activeFilters.length?'Modifica i filtri per ritrovare le gare.':scope==='disponibili'?'Cerca nelle fonti ufficiali o importa un bando già trovato.':working?'Avvia la valutazione di un bando per aggiungerlo alla tua pipeline.':'Qui trovi esiti, ritiri, gare non partecipate e bandi scaduti mai avviati.'}
   <div className="ga-portfolio-empty-actions"><Button asChild size="sm" variant="outline"><Link to={emptyHref}>{emptyAction}<ArrowUpRight size={13}/></Link></Button>{canEdit&&!archived&&<Button asChild size="sm"><Link to="/azienda/gare/nuova"><Plus size={13}/>Importa bando</Link></Button>}</div>
  </Empty>:view==='pipeline'?<OpportunityPipeline key={scope} tenders={base} participations={participations} selectedPhase={phase} onPhase={value=>set('fase_opportunita',value)} phases={workingPhases}
   renderCard={t=><TenderPipelineCard key={t.id} tender={t} participation={participations.get(t.id)} originalCount={originals.get(t.id)?.length||0} openChecks={openChecks.get(participations.get(t.id)?.id||'')||0}/>}/>
   :!tenders.length?<Empty title="Nessuna gara in questa fase">Rimuovi il filtro di fase per vedere le altre gare.</Empty>:<div className="ga-portfolio-list"><div className="ga-opportunity-columns" aria-hidden="true"><span>Gara</span><span>Base di gara</span><span>Scadenza</span><span>Azioni</span></div><ul aria-label={archived?'Gare archiviate':working?'Le mie gare':'Bandi acquisiti da valutare'}>{tenders.map(t=><OpportunityRow key={t.id} tender={t} participation={participations.get(t.id)} originals={originals.get(t.id)||[]} archived={archived}/>)}</ul></div>}
  {summary&&<EditorDialog title="Riepilogo gare" description="Portafoglio, attività da seguire e stato dei fascicoli." wide onClose={()=>setSummary(false)}><TodayActions/><PortfolioMetrics title="Stato dei fascicoli" description=""/></EditorDialog>}
 </div>;
}
