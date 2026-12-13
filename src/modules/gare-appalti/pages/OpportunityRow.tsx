import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ellipsis,FileText,ClipboardCheck,UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Status,GoLink } from '../components';
import { activeTenderDocuments } from '../tender-ux';
import { deadlineState } from '../operations';
import { money,dateLabel } from '../domain';
import { stageLabels,type Tender,type Participation } from '../types';
import { MatchExplanation } from '../journey/CommercialProfile';
import { archiveStatus,archiveLabels,opportunityKinds } from './opportunity-pipeline';
import { PreferenceActions } from './SearchTools';

export function OpportunityRow({tender,participation,originals,card=false,openChecks=0,archived=false}:{
 tender:Tender;
 participation?:Participation;
 originals:ReturnType<typeof activeTenderDocuments>;
 card?:boolean;
 openChecks?:number;
 archived?:boolean;
}) {
 const [showDetails,setShowDetails]=useState(false);
 const detailsId=useId();
 const procedure=`/azienda/gare/procedure/${tender.id}`;
 const destination=participation?`/azienda/gare/partecipazioni/${participation.id}`:procedure;
 const kind=opportunityKinds[tender.kind]||tender.kind;
 const hasRules=originals.some(doc=>doc.document_kind==='disciplinare');
 const lastOriginal=originals.reduce<string|null>((last,doc)=>!last||last<doc.created_at?doc.created_at:last,null);
 const deadline=deadlineState(tender,new Date());
 const expired=deadline.expired&&tender.kind!=='esito';

 return <li className={`ga-opportunity-item${card?' ga-opportunity-card':''}`}>
  <div className="ga-opportunity-name">
   <Link to={destination}>{tender.title}</Link>
   <p>{[tender.authority,tender.territory].filter(Boolean).join(' · ')}</p>
   <div className="ga-opportunity-status">
    {archived?<Status>{archiveLabels[archiveStatus(tender,participation)]}</Status>:participation?<Status tone="blue">{stageLabels[participation.stage]}</Status>:<Status>{kind}</Status>}
    {!hasRules&&tender.kind!=='esito'&&<span>Disciplinare da acquisire</span>}
   </div>
  </div>
  <div className="ga-opportunity-value">
   <span className="ga-opportunity-field-label">Base di gara</span><strong>{money(tender.base_amount)}</strong>
  </div>
  <div className="ga-opportunity-value ga-opportunity-date">
   <span className="ga-opportunity-field-label">Scadenza</span><strong>{dateLabel(tender.deadline_date)}</strong>
   {expired?<span className="ga-opportunity-expired">{deadline.unknown?'Scaduta · ora da verificare':'Scaduta'}{tender.deadline_time?` · ${tender.deadline_time.slice(0,5)}`:''}</span>
    :tender.deadline_date&&<span>{tender.deadline_time?.slice(0,5)||'Ora da verificare'}</span>}
  </div>
  {card&&<div className="ga-opportunity-card-meta">
   <span><FileText size={13} aria-hidden="true"/>{originals.length} {originals.length===1?'originale':'originali'}</span>
   {!!openChecks&&<span className="ga-opportunity-card-checks"><ClipboardCheck size={13} aria-hidden="true"/>{openChecks} {openChecks===1?'verifica aperta':'verifiche aperte'}</span>}
   {participation&&<span><UserRound size={13} aria-hidden="true"/>{participation.responsible||'Responsabile da assegnare'}</span>}
  </div>}
  <div className="ga-opportunity-row-actions">
   <GoLink to={destination}>{card?participation?'Gestisci gara':'Valuta gara':participation?'Continua':'Apri'}</GoLink>
   <PreferenceActions tenderId={tender.id}/>
   <Button type="button" variant="ghost" size="icon" title="Dettagli gara" aria-label={`Dettagli gara ${tender.title}`}
    aria-expanded={showDetails} aria-controls={detailsId} onClick={()=>setShowDetails(open=>!open)}>
    <Ellipsis aria-hidden="true"/>
   </Button>
  </div>
  <div id={detailsId} hidden={!showDetails} className="ga-opportunity-extra">
   <dl>
    <div><dt>Tipologia</dt><dd>{kind}</dd></div>
    <div><dt>Fonte</dt><dd>{tender.source||'Da indicare'}</dd></div>
    <div><dt>Acquisita il</dt><dd>{dateLabel(tender.created_at)}</dd></div>
    <div><dt>Originali</dt><dd>{originals.length} file{lastOriginal&&` · ultimo ${dateLabel(lastOriginal)}`}</dd></div>
    <div><dt>Disciplinare</dt><dd>{hasRules?'Acquisito':'Da acquisire'}</dd></div>
    <div><dt>Fuso orario</dt><dd>{tender.timezone}</dd></div>
   </dl>
   <MatchExplanation tender={tender}/>
  </div>
 </li>;
}
