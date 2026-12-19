import { useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft,ChevronRight } from 'lucide-react';
import { money } from '../domain';
import type { Participation, Tender } from '../types';
import { opportunityPhase, opportunityPhases, type OpportunityPhase } from './opportunity-pipeline';

interface Props {
 tenders: Tender[];
 participations: Map<string, Participation>;
 selectedPhase: OpportunityPhase | '';
 onPhase: (phase: OpportunityPhase | '') => void;
 renderCard: (tender: Tender) => ReactNode;
 phases?:readonly (typeof opportunityPhases[number])[];
}

export function OpportunityPipeline({ tenders, participations, selectedPhase, onPhase, renderCard,phases:configuredPhases=opportunityPhases }: Props) {
 const [showEmpty, setShowEmpty] = useState(true);
 const [collapsed,setCollapsed]=useState<Set<OpportunityPhase>>(()=>new Set());
 const phases = configuredPhases.map(phase => {
  const items = tenders.filter(tender => opportunityPhase(tender, participations.get(tender.id)) === phase.id);
  return { ...phase, items, amount: items.reduce((sum, tender) => sum + Number(tender.base_amount), 0) };
 });
 const visible = phases.filter(phase => selectedPhase ? phase.id === selectedPhase : showEmpty || phase.items.length);

 const toggle=(id:OpportunityPhase)=>setCollapsed(current=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next;});
 return <div className="ga-crm-pipeline">
  <div className="ga-crm-board-options">
   {selectedPhase ? <button type="button" className="ga-text-action" onClick={() => onPhase('')}>Mostra tutte le fasi</button>
    : <span>Scorri le fasi →</span>}
   <label><input type="checkbox" checked={showEmpty} onChange={event => setShowEmpty(event.target.checked)} />Mostra fasi vuote</label>
  </div>
  <div className="ga-crm-lanes" role="region" aria-label="Pipeline delle gare"
   tabIndex={visible.length>1?0:undefined} style={{gridTemplateColumns:visible.map(phase=>collapsed.has(phase.id)?'38px':'min(252px, 80vw)').join(' ')}}>
   {visible.map(phase => <section key={phase.id} className={`ga-crm-lane${collapsed.has(phase.id)?' ga-crm-lane--collapsed':''}`}
    aria-label={`${phase.label} · ${phase.items.length} ${phase.items.length===1?'gara':'gare'}`}
    style={{ '--phase-color': phase.color } as CSSProperties}>
    {collapsed.has(phase.id)?<button type="button" className="ga-crm-expand-lane" aria-label={`Espandi ${phase.label}`} onClick={()=>toggle(phase.id)}><ChevronRight size={13}/><span>{phase.label}</span><b>{phase.items.length}</b></button>:<>
     <header><div><h3><button type="button" aria-pressed={selectedPhase===phase.id} aria-label={`${phase.label}: ${phase.items.length} ${phase.items.length===1?'gara':'gare'}`} onClick={()=>onPhase(selectedPhase===phase.id?'':phase.id)}>{phase.label}</button></h3><b>{phase.items.length}</b><button type="button" aria-label={`Comprimi ${phase.label}`} onClick={()=>toggle(phase.id)}><ChevronLeft size={13}/></button></div><p>{money(phase.amount)} <span>· base di gara</span></p></header>
     {phase.items.length ? <ul>{phase.items.map(renderCard)}</ul>: <p className="ga-crm-lane-empty">—</p>}
    </>}
   </section>)}
  </div>
 </div>;
}
