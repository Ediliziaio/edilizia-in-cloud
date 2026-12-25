import { dateLabel } from '../domain';
import { useEffect,useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus,Pencil,Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm,Check,EditorDialog,Empty,Field,Panel,SelectField,Status,TextField,value } from '../components';
import { downloadBlob } from '../api';
import type { GareCommunication,Participation } from '../types';

export function JourneyCommunications({participation:p}:{participation:Participation}){
 const{data,api,canEdit}=useWorkspace();const[editing,setEditing]=useState<GareCommunication|'new'|null>(null);const current=editing&&editing!=='new'?editing:undefined;
 const rows=(data.communications||[]).filter(c=>c.participation_id===p.id).sort((a,b)=>b.created_at.localeCompare(a.created_at));const documents=data.documents.filter(d=>d.tender_id===p.tender_id&&!d.archived);
 const [params]=useSearchParams();
 const selected=params.get('comunicazione');
 const focused=rows.find(c=>c.id===selected)?.id;
 useEffect(()=>{
  if(!focused)return;
  const timer=window.setTimeout(()=>{
   const row=document.getElementById(`gara-comunicazione-${focused}`);
   row?.scrollIntoView?.({block:'center'});
   row?.focus({preventScroll:true});
  },0);
  return ()=>window.clearTimeout(timer);
 },[focused]);
 return <Panel className="ga-communications-panel" title="Comunicazioni e integrazioni" description="Ricevute sul portale · risposte da gestire manualmente." action={canEdit&&<Button size="sm" variant="outline" onClick={()=>setEditing('new')}><Plus/>Registra comunicazione</Button>}>
 {!rows.length?<Empty title="Nessuna comunicazione registrata">Registra qui chiarimenti, rettifiche, integrazioni ed esito.</Empty>:<div className="space-y-3">{rows.map(c=><article key={c.id} id={`gara-comunicazione-${c.id}`} tabIndex={-1} className={focused===c.id?'ga-communication ga-focused-record':'ga-communication'}><div className="flex flex-wrap items-start justify-between gap-2"><h3>{c.title}</h3><div className="flex gap-2"><Status tone={c.status==='chiusa'?'success':'warning'}>{c.status==='chiusa'?'Gestita':c.status==='in_attesa'?'In attesa':'Aperta'}</Status>{c.blocking&&c.status!=='chiusa'&&<Status tone="danger">Da risolvere</Status>}</div></div><p>{c.body}</p><small>{c.kind} · {c.responsible}{c.due_date?` · entro ${dateLabel(c.due_date)}${c.due_time?` ${c.due_time.slice(0,5)}`:''}`:''}</small>{c.reply&&<p className="ga-communication-reply">Risposta / conclusione: {c.reply}</p>}<div className="mt-3 flex flex-wrap gap-2">{canEdit&&<Button size="sm" variant="outline" onClick={()=>setEditing(c)}><Pencil/>Gestisci comunicazione</Button>}{c.source_document_id&&<Button size="sm" variant="ghost" onClick={async()=>{const d=documents.find(d=>d.id===c.source_document_id);if(d)downloadBlob(await api.blob(d),d.name);}}><Download/>Allegato originale</Button>}</div></article>)}</div>}
 {editing&&<EditorDialog title={current?'Gestisci comunicazione':'Registra comunicazione'} description="Conserva il riferimento all’originale e il termine effettivamente indicato." onClose={()=>setEditing(null)}><ActionForm afterSave={()=>setEditing(null)} onSave={f=>{const payload={participation_id:p.id,kind:value(f,'kind'),title:value(f,'title'),body:value(f,'body'),lot_id:value(f,'lot')||null,source_document_id:value(f,'source')||null,due_date:value(f,'date')||null,due_time:value(f,'time')||null,responsible:value(f,'owner'),status:value(f,'status'),blocking:f.has('blocking'),reply:value(f,'reply')};return current?api.update('communications',current.id,payload,current.revision):api.insert('communications',payload);}}><SelectField name="kind" label="Tipo di comunicazione" defaultValue={current?.kind} options={[{value:'comunicazione',label:'Comunicazione'},{value:'chiarimento',label:'Chiarimento'},{value:'rettifica',label:'Rettifica'},{value:'integrazione',label:'Richiesta integrativa / soccorso istruttorio'},{value:'esito',label:'Esito della procedura'},{value:'ritiro',label:'Ritiro / sostituzione'}]}/><Field name="title" label="Oggetto" defaultValue={current?.title} required/><TextField name="body" label="Testo e riferimenti della comunicazione" defaultValue={current?.body} required/><SelectField name="source" label="Originale già acquisito nel fascicolo" defaultValue={current?.source_document_id||''} options={[{value:'',label:'Da acquisire / riferimento nel testo'},...documents.map(d=>({value:d.id,label:d.name}))]}/><SelectField name="lot" label="Lotto" defaultValue={current?.lot_id||''} options={[{value:'',label:'Tutti i lotti interessati'},...data.lots.filter(l=>data.participationLots.some(pl=>pl.participation_id===p.id&&pl.lot_id===l.id)).map(l=>({value:l.id,label:`Lotto ${l.code}`}))]}/><div className="grid gap-3 sm:grid-cols-2"><Field name="date" label="Termine per rispondere" type="date" defaultValue={current?.due_date||''}/><Field name="time" label="Ora · Europe/Rome" type="time" defaultValue={current?.due_time?.slice(0,5)||''}/></div><Field name="owner" label="Responsabile" defaultValue={current?.responsible||p.responsible} required/><Check name="blocking" label="La richiesta deve essere risolta prima di completare la preparazione" defaultChecked={current?.blocking}/><SelectField name="status" label="Stato" defaultValue={current?.status||'aperta'} options={[{value:'aperta',label:'Da gestire'},{value:'in_attesa',label:'In attesa di risposta o terzi'},{value:'chiusa',label:'Gestita · registrare la conclusione'}]}/><TextField name="reply" label="Risposta predisposta, invio effettuato o motivazione della chiusura" defaultValue={current?.reply}/></ActionForm></EditorDialog>}
 </Panel>;
}
