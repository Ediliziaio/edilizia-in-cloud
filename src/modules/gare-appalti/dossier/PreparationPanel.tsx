import { PreparationSummary } from './PreparationSummary';
import { correctionUrl } from '../review/review-navigation';
import { SourceReader } from '../reader/SourceReader';
import { preparationSourceChanges, preparationSources } from './preparation-sources';
import{DetailsHelp}from'../ui/DetailsHelp';
import{AIActivity}from'../ai/AIActivity';
import{useRef,useState}from'react';
import{Link,useNavigate}from'react-router-dom';
import{useQuery}from'@tanstack/react-query';
import{Sparkles,ArrowRight,Play,Square,RotateCcw}from'lucide-react';
import{Button}from'@/components/ui/button';
import{useWorkspace}from'../WorkspaceContext';
import{ActionForm,Check,EditorDialog,Notice,Panel,TextField,value}from'../components';
import { activeTenderDocuments } from '../tender-ux';
import type{AiJob,Citation,GareDocument,Participation,PreparationRun}from'../types';
import{toast}from'sonner';
import{inProgress,preparationLeaseExpired,useJobRequest}from'../ai/job-recovery';
import { messaggioErrore } from "@/lib/messaggioErrore";
const stepNames={inventory:'Originali',analysis:'Lettura AI',models:'Moduli',forms:'Valori e citazioni',dgue:'Operatori DGUE',matching:'Patrimonio e richieste',technical:'Struttura e controlli'};
type LeasedPreparation=PreparationRun & {lease_expires_at?:string|null};
export function PreparationPanel({participation:p}:{participation:Participation}){
 const{api,canEdit,refresh,data}=useWorkspace();const navigate=useNavigate();const base=`/azienda/gare/partecipazioni/${p.id}`;const[requested,setRequested]=useState(false);const[busy,setBusy]=useState(false);const[error,setError]=useState('');const[selected,setSelected]=useState('');const[review,setReview]=useState(false);
 const [resultView,setResultView]=useState<'overview'|'proposals'|'details'>('overview');
 const [picked,setPicked]=useState<Set<string>>(new Set());
 const [source,setSource]=useState<{document:GareDocument;citation:Citation}|null>(null);
 const actionPending=useRef(false);
 const submitJob=useJobRequest();
 const runs=useQuery({queryKey:['gare',api.companyId,'preparation',p.id],queryFn:async()=>{const{data,error}=await api.client.from('gare_preparation_runs').select('*').eq('participation_id',p.id).order('created_at',{ascending:false}).limit(20);if(error)throw error;return data as LeasedPreparation[];},refetchInterval:q=>q.state.data?.some(r=>inProgress(r.status))?2000:false});
 const run=runs.data?.find(r=>r.id===selected)||runs.data?.[0];const result=run?.result;const warnings=[...new Set([...(result?.warnings||[]),...(result?.form_proposals||[]).flatMap(f=>f.warnings)])];
 const analyses=useQuery({queryKey:['gare',api.companyId,'preparation-analysis',run?.id,run?.status],enabled:!!result?.analysis_ids?.length,queryFn:async()=>{const{data,error}=await api.client.from('gare_ai_jobs').select('*').in('id',result!.analysis_ids!);if(error)throw error;return data as AiJob[];}});
 // A successful poll advances this timestamp even if the row is unchanged.
 const checkedAt=runs.dataUpdatedAt;
 const working=runs.data?.find(r=>inProgress(r.status)&&!preparationLeaseExpired(r,checkedAt));
 const expired=!!run&&preparationLeaseExpired(run,checkedAt);
 const active=!!run&&inProgress(run.status)&&!expired;
 const effectiveStatus=expired?'interrupted':run?.status;
 const ready=run?.status==='waiting_review'||run?.status==='done';
 const replaceRun=ready||expired;
 const currentSources=preparationSources(data.documents,p.tender_id);
 const changes=run?preparationSourceChanges(run.snapshot.sources,currentSources):null;
 const stale=!!(changes&&(changes.added.length||changes.removed.length));
 const currentReady=ready&&!stale;
 const hasSources=currentSources.length>0;
 const stage=run?.steps.inventory?.status!=='done'?0:run.steps.matching?.status==='done'?2:1;
 const proposalRows=(analyses.data||[]).flatMap(job=>[
  ...(job.result?.requirements||[]).filter(r=>r.citation.grounded).map(r=>({id:r.id,jobId:job.id,kind:'requirement',label:r.description,citation:r.citation,recorded:data.requirements.some(v=>v.participation_id===p.id&&v.description===r.description)})),
  ...(job.result?.required_documents||[]).filter(d=>d.citation.grounded).map(d=>({id:d.id,jobId:job.id,kind:'document',label:d.title,citation:d.citation,recorded:data.documentRequests.some(v=>v.participation_id===p.id&&v.title===d.title)})),
 ]);
 const pendingProposals=proposalRows.filter(row=>!row.recorded);
 const questionOnly=(row:typeof proposalRows[number])=>row.kind==='requirement'&&/DGUE|ESPD/i.test(row.citation.document_name)&&/[?？]/.test(row.citation.quote);
 const selectableProposals=pendingProposals.filter(row=>!questionOnly(row));
 const drafts=activeTenderDocuments(data.documents.filter(d=>d.participation_id===p.id&&!['fonte','ricevuta'].includes(d.category)&&!(/\.json$/i.test(d.name)&&d.generation_snapshot?.answers)));
 const isDgue=(d:GareDocument)=>/\.xml$/i.test(d.name)&&!!(d.generation_snapshot?.dgue_case_id||d.generation_snapshot?.answers);
 const portalOnly=(d:GareDocument)=>isDgue(d)&&!!d.generation_snapshot?.dgue_case_id&&d.unresolved_fields===1;
 const incompleteForms=drafts.some(d=>!isDgue(d)&&d.unresolved_fields>0);
 const incompleteDgue=drafts.find(d=>isDgue(d)&&d.unresolved_fields>0&&!portalOnly(d));
 const analysisReviewed=run?.status==='done';
 const detailsView=resultView==='details';
 const proposalsView=resultView==='proposals';
 const changeView=(view:'overview'|'proposals'|'details')=>{setResultView(view);setPicked(new Set());};

 async function act(task:()=>Promise<unknown>,startsRun=false){
  if(actionPending.current)return;
  actionPending.current=true;
  setBusy(true);setRequested(startsRun);setError('');
  try{await task();await runs.refetch();await refresh();}
  catch(e){setError(messaggioErrore(e));}
  finally{actionPending.current=false;setBusy(false);setRequested(false);}
 }

 return <Panel className="mb-4 ga-preparation-panel" title="Preparazione AI" description="Dagli atti alle bozze, con fonti e controlli."
  action={canEdit && !working && (!currentReady||detailsView) && <Button variant={run?'outline':'default'} disabled={busy||runs.isPending||runs.isError||!hasSources} onClick={()=>act(async()=>{
   const r=await submitJob(`start:${p.id}:${run?.id||''}:${replaceRun}:${ready}`,operation_id=>api.local<PreparationRun>('preparation','start',{
    participation_id:p.id,force:replaceRun,operation_id,...(ready&&run?{base_run_id:run.id}:{}),
   }));setSelected(r.id);
  },true)}><Sparkles size={16}/> {stale?'Aggiorna analisi':run?'Nuova analisi':'Analizza e prepara'}</Button>}>
 {runs.isError&&<Notice>{runs.error.message} <button className="underline" onClick={()=>void runs.refetch()}>Riprova</button></Notice>}
 {analyses.isError&&<Notice>Non riesco a caricare le proposte. <button type="button" className="underline" onClick={()=>void analyses.refetch()}>Ricarica proposte</button></Notice>}
 {error&&<p className="my-3 text-sm text-destructive" role="alert">{error}</p>}
 {!hasSources && <p className="text-sm">Acquisisci gli originali per iniziare. <Link className="font-semibold underline" to={`${base}?tab=documenti&documenti_vista=archivio`}>Apri archivio file</Link></p>}
 {!run&&!requested&&hasSources&&<DetailsHelp title="Che cosa prepara l’AI">Legge gli originali e raccoglie citazioni, requisiti e dati da proporre per i moduli. Puoi rivedere tutto prima di applicare le proposte.</DetailsHelp>}
 {working && working.id!==run?.id && <Button size="sm" variant="outline" onClick={()=>setSelected(working.id)}>Torna all’analisi in corso <ArrowRight size={14}/></Button>}
 {requested && !active && <AIActivity status="queued" labels={['Originali','Analisi','Proposte']} message="Avvio della preparazione locale."/>}
 {run&&(!requested || active)&&<>
 {(!currentReady||detailsView)&&<AIActivity status={effectiveStatus!} progress={run.progress} message={expired?'Il servizio non ha rinnovato l’elaborazione. I passaggi salvati sono conservati.':run.message} sourceCount={run.snapshot.sources.length}
  sourceNames={run.snapshot.sources.map(s=>s.name)} stage={stage} labels={['Originali','Analisi','Proposte']}/>}
 {ready && stale && changes && <div className="ga-prep-stale" role="status">
  <strong>Originali cambiati dopo questa analisi</strong>
  <p>Aggiorna l’analisi per applicare le proposte agli atti correnti.</p>
  <details><summary>Vedi i file interessati</summary>
   {changes.added.map(source=><p key={`added-${source.id}`}>Corrente · {source.name}</p>)}
   {changes.removed.map(source=><p key={`removed-${source.id}`}>Dall’analisi precedente · {source.name}</p>)}
  </details>
 </div>}
 {currentReady&&<>
  {resultView!=='overview'&&<div className="ga-prep-view-back"><Button type="button" size="sm" variant="ghost" onClick={()=>changeView('overview')}>← Torna al riepilogo</Button><strong>{proposalsView?'Conferma le richieste della gara':'Fonti, lettura e strumenti avanzati'}</strong></div>}
  {resultView==='overview'&&<PreparationSummary sourceCount={run.snapshot.sources.length} proposalCount={pendingProposals.length} draftCount={drafts.length} incompleteDrafts={incompleteForms} incompleteDgue={!!incompleteDgue} dgueUrl={incompleteDgue?correctionUrl(incompleteDgue)||undefined:undefined} portalChecks={drafts.filter(portalOnly).length} reviewed={analysisReviewed} loading={analyses.isFetching} unavailable={analyses.isError} base={base} onProposals={()=>changeView('proposals')} onDetails={()=>changeView('details')}/>}
  {detailsView&&analyses.data?.some(job=>job.input.analysis_scope==='operativa')&&<Notice>Sintesi dei passaggi selezionati. <Link className="font-semibold underline" to={`${base}?tab=ai`}>Apri analisi con le fonti</Link></Notice>}
 </>}
 {canEdit && (active || !stale && ['error','interrupted','cancelled'].includes(effectiveStatus!)) && <div className="my-3 flex gap-2">
  {active ? <Button size="sm" variant="outline" disabled={busy} onClick={()=>act(()=>api.local('preparation','cancel',{id:run.id}))}><Square size={14}/>Interrompi</Button>
   : <Button size="sm" disabled={busy||!!working} onClick={()=>act(()=>submitJob(`resume:${run.id}`,operation_id=>api.local('preparation','resume',{id:run.id,participation_id:p.id,operation_id})),true)}><RotateCcw size={14}/>Riprendi dai passaggi salvati</Button>}
 </div>}
 {(!currentReady||detailsView)&&<details className="ga-details-section"><summary>Fasi e risultati salvati · {Object.values(run.steps).filter(s=>s.status==='done').length}/{Object.keys(stepNames).length}</summary><div className="ga-prep-steps">{Object.entries(stepNames).map(([id,label],i)=><div key={id} data-status={run.steps[id]?.status==='running'&&!active?'waiting':run.steps[id]?.status||'waiting'}><span>{run.steps[id]?.status==='done'?'✓':i+1}</span><strong>{label}</strong><small>{run.steps[id]?.status==='done'?'Salvato':run.steps[id]?.status==='running'?active?'In corso':'Sospeso':'In attesa'}</small></div>)}</div></details>}
 {run.error&&<Notice>{run.error}</Notice>}
 {detailsView&&!!warnings.length&&<details className="my-3 rounded border p-3"><summary className="cursor-pointer text-xs font-semibold">Copertura e limiti della preparazione · {warnings.length}</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
 {detailsView&&(result?.questions||[]).length>0&&<section className="my-4"><h3 className="mb-2 text-sm font-semibold">Rilievi dell’analisi salvata · {result!.questions!.length}</h3><DetailsHelp title="Quando sono stati rilevati">Fotografia dell’analisi selezionata. I rilievi possono essere già risolti: consulta Valuta e Revisiona per lo stato attuale.</DetailsHelp><div className="ga-prep-questions">{result!.questions!.slice(0,10).map(q=><div key={q.id}><strong>{q.title}</strong><details><summary>Dettagli</summary><p>{/criterio\s+[a-z]\d|criterio\s+tecnico/i.test(q.title)?'Completa la proposta tecnica, le prove pertinenti e gli impegni del criterio.':q.detail}</p></details><Link to={`/azienda/gare/partecipazioni/${p.id}${q.area==='dgue'?'?tab=documenti&documenti_vista=dgue':q.area==='moduli'?'?tab=documenti&documenti_vista=ufficio':q.area==='percorso'?'/prepara?vista=dati':q.area==='offerta'||/criterio\s+[a-z]\d|criterio\s+tecnico/i.test(q.title)?'?tab=offerta':'?tab=requisiti'}`}>{analysisReviewed?'Consulta':'Completa'} <ArrowRight size={12}/></Link></div>)}</div>{result!.questions!.length>10&&<p className="mt-2 text-xs text-muted-foreground">Le altre richieste sono disponibili nei moduli e nei requisiti collegati.</p>}</section>}
 {(proposalsView||detailsView)&&!!proposalRows.length&&canEdit&&['waiting_review','done'].includes(run.status)&&<ActionForm label={`Aggiungi ${picked.size} proposte al fascicolo`} submitDisabled={stale||picked.size===0} afterSave={()=>changeView('overview')} onSave={async f=>{for(const job of analyses.data!){const requirements=f.getAll('requirement').map(String).filter(id=>selectableProposals.some(row=>row.jobId===job.id&&row.kind==='requirement'&&row.id===id));const documents=f.getAll('document').map(String).filter(id=>job.result?.required_documents?.some(r=>r.id===id));if(requirements.length||documents.length){const{error}=await api.client.rpc('gare_apply_ai_proposals',{jid:job.id,requirement_ids:requirements,document_ids:documents});if(error)throw error;}}await refresh();toast.success('Richieste aggiunte al fascicolo, da verificare');}}>
  <div className="ga-proposals-list-header"><span>{pendingProposals.length} {analysisReviewed?'proposte non aggiunte':'proposte ancora da scegliere'}</span><button type="button" onClick={()=>setPicked(picked.size?new Set():new Set(selectableProposals.map(row=>`${row.kind}:${row.id}`)))}>{picked.size?'Deseleziona tutte':'Seleziona tutte'}</button></div>
  <div className="ga-proposals-review-list">{proposalRows.map(row=>{const key=`${row.kind}:${row.id}`;return <article key={`${row.jobId}:${key}`}><label><input type="checkbox" name={row.kind} value={row.id} disabled={row.recorded||questionOnly(row)} checked={row.recorded||picked.has(key)} onChange={event=>setPicked(previous=>{const next=new Set(previous);if(event.target.checked)next.add(key);else next.delete(key);return next;})}/><span><small>{row.recorded?'Già nel fascicolo':row.kind==='requirement'?'Proposta di requisito':'Proposta di documento'}</small>{' '}<strong>{row.label}</strong></span></label>{questionOnly(row)&&<p className="ga-proposal-caution">È una domanda del questionario. Non viene aggiunta come obbligo. <Link to={`${base}?tab=panoramica&fase_lavoro=prepara&prepara_vista=dgue`}>Apri DGUE</Link></p>}<details><summary>Leggi la fonte{row.citation.page?` · pagina ${row.citation.page}`:''}</summary><p>{row.citation.document_name}</p><blockquote>{row.citation.quote}</blockquote><button type="button" className="ga-text-action" onClick={()=>{const document=data.documents.find(d=>d.id===row.citation.document_id);if(document)setSource({document,citation:row.citation});}}>Apri originale e testo letto<ArrowRight size={12}/></button></details></article>;})}</div>
  <Check name="confirmed" required label="Ho riletto le fonti delle proposte selezionate"/>
 </ActionForm>}
 {proposalsView&&currentReady&&canEdit&&run.status==='waiting_review'&&<div className="ga-analysis-finish"><p>Le proposte non aggiunte restano consultabili nelle fonti. {picked.size>0?'Applica o deseleziona prima le proposte scelte.':'Registra cosa hai verificato e prosegui con i moduli.'}</p><Button type="button" disabled={!!working||picked.size>0||analyses.isFetching||analyses.isError} onClick={()=>setReview(true)}>Concludi analisi e passa ai moduli<ArrowRight size={15}/></Button></div>}
 {detailsView&&analysisReviewed&&result?.review_note&&<Notice><strong>Nota della revisione</strong><p>{result.review_note}</p></Notice>}
 {(proposalsView||detailsView)&&!!result?.technical?.length&&canEdit&&['waiting_review','done'].includes(run.status)&&<ActionForm label="Crea la griglia tecnica selezionata" submitDisabled={stale} onSave={async f=>{await api.local('preparation','apply-criteria',{id:run.id,selected:f.getAll('criterion').map(String),confirmed:true});await refresh();}}><details className="rounded border p-3"><summary className="cursor-pointer text-sm font-semibold">Criteri tecnici estratti · {result.technical.length}</summary><div className="mt-3 space-y-3">{result.technical.map(c=><div key={c.id}><Check name="criterion" value={c.id} label={`${c.code} · ${c.title}${c.max_points?' · '+c.max_points+' punti':''}`}/><p className="ml-6 text-xs text-muted-foreground">{c.limits} · {c.citation.quote}</p></div>)}</div></details><Check name="confirmed" required label="Ho verificato codici, pesi e limiti nell’originale; i criteri esistenti non vengono sovrascritti"/></ActionForm>}
 {detailsView&&!!result?.matches?.length&&<details className="my-4 rounded border p-3"><summary className="cursor-pointer text-sm font-semibold">Patrimonio collegabile ai requisiti · {result.matches.length}</summary><div className="mt-3 space-y-3">{result.matches.map((m,i)=><div key={`${m.requirement_id}_${i}`} className="border-b pb-3 text-xs"><strong>{m.description}</strong>{m.candidates.length?m.candidates.map(a=><p key={a.id} className="mt-2">{a.title} · {a.status==='confermato'?'Dati riscontrati':'Da verificare'}<span className="mt-1 block text-muted-foreground">{a.reasons.join(' · ')}</span></p>):<p className="mt-1 text-muted-foreground">Nessuna scheda individuata. Puoi collegare una prova manualmente.</p>}</div>)}</div></details>}
 {detailsView&&!!result?.review?.length&&<details className="ga-validation-warnings"><summary>Punti per la revisione · {result.review.length}</summary>{result.review.map((r,i)=><p key={i}>{r.description}</p>)}</details>}
 {detailsView&&<details className="ga-details-section"><summary>Altre azioni e bozze tecniche</summary><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" asChild><Link to={`${base}?tab=panoramica&fase_lavoro=prepara&prepara_vista=moduli`}>Apri moduli<ArrowRight/></Link></Button>{canEdit&&['waiting_review','done'].includes(run.status)&&!result?.draft_ids?.length&&<Button size="sm" variant="outline" disabled={busy||!!working||stale} onClick={()=>act(async()=>{const job=await api.local<AiJob>('preparation','technical-draft',{participation_id:p.id,confirmed:true});navigate(`${base}?tab=ai&elaborazione=${encodeURIComponent(job.id)}`);})}><Play/>Prepara bozza dalla griglia</Button>}{result?.draft_ids?.map(id=><Button key={id} size="sm" variant="outline" asChild><Link to={`/azienda/gare/partecipazioni/${p.id}/documenti/${id}`}>Apri la bozza tecnica coordinata<ArrowRight/></Link></Button>)}<Button size="sm" variant="ghost" asChild><Link to={`/azienda/gare/partecipazioni/${p.id}?tab=ai`}>Apri analisi e bozze</Link></Button>{canEdit&&run.status==='waiting_review'&&<Button size="sm" onClick={()=>setReview(true)}>Registra revisione dei risultati</Button>}</div></details>}
 {source&&<SourceReader document={source.document} initialPage={source.citation.page} initialSection={source.citation.section} initialQuote={source.citation.quote} onClose={()=>setSource(null)}/>}
 {review&&<EditorDialog title="Registra la revisione della preparazione" description="Questa registrazione riguarda i risultati AI. Requisiti, documenti, firma e invio conservano i propri controlli." onClose={()=>setReview(false)}><ActionForm label="Registra revisione" afterSave={()=>{setReview(false);navigate(`${base}?tab=panoramica&fase_lavoro=prepara&prepara_vista=moduli`);}} onSave={async f=>{await api.local('preparation','complete',{id:run.id,note:value(f,'note'),confirmed:true});await runs.refetch();await refresh();}}><TextField name="note" label="Risultati verificati, elementi applicati e attività ancora da completare" required minLength={10}/><Check name="confirmed" required label="Ho controllato i risultati; questa verifica non dichiara pronta o presentata l’offerta"/></ActionForm></EditorDialog>}
 </>}
 {(runs.data?.length||0)>1&&<details className="mt-4"><summary className="cursor-pointer text-xs text-muted-foreground">Preparazioni precedenti · {runs.data!.length-1}</summary><div className="mt-2 flex flex-wrap gap-2">{runs.data!.map(r=><Button key={r.id} size="sm" variant="outline" aria-pressed={r.id===run?.id} onClick={()=>setSelected(r.id)}>{new Date(r.created_at).toLocaleString('it-IT')} · {r.status}</Button>)}</div></details>}
 </Panel>;
}
