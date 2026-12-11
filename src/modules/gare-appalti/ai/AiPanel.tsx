import{DetailsHelp}from'../ui/DetailsHelp';
import{ResultText}from'../ui/ResultText';
import {SourceReader} from '../reader/SourceReader';
import{AIActivity}from'./AIActivity';
import { useEffect,useRef,useState } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BrainCircuit,FileSearch,MessagesSquare,PenLine,GitCompareArrows,RotateCcw,Square,Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm,Check,EditorDialog,Empty,Field,Notice,Panel,SelectField,Status,TextField,value } from '../components';
import { activeTenderDocuments } from '../tender-ux';
import { categoryLabels,type AiDeadline,type AiJob,type Citation,type Participation,type Tender } from '../types';
import { inProgress,useJobRequest } from './job-recovery';

const modes=[{id:'analizza',label:'Analizza documenti',icon:FileSearch},{id:'rispondi',label:'Chiedi alle fonti',icon:MessagesSquare},{id:'bozza',label:'Prepara una bozza',icon:PenLine},{id:'confronta',label:'Confronta versioni',icon:GitCompareArrows}] as const;
type StoredJob=AiJob & {created_by?:string;preparation_run_id?:string|null;execution_backend?:string|null};
export function AiPanel({participation:p,tender}:{participation:Participation;tender:Tender}){
 const{api,data,member,canEdit,refresh}=useWorkspace();const[params]=useSearchParams();
 const initial=modes.some(m=>m.id===params.get('mode'))?params.get('mode') as AiJob['action']:canEdit?'analizza':'rispondi';
 const[mode,setMode]=useState<AiJob['action']>(initial);const[composerOpen,setComposerOpen]=useState<boolean|null>(params.has('mode')?true:null);const[selectedId,setSelectedId]=useState(params.get('elaborazione')||'');const[busy,setBusy]=useState(false);const[source,setSource]=useState<Citation|null>(null);const[deadline,setDeadline]=useState<AiDeadline|null>(null);
 const completed=useRef(new Set<string>());
 const actionPending=useRef(false);
 const submitJob=useJobRequest();
 const sources=data.documents.filter(d=>d.tender_id===p.tender_id&&d.category==='fonte');const current=activeTenderDocuments(sources);
 const currentIds=new Set(current.map(d=>d.id));
 const defaultSources=mode==='analizza'?current.filter(d=>!/\.xml$/i.test(d.name)):current;
 const defaults=new Set((defaultSources.length?defaultSources:current).slice(0,12).map(d=>d.id));
 const requestedPair = new Set(params.get('fonti_confronto')?.split(',') || []);
 const comparePair = canEdit && requestedPair.size === 2 && [...requestedPair].every(id => sources.some(d => d.id === id)) ? requestedPair : new Set<string>();
 const status=useQuery({queryKey:['gare',member.company_id,'ai-status'],queryFn:()=>api.ai<{available:boolean;model:string;backend?:'openrouter'|'ollama';profile?:'free'|'credits';error?:string}>('status'),staleTime:15_000,retry:0});
 const jobs=useQuery({queryKey:['gare',member.company_id,'ai-jobs',p.id],queryFn:async()=>{
  const{data,error}=await api.client.from('gare_ai_jobs').select('*').eq('company_id',member.company_id).eq('participation_id',p.id).order('created_at',{ascending:false}).limit(30);
  if(error)throw error;
  const rows=data as StoredJob[];
  if(!canEdit)return rows;
  // This timestamp only determines when a status check is useful. The service
  // decides whether the job's lease is still current.
  return Promise.all(rows.map(async job=>{
   const needsStatus=job.status==='running'||job.status==='queued'&&!job.execution_backend;
   if(!needsStatus||Date.now()-Date.parse(job.updated_at)<30_000)return job;
   try{return await api.ai<StoredJob>('job-status',{id:job.id});}catch{return job;}
  }));
 },refetchInterval:q=>q.state.data?.some(j=>inProgress(j.status))?2000:false});
 const selected=jobs.data?.find(j=>j.id===selectedId)||jobs.data?.[0];
 useEffect(()=>{if(selected?.status==='done'&&!completed.current.has(selected.id)){completed.current.add(selected.id);void refresh();}},[selected?.id,selected?.status,refresh]);
 async function operation(action:()=>Promise<string>){
  if(actionPending.current)return;
  actionPending.current=true;setBusy(true);
  try{const result=await action();await refresh();await jobs.refetch();toast.success(result);}
  catch(e){toast.error(e instanceof Error?e.message:typeof e==='object'&&e&&'message'in e?String(e.message):String(e));}
  finally{actionPending.current=false;setBusy(false);}
 }
 const apply=(requirements:string[],documents:string[])=>operation(async()=>{const{error}=await api.client.rpc('gare_apply_ai_proposals',{jid:selected!.id,requirement_ids:requirements,document_ids:documents});if(error)throw error;return 'Proposte aggiunte alla checklist, da revisionare';});
 const result=selected?.status==='done'?selected.result:null;
 const savedSegments=selected?.status!=='done'?selected?.result?.analysis_checkpoint?.completed||0:0;
 const manageSelected=!!selected&&(selected.created_by===member.user_id||member.role==='admin'||!selected.created_by);
 return <div className="ga-ai-workspace space-y-4"><div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-100 bg-accent/40 p-3 sm:p-4"><div className="flex items-start gap-3"><BrainCircuit className="mt-1 h-5 w-5 text-secondary"/><div><h2 className="font-semibold text-secondary">Assistente gare con fonti</h2><p className="mt-1 text-xs text-muted-foreground">Leggi, chiedi e prepara. Ogni proposta resta da verificare.</p></div></div><div className="space-y-2 text-right"><Status tone={status.data?.available?'success':'warning'}>{status.data?.available?'AI disponibile':'Motore AI in preparazione'}</Status><p className="text-[10px] text-muted-foreground">{status.data?.model||'Modello AI'}{status.data?.profile==='free'?' · gratuito':status.data?.profile==='credits'?' · crediti aziendali':''}</p>{status.data?.error&&<p role="status" className="max-w-xs text-xs text-muted-foreground">{status.data.error}</p>}{!status.data?.available&&<button className="text-xs underline" onClick={()=>status.refetch()}>Ricontrolla disponibilità</button>}</div></div>
 <div role="group" aria-label="Strumenti AI" className="grid grid-cols-2 gap-2 xl:grid-cols-4">{modes.map(m=><button key={m.id} aria-pressed={mode===m.id} disabled={!canEdit&&m.id!=='rispondi'} onClick={()=>{setMode(m.id);setComposerOpen(true);}} className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium disabled:opacity-40 ${mode===m.id?'border-secondary bg-accent text-secondary':'bg-white text-muted-foreground hover:bg-muted/40'}`}><m.icon className="h-5 w-5 shrink-0"/>{m.label}</button>)}</div>
 <details className="ga-fold-panel ga-ai-composer" open={composerOpen??(!jobs.isPending&&!jobs.data?.length)} onToggle={e=>setComposerOpen(e.currentTarget.open)}><summary><span>Nuova elaborazione · {modes.find(m=>m.id===mode)?.label}</span><small>{sources.length} fonti disponibili</small></summary><div className="ga-fold-content"><Panel title="Fonti e istruzioni">
 {sources.length===0?<Empty title="Servono i documenti della gara">Carica prima bando e disciplinare nella scheda Documenti.</Empty>:<ActionForm key={mode + [...comparePair].join(',')} label={mode==='analizza'?'Avvia analisi':mode==='rispondi'?'Cerca nelle fonti':mode==='bozza'?'Genera proposta revisionabile':'Confronta le fonti'} busyLabel="Avvio in corso…" pendingContent={<AIActivity compact status="queued" message="Invio la richiesta al motore locale."/>} onSave={async f=>{
  if(!status.data?.available)throw new Error('Il modello AI non è ancora disponibile. Controlla lo stato del collegamento.');
  const ids=f.getAll('document_ids').map(String);
  if(mode==='confronta'&&ids.length!==2)throw new Error('Seleziona esattamente due versioni da confrontare.');
  if(mode!=='confronta'&&(ids.length===0||ids.length>12))throw new Error('Seleziona da uno a dodici documenti.');
  const analysisScope=value(f,'analysis_scope')==='integrale'?'integrale':'operativa';
  const request={participation_id:p.id,action:mode,document_ids:ids,question:value(f,'question'),goal:value(f,'goal'),category:value(f,'category')||'tecnica',
   ...(mode==='analizza'?{analysis_scope:analysisScope,deep:analysisScope==='integrale'}:{deep:f.has('deep')})};
  const job=await submitJob(JSON.stringify(request),operation_id=>api.ai<AiJob>('jobs',{...request,operation_id}));
  setSelectedId(job.id);await jobs.refetch();setComposerOpen(false);
 }}><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"><p className="col-span-full text-xs font-semibold text-muted-foreground">Seleziona le fonti da leggere {mode==='confronta'?'(esattamente due versioni)':'(da uno a dodici file)'}</p>
 {canEdit&&current.length>12&&mode!=='confronta'&&<p className="col-span-full text-xs text-muted-foreground"><Link className="underline" to={`/azienda/gare/partecipazioni/${p.id}?tab=panoramica&fase_lavoro=prepara&prepara_vista=ai`}>Usa la preparazione AI per analizzare tutti gli originali</Link></p>}
 {sources.map(d=><label key={d.id} className="flex items-center gap-3 rounded-md border px-3 py-2 text-xs"><input type="checkbox" name="document_ids" value={d.id} defaultChecked={mode==='confronta'?comparePair.has(d.id):defaults.has(d.id)} className="h-4 w-4 accent-primary"/><span className="flex-1 break-all">{d.name} · v{d.version}</span><Status>{currentIds.has(d.id)?'Attuale':'Storico'}</Status></label>)}</div>{mode==='rispondi'&&<TextField name="question" label="Che cosa vuoi verificare?" required rows={3}/>} {mode==='bozza'&&<><SelectField name="category" label="Busta di destinazione" defaultValue={params.get('category')||'tecnica'} options={Object.entries(categoryLabels).filter(([k])=>['amministrativa','tecnica','economica'].includes(k)).map(([value,label])=>({value,label}))}/><TextField name="goal" label="Documento o sezione da preparare e obiettivo" defaultValue={params.get('goal')||''} required rows={4}/><DetailsHelp title="Quando usare la bozza libera">I modelli ufficiali obbligatori si compilano negli strumenti dedicati. Dati mancanti e nuovi impegni richiedono revisione prima dell’approvazione.</DetailsHelp></>}
 {mode==='analizza'?<SelectField name="analysis_scope" label="Modalità di analisi" defaultValue="operativa"
  options={[{value:'operativa',label:'Riepilogo operativo · passaggi principali'},{value:'integrale',label:'Analisi approfondita · tutto il testo estratto'}]}/>
  : <Check name="deep" label="Usa un contesto più ampio" defaultChecked/>}
 </ActionForm>}</Panel></div></details>
 {jobs.isError&&<Notice>Impossibile leggere le elaborazioni. {jobs.error.message}</Notice>}
 {jobs.data&&jobs.data.length>0&&<div className="grid items-start gap-4 xl:grid-cols-[240px_minmax(0,1fr)]"><Panel title="Elaborazioni"><div className="max-h-[560px] space-y-2 overflow-auto">{jobs.data.map(j=><button key={j.id} onClick={()=>setSelectedId(j.id)} className={`w-full rounded-lg border p-3 text-left ${selected?.id===j.id?'border-secondary bg-accent/60':'hover:bg-muted'}`}><p className="text-xs font-semibold">{modes.find(m=>m.id===j.action)?.label}</p><p className="mt-1 text-[10px] text-muted-foreground">{new Date(j.created_at).toLocaleString('it-IT')}</p><div className="mt-2"><Status tone={j.status==='done'?'success':j.status==='error'?'danger':'warning'}>{j.status==='done'?'Da revisionare':j.status==='running'?`${j.progress}% · In elaborazione`:j.status==='queued'?'In coda':j.status==='error'?'Errore':j.status==='interrupted'?'Interrotta':'Annullata'}</Status></div>{j.input.question&&<p className="mt-2 line-clamp-2 text-[11px] text-muted-foreground">{j.input.question}</p>}</button>)}</div></Panel>
 {selected&&<Panel title={selected.status==='done'?'Risultato da revisionare':modes.find(m=>m.id===selected.action)?.label||'Elaborazione'} description={`${selected.model} · ${selected.source_snapshot.length} fonti selezionate`} action={selected.preparation_run_id?selected.status!=='done'&&<Button size="sm" variant="outline" asChild><Link to={`/azienda/gare/partecipazioni/${p.id}?tab=panoramica&fase_lavoro=prepara&prepara_vista=ai`}>Apri preparazione</Link></Button>:manageSelected&&<div className="flex gap-2">{inProgress(selected.status)?<Button size="sm" variant="outline" disabled={busy} onClick={()=>operation(async()=>{
  const stopped=await api.ai<{cancelled:boolean}>('cancel',{id:selected.id});
  return stopped.cancelled?'Elaborazione annullata':'Stato dell’elaborazione aggiornato';
 })}><Square/>Annulla</Button>:<Button size="sm" variant="outline" disabled={busy||!status.data?.available} onClick={()=>operation(async()=>{
  const job=await submitJob(`retry:${selected.id}`,operation_id=>api.ai<AiJob>('retry',{id:selected.id,operation_id}));
  setSelectedId(job.id);
  return job.status==='done'?'Risultato recuperato':inProgress(job.status)?'Elaborazione in coda':'Stato dell’elaborazione aggiornato';
 })}><RotateCcw/>{selected.status==='done'?'Rielabora':savedSegments?'Riprendi':'Riprova'}</Button>}</div>}>
 {selected.status!=='done'&&<AIActivity status={selected.status} message={selected.message} progress={selected.progress} sourceCount={selected.source_snapshot.length} sourceNames={selected.source_snapshot.map(s=>s.name)} phase={selected.action==='bozza'?'writing':selected.action==='confronta'?'matching':'reading'}/>}
 {!!savedSegments&&<p className="my-2 text-xs text-muted-foreground">
  {savedSegments} {savedSegments===1?'segmento salvato':'segmenti salvati'} · la ripresa riusa il lavoro se le fonti sono identiche.
 </p>}
 {selected.error&&<Notice>{selected.error}</Notice>}
 {result&&<div className="space-y-6">{result.warnings?.length>0&&<details className="ga-validation-warnings"><summary>Copertura e avvisi · {result.warnings.length}</summary>{result.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}{(result.summary||result.answer)&&<ResultText text={result.summary||result.answer||''}/>}
 {result.citations?.map((c,i)=><CitationRow key={i} citation={c} onOpen={setSource}/>)}
 {!!result.requirements?.length&&<section><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-secondary">Requisiti proposti</h3>{canEdit&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>apply(result.requirements!.filter(r=>r.citation.grounded).map(r=>r.id),[])}><Plus/>Aggiungi verificabili</Button>}</div><div className="space-y-3">{result.requirements.map(r=><div key={r.id} className="rounded-lg border p-4"><p className="text-sm font-medium leading-6">{r.description}</p><p className="mt-2 text-xs text-muted-foreground">{r.mandatory?'Obbligatorio':'Applicazione da verificare'}{r.evidence_id?` · Prova suggerita: ${data.evidence.find(e=>e.id===r.evidence_id)?.title||'da verificare'}`:''}</p>{r.note&&<DetailsHelp title="Nota della proposta">{r.note}</DetailsHelp>}<CitationRow citation={r.citation} onOpen={setSource}/>{canEdit&&<Button className="mt-3" size="sm" variant="outline" disabled={busy||!r.citation.grounded} onClick={()=>apply([r.id],[])}>Aggiungi da revisionare</Button>}</div>)}</div></section>}
 {!!result.required_documents?.length&&<section><h3 className="mb-3 font-semibold text-secondary">Documenti richiesti</h3><div className="space-y-3">{result.required_documents.map(d=><div key={d.id} className="rounded-lg border p-4"><p className="text-sm font-medium">{d.title}</p><p className="mt-2 text-xs text-muted-foreground">{categoryLabels[d.category]} · {d.signature_required?'Firma richiesta nella fonte':'Firma da verificare sulle istruzioni'}</p><CitationRow citation={d.citation} onOpen={setSource}/>{canEdit&&<Button className="mt-3" size="sm" variant="outline" disabled={busy||!d.citation.grounded} onClick={()=>apply([],[d.id])}>Aggiungi alla checklist</Button>}</div>)}</div></section>}
 {!!result.deadlines?.length&&<section><h3 className="mb-3 font-semibold text-secondary">Scadenze individuate</h3>{result.deadlines.map(d=><div key={d.id} className="mb-3 rounded-lg border p-4"><p className="text-sm font-medium">{d.title}</p><div className="mt-2 space-y-1">{d.validation_notes?.map((n,i)=><p key={i} className="text-xs text-amber-900">{n}</p>)}</div><p className="mt-1 text-xs">{d.date||'Data da verificare'} · {d.time||'Ora non indicata'}</p><CitationRow citation={d.citation} onOpen={setSource}/>{canEdit&&<Button className="mt-3" size="sm" variant="outline" disabled={!d.citation.grounded||!d.date} onClick={()=>setDeadline(d)}>Rivedi e applica termine</Button>}</div>)}</section>}
 {!!result.changes?.length&&<section><h3 className="mb-3 font-semibold text-secondary">Differenze e possibili impatti</h3>{result.changes.map((c,i)=><div key={i} className="mb-3 rounded-lg border p-4"><p className="text-sm font-medium leading-6">{c.description}</p><Status tone={c.comparison_verified?'blue':'warning'}>{c.comparison_verified?'Estratti delle due fonti riscontrati · interpretazione da rivedere':'Confronto non riscontrato su entrambe le fonti'}</Status><p className="mt-2 text-xs leading-6 text-muted-foreground">{c.impact}</p>{c.before_citation&&<CitationRow citation={c.before_citation} onOpen={setSource}/>}<CitationRow citation={c.after_citation||c.citation} onOpen={setSource}/></div>)}</section>}
 {result.draft_id&&<div className="rounded-lg border border-blue-200 bg-accent/50 p-5"><h3 className="font-semibold text-secondary">La proposta è pronta per l’editor</h3><p className="my-3 text-xs leading-6 text-muted-foreground">Rivedi il testo accanto alle fonti, completa i dati e salva una bozza DOCX o PDF nel fascicolo.</p><Button asChild><Link to={`/azienda/gare/partecipazioni/${p.id}/documenti/${result.draft_id}`}><PenLine/>Apri bozza e fonti</Link></Button></div>}
 {([{title:'Criteri di valutazione',items:result.criteria},{title:'Criticità',items:result.risks},{title:'Documenti non disponibili / da acquisire',items:result.missing_documents},{title:'Punti non risolti',items:result.uncertainties},{title:'Prossime azioni suggerite',items:result.next_actions}]).filter(g=>g.items?.length).map(g=><details key={g.title} className="ga-details-section"><summary>{g.title} · {g.items!.length}</summary><ul className="list-disc space-y-2 pl-5 text-xs leading-6 text-muted-foreground">{g.items!.map((s,i)=><li key={i}>{s}</li>)}</ul></details>)}
 {result.coverage&&<details className="rounded-lg bg-muted/40 p-3 text-xs"><summary className="cursor-pointer font-medium">Copertura dei documenti e consumi</summary><div className="mt-3 space-y-2">{result.coverage.map((c,i)=><p key={i}>{c.name}: {c.segments} segmenti{c.total_pages?`, ${c.pages_read}/${c.total_pages} pagine`:''}{c.kind==='archive'?` · ${c.imported_members}/${c.members} allegati acquisiti`:''}{c.partial?' · lettura da completare':''}{c.needs_visual_review?' · testo OCR/conversione da verificare':''}</p>)}<p>Input {selected.usage.input_tokens??0} token · output {selected.usage.output_tokens??0} token · {Math.round((selected.usage.duration_ms||0)/1000)} s di inferenza locale</p></div></details>}
 </div>}
 </Panel>}</div>}
 {source&&<SourceDialog citation={source} onClose={()=>setSource(null)}/>}
 {deadline&&<EditorDialog title="Conferma il termine estratto" description="Confronta con il documento ufficiale prima di modificare i dati della gara." onClose={()=>setDeadline(null)}><ActionForm afterSave={()=>setDeadline(null)} onSave={async f=>{if(deadline.kind==='presentazione')await api.update('tenders',tender.id,{deadline_date:value(f,'date'),deadline_time:value(f,'time')||null},tender.revision);else await api.insert('tasks',{participation_id:p.id,title:deadline.title,kind:deadline.kind,due_date:value(f,'date'),due_time:value(f,'time')||null,responsible:p.responsible,mandatory:true});}}><Notice>Termine attuale: {tender.deadline_date||'non indicato'} · {tender.deadline_time?.slice(0,5)||'ora non indicata'}. La proposta AI è {deadline.date} · {deadline.time||'ora da verificare'}.</Notice><div className="grid gap-4 sm:grid-cols-2"><Field label="Data confermata" name="date" type="date" defaultValue={deadline.date||''} required/><Field label="Ora confermata · Europe/Rome" name="time" type="time" defaultValue={deadline.time||''}/></div><p className="text-xs text-muted-foreground">{deadline.kind==='presentazione'?'Aggiornerà il termine ufficiale e riaprirà i controlli coinvolti.':'Creerà un’attività obbligatoria da gestire nello scadenzario.'}</p></ActionForm></EditorDialog>}
 </div>;
}
export function CitationRow({citation:c,onOpen}:{citation:Citation;onOpen:(c:Citation)=>void}){return <div className="ga-citation"><div className="ga-citation-top"><Status tone={c.grounded?'success':'danger'}>{c.grounded?'Fonte riscontrata':'Citazione da verificare'}</Status><button onClick={()=>onOpen(c)}>{c.document_name} · v{c.version}{c.page?` · p. ${c.page}`:` · ${c.section}`}</button></div><details><summary>Leggi estratto</summary><blockquote>“{c.quote}”</blockquote></details></div>;}

export function SourceDialog({citation:c,onClose}:{citation:Citation;onClose:()=>void}){
 const{data}=useWorkspace();const doc=data.documents.find(d=>d.id===c.document_id&&d.sha256===c.sha256);
 return doc?<SourceReader document={doc} initialPage={c.page} initialSection={c.section} initialQuote={c.quote} onClose={onClose}/>:<EditorDialog title="Documento sorgente" description={c.document_name} onClose={onClose}><blockquote className="rounded border p-4 text-sm leading-6">{c.quote}</blockquote><Notice>La versione originale non è disponibile in questo fascicolo. Non è possibile verificare qui la citazione.</Notice></EditorDialog>;
}
