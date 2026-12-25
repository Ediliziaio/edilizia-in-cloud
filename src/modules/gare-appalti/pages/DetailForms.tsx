import { deadlineState } from '../operations';
import{TaskAssignee}from'../dossier/TaskAssignee';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm,Check,Field,Notice,SelectField,TextField,value } from '../components';
import { categoryLabels,requirementLabels,type GareDocument,type Participation,type Requirement,type Tender,type GareTask } from '../types';
import { messaggioErrore } from "@/lib/messaggioErrore";

export function StartForm({tender,onClose}:{tender:Tender;onClose:()=>void}){
 const{data,api,member}=useWorkspace();
 const navigate=useNavigate();
 const lots=data.lots.filter(l=>l.tender_id===tender.id);
 const [selected,setSelected]=useState<string[]>(()=>lots.length===1?[lots[0].id]:[]);
 const deadline=deadlineState(tender,new Date());
 return <ActionForm label="Inizia" submitDisabled={!selected.length} afterSave={onClose} onSave={async f=>{
  const id=await api.startParticipation(tender.id,selected,value(f,'responsible'),value(f,'reason'));
  navigate(`/azienda/gare/partecipazioni/${id}?tab=panoramica&fase_lavoro=valuta`);
 }}>
  {deadline.expired&&<Notice>Il termine registrato è trascorso. Puoi valutare il fascicolo come pratica d’archivio.</Notice>}
  <Field name="responsible" label="Responsabile gare" defaultValue={member.company.profile.referente} required/>
  <fieldset className="space-y-2">
   <legend className="mb-2 text-sm font-medium">Lotti da valutare · {selected.length} di {lots.length}</legend>
   {lots.map(l=><label key={l.id} className="flex items-start gap-3 rounded-lg border p-3 text-sm">
    <input type="checkbox" name="lots" value={l.id} checked={selected.includes(l.id)} onChange={e=>setSelected(current=>e.target.checked?[...current,l.id]:current.filter(id=>id!==l.id))} className="mt-0.5 h-4 w-4 accent-primary"/>
    <span>Lotto {l.code} · {l.title}</span>
   </label>)}
   {lots.length===0&&<p className="text-xs">Aggiungi almeno un lotto da Dati gara.</p>}
  </fieldset>
  <TextField name="reason" label="Perché ti interessa" required/>
 </ActionForm>;
}
/** `decisione` arriva dal pulsante premuto («Partecipo», «Scarto»): allora si chiede solo il motivo. */
export function DecisionForm({participation:p,decisione,onClose}:{participation:Participation;decisione?:Participation['decision'];onClose:()=>void}){
 const{api}=useWorkspace();
 return <ActionForm afterSave={onClose} label={decisione==='partecipa'?'Partecipo':decisione==='non_partecipare'?'Scarto la gara':'Salva'} onSave={f=>{const decision=value(f,'decision');return api.update('participations',p.id,{decision,decision_reason:value(f,'reason'),responsible:value(f,'responsible'),stage:decision==='non_partecipare'?'non_partecipare':decision==='partecipa'?'in_preparazione':'in_valutazione'},p.revision);}}>
  {decisione?<input type="hidden" name="decision" value={decisione}/>:<SelectField name="decision" label="Decisione dell’impresa" defaultValue={p.decision} options={[{value:'approfondisci',label:'Da valutare ancora'},{value:'partecipa',label:'Partecipo'},{value:'non_partecipare',label:'Scarto'}]}/>}
  <TextField name="reason" label={decisione==='non_partecipare'?'Perché la scarti':decisione==='partecipa'?'Perché partecipi':'Motivo'} defaultValue={decisione&&decisione!==p.decision?'':p.decision_reason} required/>
  <Field name="responsible" label="Responsabile" defaultValue={p.responsible} required/>
 </ActionForm>;
}
export function RequirementForm({participation:p,requirement:r,onClose}:{participation:Participation;requirement?:Requirement;onClose:()=>void}){
 const{data,api}=useWorkspace();
 const sources=data.documents.filter(d=>d.tender_id===p.tender_id&&d.category==='fonte');
 const kinds=[{value:'da_classificare',label:'Da classificare'},{value:'generale',label:'Generale / dichiarazione'},{value:'qualificazione',label:'Qualificazione / abilitazione'},{value:'economico',label:'Capacità economica'},{value:'tecnico',label:'Capacità tecnica'},{value:'firmatario',label:'Poteri del firmatario'},{value:'esecuzione',label:'Condizioni di esecuzione'},{value:'sociale',label:'Obblighi sociali'},{value:'adempimento',label:'Adempimento / vincolo formale'},{value:'documentale',label:'Documento richiesto'},{value:'economica',label:'Offerta economica'},{value:'garanzia',label:'Garanzia'},{value:'fonte',label:'Completezza delle fonti'},{value:'coerenza_fonti',label:'Coerenza delle fonti'}];
 if(r?.kind&&!kinds.some(k=>k.value===r.kind))kinds.push({value:r.kind,label:`Tipo esistente · ${r.kind}`});
 if(!sources.length)return <Notice>Carica prima i documenti sorgente della gara. Ogni requisito deve essere collegato al documento e alla sezione da cui proviene.</Notice>;
 return <ActionForm label={r?'Salva verifica':'Salva requisito'} afterSave={onClose} onSave={f=>{
  const payload={participation_id:p.id,lot_id:value(f,'lot_id')||null,kind:value(f,'kind'),applicability:value(f,'applicability'),threshold:value(f,'threshold'),unit:value(f,'unit'),reference_period:value(f,'reference_period'),expected_proof:value(f,'expected_proof'),description:value(f,'description'),mandatory:f.has('mandatory'),status:value(f,'status'),evidence_id:value(f,'evidence_id')||null,source_document_id:value(f,'source_document_id'),source_page:Number(value(f,'source_page'))||null,source_section:value(f,'source_section'),source_quote:value(f,'source_quote'),note:value(f,'note')};
  if(!payload.source_page&&!payload.source_section)throw new Error('Indica la pagina oppure la sezione del documento sorgente.');
  if(payload.status==='non_applicabile'&&payload.note.length<3)throw new Error('Motiva perché il requisito non è applicabile.');
  return r?api.update('requirements',r.id,payload,r.revision):api.insert('requirements',payload);
 }}>
  {r&&<div className="rounded-lg border bg-slate-50 p-3"><p className="text-sm font-semibold">{r.description}</p>{r.expected_proof&&<p className="mt-1 text-xs"><strong>Riscontro richiesto:</strong> {r.expected_proof}</p>}</div>}
  <SelectField name="status" label="Esito della verifica manuale" defaultValue={r?.status||'evidenza_mancante'} options={Object.entries(requirementLabels).map(([value,label])=>({value,label}))}/>
  <SelectField name="evidence_id" label="Prova disponibile nel fascicolo impresa" defaultValue={r?.evidence_id??''} options={[{value:'',label:'Nessuna prova selezionata'},...data.evidence.map(e=>({value:e.id,label:`${e.title} · ${e.status}`}))]}/>
  <TextField name="note" label="Riscontro e verifiche ancora aperte" defaultValue={r?.note}/>
  <Notice>Se manca il riscontro, conserva uno stato aperto e annota cosa serve. Il salvataggio registra la tua verifica; non approva o presenta l’offerta.</Notice>
  <details open={!r} className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Condizione, ambito e fonte · modifica se necessario</summary><div className="mt-3 space-y-4">
   <TextField name="description" label="Requisito e condizione di applicazione" defaultValue={r?.description} required/>
   <LotField participation={p} defaultValue={r?.lot_id}/>
   <div className="grid gap-4 sm:grid-cols-2"><SelectField name="kind" label="Tipo di requisito" defaultValue={r?.kind||'da_classificare'} options={kinds}/><Field name="applicability" label="Condizione di applicazione" defaultValue={r?.applicability}/><Field name="threshold" label="Soglia come indicata nella fonte" defaultValue={r?.threshold}/><Field name="unit" label="Unità / classifica" defaultValue={r?.unit}/><Field name="reference_period" label="Periodo di riferimento" defaultValue={r?.reference_period}/><Field name="expected_proof" label="Prova richiesta dalla fonte" defaultValue={r?.expected_proof}/></div>
   <Check name="mandatory" label="Requisito obbligatorio per la partecipazione" defaultChecked={r?.mandatory??true}/>
   <SelectField name="source_document_id" label="Documento sorgente e versione" defaultValue={r?.source_document_id??sources[0]?.id} required options={sources.map(d=>({value:d.id,label:`${d.name} · v${d.version}`}))}/>
   <div className="grid gap-4 sm:grid-cols-2"><Field name="source_page" label="Pagina" type="number" min="1" defaultValue={r?.source_page??''}/><Field name="source_section" label="Sezione / punto" defaultValue={r?.source_section}/></div>
   <TextField name="source_quote" label="Estratto della fonte da verificare" defaultValue={r?.source_quote}/>
  </div></details>
 </ActionForm>;
}

export function DocumentForm({tender,participation,previous,defaultCategory='fonte',signatureRequired,defaultLotId,onClose}:{tender:Tender;participation?:Participation;previous?:GareDocument;defaultCategory?:string;signatureRequired?:boolean;defaultLotId?:string;onClose:()=>void}){
 const{api,data,refresh}=useWorkspace();const[category,setCategory]=useState(previous?.category||defaultCategory);
 const selected=new Set(data.participationLots.filter(x=>x.participation_id===participation?.id).map(x=>x.lot_id));
 return <ActionForm afterSave={onClose} label="Carica originale" onSave={async f=>{
  const files=f.getAll('file').filter((file):file is File=>file instanceof File&&!!file.name);if(!files.length)throw new Error('Seleziona almeno un file.');if(files.length>12)throw new Error('Carica al massimo 12 documenti alla volta.');
  const sig=f.has('signature_required');
  let saved=0;try{for(const file of files){await api.upload(file,{tender_id:tender.id,participation_id:category==='fonte'?null:participation?.id??null,category,document_kind:value(f,'document_kind'),lot_id:value(f,'lot_id')||null,mandatory:f.has('mandatory'),signature_required:sig,signature_declared:sig&&f.has('signature_declared'),previous_id:previous?.id??null,version:previous?previous.version+1:1});saved++;}}catch(error){await refresh();throw new Error(`${saved} file acquisiti su ${files.length}. ${messaggioErrore(error)}`, { cause: error });}
 }}><Field name="file" label={previous?`Nuova versione di ${previous.name}`:'File originale'} type="file" multiple={!previous} required help="Fino a 12 file: originali di gara fino a 50 MB, altri documenti fino a 20 MB. Il contenuto e l’hash dell’originale vengono conservati."/><Field name="category" label="Destinazione"><select id="category" name="category" value={category} disabled={!!previous} onChange={e=>setCategory(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">{Object.entries(categoryLabels).filter(([k])=>k==='fonte'||(participation&&k!=='ricevuta')).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><SelectField name="document_kind" label="Tipo di documento" defaultValue={previous?.document_kind||'allegato'} options={[{value:'allegato',label:'Allegato / modello compilato'},{value:'bando',label:'Bando'},{value:'disciplinare',label:'Disciplinare'},{value:'capitolato',label:'Capitolato'},{value:'modello',label:'Modello ufficiale da compilare'},{value:'rettifica',label:'Rettifica / chiarimento'}]}/>{participation&&category!=='fonte'&&<SelectField name="lot_id" label="Lotto di destinazione" defaultValue={previous?previous.lot_id||'':defaultLotId&&selected.has(defaultLotId)?defaultLotId:''} options={[{value:'',label:'Documento comune ai lotti selezionati'},...data.lots.filter(l=>selected.has(l.id)).map(l=>({value:l.id,label:`Lotto ${l.code} · ${l.title}`}))]}/>}{!['fonte','ricevuta'].includes(category)&&<><Check name="mandatory" label="Documento obbligatorio nella checklist" defaultChecked={previous?.mandatory??true}/><Check name="signature_required" label="Le istruzioni della gara richiedono la firma" defaultChecked={signatureRequired||previous?.signature_required}/><Check name="signature_declared" label="Confermo che questo file contiene già la firma richiesta. La firma è dichiarata dall’utente e non verificata dal sistema."/></>}<Notice>Il caricamento conserva il file originale. Una nuova versione richiede una nuova revisione; nessuna firma viene generata automaticamente.</Notice></ActionForm>;
}
export function TaskForm({participation:p,task:t,proposal,onClose}:{participation:Participation;task?:GareTask;proposal?:import("./Planning").TaskProposal;onClose:()=>void}){const{api}=useWorkspace();return <ActionForm afterSave={onClose} onSave={f=>{const payload={assignee_id:value(f,'assignee_id')||null,participation_id:p.id,lot_id:value(f,'lot_id')||null,title:value(f,'title'),kind:value(f,'kind'),due_date:value(f,'due_date'),due_time:value(f,'due_time')||null,responsible:value(f,'responsible'),mandatory:f.has('mandatory')};return t?api.update('tasks',t.id,payload,t.revision):api.insert('tasks',payload);}}><TaskAssignee defaultValue={t?.assignee_id}/><Field name="title" label="Attività / adempimento" defaultValue={t?.title??proposal?.title} required/><LotField participation={p} defaultValue={t?.lot_id}/><SelectField name="kind" label="Tipo di termine" defaultValue={t?.kind||'interna'} options={[{value:'interna',label:'Scadenza interna'},{value:'chiarimenti',label:'Richiesta chiarimenti'},{value:'sopralluogo',label:'Sopralluogo'},{value:'presentazione',label:'Adempimento per presentazione'}]}/><div className="grid gap-4 sm:grid-cols-2"><Field name="due_date" label="Data" type="date" defaultValue={t?.due_date??proposal?.due_date} required/><Field name="due_time" label="Ora · Europe/Rome" type="time" defaultValue={t?.due_time?.slice(0,5)||''}/></div><Field name="responsible" label="Responsabile" defaultValue={t?.responsible||p.responsible} required/><Check name="mandatory" label="Il completamento è obbligatorio per lo stato Pronta" defaultChecked={t?.mandatory??true}/></ActionForm>;}
export function SubmissionForm({participation:p,onClose,lotId}:{participation:Participation;onClose:()=>void;lotId?:string}){
 const{api,data}=useWorkspace();const trial=import.meta.env.MODE==='gare-local'&&/^DEMO-PROVA-/.test(data.tenders.find(t=>t.id===p.tender_id)?.official_id||'');const guided=data.journeys?.find(j=>j.participation_id===p.id);const packages=data.exports.filter(e=>e.participation_id===p.id&&!e.draft);const receipts=data.documents.filter(d=>d.participation_id===p.id&&d.category==='ricevuta');const lots=data.lots.filter(l=>data.participationLots.some(pl=>pl.participation_id===p.id&&pl.lot_id===l.id));
 if(!packages.length)return <Notice>Prepara prima un pacchetto finale. Le esportazioni di bozze non possono essere usate per registrare la presentazione.</Notice>;
 return <ActionForm afterSave={onClose} label="Registra presentazione" onSave={async f=>{if(!f.has('confirmed'))throw new Error(trial?'Conferma la simulazione locale.':'Conferma di avere effettuato la presentazione sul portale.');const args={pid:p.id,package_id:value(f,'export_id'),receipt:value(f,'receipt_id')||null,submitted:new Date(value(f,'submitted_at')).toISOString(),reference:value(f,'protocol'),expected_revision:p.revision};const{error}=guided||lots.length?await api.client.rpc('gare_record_lot_submission',{...args,lot_ids:f.getAll('lots').map(String)}):await api.client.rpc('gare_record_submission',args);if(error)throw error;}}>
 <SelectField name="export_id" label="Pacchetto effettivamente presentato" required options={packages.map(e=>({value:e.id,label:`${e.id.slice(0,8)} · ${new Date(e.created_at).toLocaleString('it-IT')}`}))}/>
 {!!lots.length&&<div className="space-y-2"><p className="text-xs font-semibold">Lotti effettivamente presentati{guided&&` · fase ${guided.configuration.phase}`}</p>{lots.map(l=><Check key={l.id} name="lots" value={l.id} defaultChecked={lotId===l.id||lots.length===1} label={`Lotto ${l.code} · ${l.title}`}/>)}<Notice>Gli altri lotti rimangono da presentare. Una nuova registrazione sostituisce il tentativo precedente solo per i lotti selezionati nella stessa fase.</Notice></div>}
 <Field name="submitted_at" label="Data e ora della presentazione · ora del dispositivo" type="datetime-local" required/><Field name="protocol" label="Protocollo / identificativo di invio"/><SelectField name="receipt_id" label="Ricevuta acquisita" options={[{value:'',label:'Non ancora acquisita: presentazione solo dichiarata'},...receipts.map(r=>({value:r.id,label:r.name}))]}/><Check name="confirmed" label={trial?'Confermo che questa registrazione è una simulazione della prova locale, senza invio a portali.':'Confermo di avere effettuato personalmente la presentazione sulla piattaforma competente.'}/><Notice>{trial?'Questa operazione salva un evento sintetico nella prova locale. Non esegue invii e non attesta una presentazione reale.':'Questa operazione registra un’attività già effettuata. Non invia documenti alla piattaforma e non verifica l’accettazione dell’offerta.'}</Notice></ActionForm>;
}

export function LotField({participation:p,defaultValue}:{participation:Participation;defaultValue?:string|null}){
 const{data}=useWorkspace();const ids=new Set(data.participationLots.filter(l=>l.participation_id===p.id).map(l=>l.lot_id));
 const lots=data.lots.filter(l=>l.tender_id===p.tender_id&&(ids.has(l.id)||l.id===defaultValue));
 const options=[{value:'',label:'Comune ai lotti selezionati'},...lots.map(l=>({value:l.id,label:`Lotto ${l.code} · ${l.title}${ids.has(l.id)?'':' · fuori selezione attuale'}`}))];
 if(defaultValue&&!lots.some(l=>l.id===defaultValue))options.push({value:defaultValue,label:'Ambito esistente da verificare'});
 return <SelectField name="lot_id" label="Ambito della verifica" defaultValue={defaultValue||''} options={options}/>;
}
