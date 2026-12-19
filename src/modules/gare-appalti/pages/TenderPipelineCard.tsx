import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText,ShieldCheck,ListTodo,Sparkles,ClipboardCheck,Ellipsis,Clock3 } from 'lucide-react';
import { EditorDialog } from '../components';
import { deadlineState } from '../operations';
import { money,dateLabel } from '../domain';
import type { Tender,Participation } from '../types';
import { stageLabels } from '../types';
import { MatchExplanation } from '../journey/CommercialProfile';
import { PreferenceActions } from './SearchTools';
import { opportunityKinds } from './opportunity-pipeline';

export function TenderPipelineCard({tender,participation,originalCount,openChecks}:{tender:Tender;participation?:Participation;originalCount:number;openChecks:number}){
 const [details,setDetails]=useState(false);
 const base=participation?`/azienda/gare/partecipazioni/${participation.id}`:`/azienda/gare/procedure/${tender.id}`;
 const deadline=deadlineState(tender,new Date());
 const owner=participation?.responsible;
 const initials=owner?.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('');
 const shortcuts=[{label:'Documenti',tab:'documenti',icon:FileText,count:originalCount},...(participation?[{label:'Requisiti',tab:'requisiti',icon:ShieldCheck,count:openChecks},{label:'Attività',tab:'attivita',icon:ListTodo,count:0},{label:'Assistente AI',tab:'ai',icon:Sparkles,count:0},{label:'Revisione',tab:'revisioni',icon:ClipboardCheck,count:0}]:[])];
 return <li className="ga-crm-tender-card">
  <div className="ga-crm-card-title"><Link to={base} title={tender.title}>{tender.title}</Link>{owner&&<span className="ga-crm-owner" title={owner} aria-label={`Responsabile: ${owner}`}>{initials}</span>}</div>
  <p className="ga-crm-card-authority" title={`${tender.authority} · ${tender.territory}`}>{tender.authority}</p>
  <div className="ga-crm-card-data"><strong>{money(tender.base_amount)}</strong><span className={deadline.expired&&tender.kind!=='esito'?'ga-crm-date-expired':''}><Clock3 size={11}/>{dateLabel(tender.deadline_date)}{tender.deadline_time&&` · ${tender.deadline_time.slice(0,5)}`}</span></div>
  <div className="ga-crm-card-progress"><span>{originalCount} {originalCount===1?'originale':'originali'}</span>{openChecks>0&&<span>{openChecks} {openChecks===1?'verifica aperta':'verifiche aperte'}</span>}{deadline.unknown&&tender.kind!=='esito'&&<span>Termine da verificare</span>}</div>
  <div className="ga-crm-card-actions" aria-label={`Azioni ${tender.title}`}>{shortcuts.map(action=><Link key={action.tab} to={`${base}?tab=${action.tab}`} title={action.label} aria-label={`${action.label} · ${tender.title}`}><action.icon size={13}/>{action.count>0&&<b>{action.count}</b>}</Link>)}<span className="ga-crm-card-spacer"/><button type="button" title="Dettagli e preferenze" aria-label={`Dettagli gara ${tender.title}`} onClick={()=>setDetails(true)}><Ellipsis size={14}/></button></div>
  {details&&<EditorDialog title="Dettagli gara" description={tender.title} onClose={()=>setDetails(false)}><dl className="ga-crm-card-details">
   <div><dt>Stato</dt><dd>{participation?stageLabels[participation.stage]:opportunityKinds[tender.kind]||tender.kind}</dd></div>
   <div><dt>Ente</dt><dd>{tender.authority}</dd></div><div><dt>Territorio</dt><dd>{tender.territory}</dd></div><div><dt>CIG / identificativo</dt><dd>{tender.official_id||'Da indicare'}</dd></div><div><dt>Fonte</dt><dd>{tender.source||'Da indicare'}</dd></div><div><dt>Responsabile</dt><dd>{owner||'Da assegnare'}</dd></div><div><dt>Acquisita il</dt><dd>{dateLabel(tender.created_at)}</dd></div><div><dt>Fuso orario</dt><dd>{tender.timezone}</dd></div>
  </dl><div className="ga-crm-detail-actions"><Link to={base}>Apri gestione gara ↗</Link><PreferenceActions tenderId={tender.id}/>{tender.official_url&&/^https?:\/\//.test(tender.official_url)&&<a href={tender.official_url} target="_blank" rel="noopener noreferrer">Fonte ufficiale ↗</a>}</div><MatchExplanation tender={tender}/></EditorDialog>}
 </li>;
}
