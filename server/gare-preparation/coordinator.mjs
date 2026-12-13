import{assetProofs,replacedProofs}from'./proofs.mjs';
import{loadSubject}from'../gare-office/subjects.mjs';
import{procurementField}from'../gare-templates/assistance.mjs';
import{createHash,randomUUID}from'node:crypto';
import{ANALYSIS_REVISION,infer,privateInference}from'../gare-ai/inference.mjs';
import{READER_REVISION}from'../gare-ai/extract.mjs';
import{readingFingerprint}from'../gare-ai/reading-fingerprint.mjs';
import{stableJson,ok,fail,localPost}from'./data.mjs';
import{latest,matchAssets,todayRome}from'./knowledge.mjs';
import{canonicalField,commonFieldKey}from'../../src/modules/gare-appalti/dossier/field-key.js';
import{leaseLost,preparationLeaseSeconds,preparationRpc,requireSession,sessionInterrupted,watchLease}from'./lease.mjs';
const digest=x=>createHash('sha256').update(stableJson(x)).digest('hex');
const readingFields='document_id,sha256,pages,coverage';
const currentAnalysisVersion=(job,readings)=>job.result?.analysis_revision===ANALYSIS_REVISION
 && job.source_snapshot.every(source=>readings.some(row=>row.document_id===source.id&&row.sha256===source.sha256&&row.coverage?.reader_revision===READER_REVISION));
const currentAnalysis=(job,readings)=>!!job.result?.reading_hash&&currentAnalysisVersion(job,readings)
 && job.result.reading_hash===readingFingerprint(job.source_snapshot,readings);
export async function preparationScope(ctx,pid){
 const p=await ok(ctx.client.from('gare_participations').select('*').eq('company_id',ctx.companyId).eq('id',pid).single());
 const [docs,assets,facts,journeys,subjects,company,readings]=await Promise.all([
  ok(ctx.client.from('gare_documents').select('*').eq('tender_id',p.tender_id).eq('category','fonte').eq('archived',false)),
  ok(ctx.client.from('gare_company_assets').select('*').eq('company_id',ctx.companyId).order('id')),
  ok(ctx.client.from('gare_company_facts').select('*').eq('company_id',ctx.companyId).order('id')),
  ok(ctx.client.from('gare_journeys').select('*').eq('participation_id',pid)),ok(ctx.client.from('gare_company_subjects').select('*').eq('company_id',ctx.companyId).order('id')),ok(ctx.client.from('gare_companies').select('profile').eq('id',ctx.companyId).single()),ok(ctx.client.from('gare_document_texts').select(readingFields).eq('company_id',ctx.companyId))]);
 const replacements=await replacedProofs(ctx);const proofAssets=await assetProofs(ctx,assets,replacements);for(const a of assets)Object.assign(a,proofAssets.find(p=>p.id===a.id));const staleProofs=[...new Set([...replacements].filter(id=>assets.some(a=>a.source_file_id===id)||subjects.some(s=>s.source_file_id===id)))].sort();const sources=latest(docs).sort((a,b)=>a.id.localeCompare(b.id)),j=journeys[0];
 const criteria=await ok(ctx.client.from('gare_technical_criteria').select('id,revision').eq('participation_id',pid).order('id'));
 const snapshot={...(staleProofs.length?{stale_proofs:staleProofs}:{}),sources:sources.map(d=>({id:d.id,sha256:d.sha256,name:d.name})),assets:assets.map(a=>({id:a.id,revision:a.revision})),facts:facts.map(f=>({id:f.id,revision:f.revision})),criteria,subjects:subjects.map(({id,revision,status,source_file_id})=>({id,revision,status,source_file_id})),date:todayRome(),profile:digest(company.profile),scope:j?{kind:j.configuration.kind,phase:j.configuration.phase,form:j.configuration.form,parties:j.configuration.parties,expected_categories:j.configuration.expected_categories}:null};
 const sourceIds=new Set(sources.map(d=>d.id));
 const analysisSources=sources.filter(d=>!/\.xml$/i.test(d.name));
 const sourceReadings=readings.filter(r=>sourceIds.has(r.document_id));
 const currentReadings=sourceReadings.map(r=>({id:r.document_id,sha256:r.sha256,pages:r.pages,reader:r.coverage?.reader_revision,status:r.coverage?.status})).sort((a,b)=>a.id.localeCompare(b.id));
 // Invalidate cached results across reader/analysis upgrades while keeping the
 // original scope fingerprint usable for an explicit resume.
 const readingHash=digest({reader_revision:READER_REVISION,analysis_revision:ANALYSIS_REVISION,readings:currentReadings});
 return{p,sources,assets,facts,j,subjects,snapshot,sourceReadings,reading_hash:readingHash,analysis_reading_hash:readingFingerprint(analysisSources,sourceReadings),hash:digest({version:8,company:ctx.companyId,pid,snapshot})};
}
const delay=(ms,signal)=>new Promise((resolve,reject)=>{signal?.throwIfAborted();const timer=setTimeout(done,ms);function done(){signal?.removeEventListener('abort',stop);resolve();}function stop(){clearTimeout(timer);signal?.removeEventListener('abort',stop);reject(signal.reason);}signal?.addEventListener('abort',stop,{once:true});});
const retryable=['error','cancelled','interrupted'];
const processing=['queued','running'];
const ready=['waiting_review','done'];
const shutdown=new Error('Servizio locale in arresto');
function operationUuid(value){
 const key=digest(value);
 return `${key.slice(0,8)}-${key.slice(8,12)}-8${key.slice(13,16)}-8${key.slice(17,20)}-${key.slice(20,32)}`;
}
function childOperation(runId,step,index,previous=null){
 const operation=[runId,step,index,previous];
 if(step==='analysis')operation.push(READER_REVISION,ANALYSIS_REVISION);
 return operationUuid(operation);
}
export function createCoordinator({service,createJob,readJob}){
 const active=new Map();
 let closing=false;
 async function start(ctx,pid,{force=false,resumeId,baseRunId,operationId=randomUUID()}={}){
  if(closing)fail(shutdown.message,503);
  const scope=await preparationScope(ctx,pid);if(!scope.sources.length)fail('Carica prima gli originali della gara.');
  if(closing)fail(shutdown.message,503);
  requireSession(ctx);
  const token=randomUUID();
  async function claim({force,resumeId,baseRunId,operationId}){
   const send=()=>preparationRpc(service,'gare_claim_preparation',{
    p_company_id:ctx.companyId,p_actor_id:ctx.userId,p_participation_id:pid,p_request_hash:scope.hash,
    p_reading_hash:scope.reading_hash,p_snapshot:scope.snapshot,p_force:force,p_resume_id:resumeId??null,
    p_base_run_id:baseRunId??null,p_operation_id:operationId,p_token:token,p_lease_seconds:preparationLeaseSeconds,
   });
   try{return await send();}catch(error){
    if(error.status&&error.status<500)throw error;
    return send(); // Same fencing token if the database committed before the response was lost.
   }
  }
  let accepted=await claim({force,resumeId,baseRunId,operationId});
  const historical=accepted.run;
  const historicalHash=historical.result?.reading_hash??null;
  if(!accepted.acquired&&ready.includes(historical.status)&&historicalHash!==scope.reading_hash){
   // The original receipt can point to a historical result with no fingerprint.
   // Use an independent receipt that survives changes to the reading cache.
   const upgradeId=operationUuid(['preparation-upgrade',operationId,historical.id,historicalHash,READER_REVISION,ANALYSIS_REVISION]);
   accepted=await claim({force:true,baseRunId:historical.id,operationId:upgradeId});
  }
  const {run,acquired}=accepted;
  if(acquired){
   const controller=new AbortController();
   if(closing)controller.abort(shutdown);
   const task=execute(ctx,scope,run,token,controller).finally(()=>{
    if(active.get(run.id)?.controller===controller)active.delete(run.id);
   });
   active.set(run.id,{controller,task});
  }
  return run;
 }
 async function execute(ctx,scope,run,token,controller){
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(90*60*1000)]);
  const steps=structuredClone(run.steps||{}),result=structuredClone(run.result||{});
  const preparation={id:run.id,token};
  const write=patch=>preparationRpc(service,'gare_write_preparation',{
   p_company_id:ctx.companyId,p_actor_id:ctx.userId,p_run_id:run.id,p_token:token,
   p_lease_seconds:preparationLeaseSeconds,p_patch:patch,
  });
  const stopHeartbeat=watchLease(controller,()=>{requireSession(ctx);return write(null);});
  async function update(patch){
   requireSession(ctx);
   signal.throwIfAborted();
   if(!await write({...patch,steps,result})){controller.abort(leaseLost);throw leaseLost;}
  }
  async function checkpoint(key,next,message){
   steps[key]={...steps[key],next};
   await update({message});
  }
  async function stage(key,progress,message,task){
   signal.throwIfAborted();
   if(steps[key]?.status==='done')return;
   steps[key]={...steps[key],status:'running',detail:message};
   await update({status:'running',progress,message});
   await task();
   signal.throwIfAborted();
   steps[key]={...steps[key],status:'done',detail:'Passaggio salvato'};
   await update({progress});
  }
  function checkRecoverable(error){
   signal.throwIfAborted();
   if(sessionInterrupted(error)||error.status>=500||error instanceof SyntaxError||error.name==='TypeError')throw error;
  }
  async function currentJob(job){
   signal.throwIfAborted();
   return readJob(ctx,job.id,job.preparation_run_id===run.id?{preparation}:undefined);
  }
  async function retryJob(step,index,payload,job){
   signal.throwIfAborted();
   return createJob(ctx,{...payload,force:true},{
    preparation,resume:job,operationId:childOperation(run.id,step,index,job.id),
   });
  }
  async function attachedJob(step,index,payload,job){
   signal.throwIfAborted();
   if(!job)job=await createJob(ctx,payload,{preparation,operationId:childOperation(run.id,step,index)});
   job=await currentJob(job);
   return retryable.includes(job.status)?await retryJob(step,index,payload,job):job;
  }
  async function waitForJob(job,progress){
   while(processing.includes(job.status)){
    await delay(1500,signal);
    job=await currentJob(job);
    await update({progress:progress(job.progress),message:job.message});
   }
   return job;
  }
  try{
   await stage('inventory',5,'Controllo degli originali e del perimetro',async()=>{result.inventory=scope.sources.map(d=>({id:d.id,name:d.name,kind:d.document_kind,review:'Originale conservato; lettura e riconoscimento da verificare'}));});
   // XML is inspected structurally in the DGUE step.
   const sources=scope.sources.filter(doc=>!/\.xml$/i.test(doc.name));
   let analyses=[];
   if(steps.analysis?.status==='done'){
    const ids=result.analysis_ids??steps.analysis.job_ids??[];
    if(ids.length)analyses=await ok(ctx.client.from('gare_ai_jobs').select('*').in('id',ids));
    const signed=analyses.length===Math.ceil(sources.length/12)&&analyses.every(job=>job.status==='done'&&job.result?.reading_hash&&currentAnalysisVersion(job,scope.sourceReadings));
    if(!result.analysis_reading_hash||!signed){
     // Recheck results saved by earlier versions and their dependent phases.
     steps.analysis={...steps.analysis,status:'running',job_ids:steps.analysis.job_ids??ids};
     for(const key of ['forms','matching','technical'])delete steps[key];
     for(const field of ['analysis_ids','form_proposals','matches','questions','technical','draft_ids','review'])delete result[field];
    }
   }
   const analysisSaved=steps.analysis?.status==='done';
   await stage('analysis',15,'Lettura delle fonti e raccolta delle citazioni',async()=>{
    const saved=steps.analysis?.job_ids||[],ids=[],jobs=[];
    for(let i=0;i<sources.length;i+=12){
     const index=i/12;
     const batch=sources.slice(i,i+12);
     const batchSources=new Map(batch.map(doc=>[doc.id,doc.sha256]));
     const payload={participation_id:scope.p.id,action:'analizza',document_ids:[...batchSources.keys()],analysis_scope:'operativa',deep:false};
     let previous=saved[index]?await ok(ctx.client.from('gare_ai_jobs').select('*').eq('id',saved[index]).single()):null;
     if(previous&&(previous.input?.analysis_scope!=='operativa'||previous.source_snapshot.length!==batch.length||previous.source_snapshot.some(doc=>batchSources.get(doc.id)!==doc.sha256)))previous=null;
     async function settle(job){
      ids[index]=job.id;
      steps.analysis={...steps.analysis,job_ids:[...ids,...saved.slice(ids.length)]};
      await update({message:`Analisi ${index+1}: elaborazione salvata`});
      job=await waitForJob(job,progress=>15+Math.round(30*(i+progress/100*batch.length)/sources.length));
      if(job.status!=='done')fail(job.error||'Analisi interrotta: riprendi per completare.');
      return job;
     }
     const readBatch=()=>ok(ctx.client.from('gare_document_texts').select(readingFields).eq('company_id',ctx.companyId).in('document_id',payload.document_ids));
     let job=await settle(await attachedJob('analysis',index,payload,previous));
     if(!currentAnalysis(job,await readBatch())){
      job=await settle(await retryJob('analysis',index,payload,job));
     }
     jobs.push(job);
    }
    const readingScope=await preparationScope(ctx,scope.p.id);
    if(jobs.some(job=>!currentAnalysis(job,readingScope.sourceReadings)))
     fail('Le letture sono cambiate durante l’analisi: riprendi dai passaggi salvati.',409);
    steps.analysis={...steps.analysis,job_ids:ids};
    analyses=jobs;
    result.analysis_ids=ids;
    result.reading_hash=readingScope.reading_hash;
    result.analysis_reading_hash=readingScope.analysis_reading_hash;
   });
   if(analysisSaved&&((result.analysis_reading_hash
    ? scope.analysis_reading_hash!==result.analysis_reading_hash : scope.reading_hash!==result.reading_hash)
    || analyses.some(job=>!currentAnalysis(job,scope.sourceReadings))))
    fail('Le letture sono cambiate dopo l’analisi: avvia una nuova preparazione.');
   await stage('models',50,'Riconoscimento dei moduli originali',async()=>{
    result.contracts??=[];result.warnings??=analyses.flatMap(j=>j.result?.warnings||[]);
    const templates=scope.sources.filter(d=>/\.docx?(\.p7m)?$/i.test(d.name)||d.document_kind==='modello'&&/\.(pdf|p7m)$/i.test(d.name));
    for(let index=steps.models.next||0;index<templates.length;index++){
     signal.throwIfAborted();
     const doc=templates[index];
     if(!result.contracts.some(contract=>contract.source_document_id===doc.id)){
      try{result.contracts.push(await localPost(ctx,'templates','inspect',{participation_id:scope.p.id,document_id:doc.id},signal));}
      catch(e){checkRecoverable(e);result.warnings.push(`${doc.name}: ${e.message}. Originale disponibile nel percorso manuale.`);}
     }
     await checkpoint('models',index+1,`Modello controllato: ${doc.name}`);
    }
   });
   await stage('forms',60,'Proposte dei moduli dal fascicolo e dai testi letti',async()=>{
    result.form_proposals??=[];
    const primary=scope.subjects.find(s=>s.kind==='impresa'&&s.status!=='archiviato');
    const subject=primary?await loadSubject(ctx,primary.id):null;
    if(subject&&!subject.current)result.warnings.push('Il fascicolo dell’impresa richiede un nuovo riscontro: i valori dei moduli vanno verificati manualmente.');
    const contracts=result.contracts||[];
    const relevant=scope.sources.filter(d=>!/\.(zip|xml)$/i.test(d.name));
    for(let index=steps.forms.next||0;index<contracts.length;index++){
     signal.throwIfAborted();
     const contract=contracts[index];
     if(!result.form_proposals.some(form=>form.contract_id===contract.id)){
      const batches=[];
      if(contract.fields.some(procurementField))for(let offset=0;offset<relevant.length;offset+=12)batches.push(relevant.slice(offset,offset+12).map(d=>d.id));
      if(!batches.length)batches.push([]);
      const partial=steps.forms.partial||{next:0,proposals:[],warnings:[]};
      for(let batch=partial.next;batch<batches.length;batch++){
       signal.throwIfAborted();
       try{
        const answer=await localPost(ctx,'templates','suggest',{contract_id:contract.id,document_ids:batches[batch],...(subject?{subject_id:subject.id}:{})},signal);
        partial.proposals.push(...answer.proposals);partial.warnings.push(...answer.warnings);
       }catch(e){checkRecoverable(e);partial.warnings.push(e.message);}
       partial.next=batch+1;
       steps.forms.partial=partial;
       await update({message:`Letture salvate per il modulo: ${contract.name}`});
      }
      const proposals=[...new Map(partial.proposals.map(proposal=>[stableJson(proposal),proposal])).values()];
      result.form_proposals.push({contract_id:contract.id,proposals,warnings:[...new Set(partial.warnings)]});
     }
     delete steps.forms.partial;
     await checkpoint('forms',index+1,`Valori proposti e citazioni salvati: ${contract.name}`);
    }
   });
   await stage('dgue',65,'Inventario DGUE per operatori e lotti',async()=>{
    result.dgue_inventory??=[];
    const sources=scope.sources.filter(d=>/\.xml$/i.test(d.name));
    for(let index=steps.dgue.next||0;index<sources.length;index++){
     signal.throwIfAborted();
     const source=sources[index];
     if(!result.dgue_inventory.some(entry=>entry.source_id===source.id)){
      try{
       const meta=await localPost(ctx,'journey','dgue-inspect',{participation_id:scope.p.id,document_id:source.id},signal);
       result.dgue_inventory.push({source_id:source.id,name:source.name,questions:meta.questions.length,criteria:[...new Set(meta.questions.map(q=>q.criterion_id))].length,lots:meta.lots,can_generate:meta.can_generate,role_note:'Un fascicolo distinto per ciascun operatore; confermare ruoli, dipendenze e lotti nelle istruzioni.'});
      }catch(e){checkRecoverable(e);result.warnings.push(`${source.name}: ${e.message}`);}
     }
     await checkpoint('dgue',index+1,`DGUE controllato: ${source.name}`);
    }
   });
   await stage('matching',70,'Collegamento tra richieste e patrimonio aziendale',async()=>{
    const requirements=await ok(ctx.client.from('gare_requirements').select('*').eq('participation_id',scope.p.id));
    const proposed=analyses.flatMap(j=>j.result?.requirements||[]).filter(r=>r.citation?.grounded);
    const allRequirements=[...new Map([...requirements,...proposed].map(r=>[r.id,r])).values()];
    const keys=new Map(allRequirements.map(r=>[r.id,digest([r.id,r.description,r.threshold,r.reference_period,r.expected_proof])]));
    const matched=new Set(steps.matching.matched_requirements||[]);
    const savedMatches=new Map(result.matches?.map(match=>[match.requirement_id,match]));
    result.matches=matchAssets(allRequirements,scope.assets).map(match=>{
     const key=keys.get(match.requirement_id);
     return matched.has(key)?savedMatches.get(match.requirement_id)||match:match;
    });
    const available=scope.assets.filter(a=>a.status!=='archiviato').slice(0,30).map(a=>({id:a.id,kind:a.kind,title:a.title,entity_name:a.entity_name,entity_tax_id:a.entity_tax_id,status:a.source_replaced?'in_verifica':a.status,data:a.data,source_locator:a.source_locator}));
    if(privateInference&&available.length&&JSON.stringify(available).length<11000){
     const remaining=allRequirements.filter(r=>!matched.has(keys.get(r.id)));
     for(let offset=0;offset<remaining.length;offset+=8){
     signal.throwIfAborted();
     const batch=remaining.slice(offset,offset+8);const context=JSON.stringify({requirements:batch.map(r=>({id:r.id,description:r.description,threshold:r.threshold,period:r.reference_period,proof:r.expected_proof})),assets:available});
     if(context.length>18500)result.warnings.push('Abbinamento semantico parziale: perimetro esteso, mantenuti i suggerimenti testuali.');
     else{
      let response;try{response=await infer('abbinamenti',context,'Proponi collegamenti semantici utili fra richieste e schede. Usa soltanto gli ID forniti; nessuna equivalenza fra categorie, classifiche o certificazioni diverse. Distingui il titolare del dato, periodo, quote e disponibilità. Non decidere ammissibilità. Se manca una prova sufficiente lascia asset_ids vuoto. Per ogni collegamento indica perché può essere utile e quali verifiche restano.',{signal,deep:false});}catch(error){checkRecoverable(error);result.warnings.push(`Abbinamenti AI non disponibili per ${batch.length} richieste: conservati i riscontri testuali. ${error.message}`);}
      for(const m of response?.result.matches||[]){const target=result.matches.find(r=>r.requirement_id===m.requirement_id&&batch.some(b=>b.id===r.requirement_id));if(!target)continue;const candidates=m.asset_ids.map(id=>{const a=available.find(a=>a.id===id);return a?{id:a.id,title:a.title,status:a.status==='confermato'?'confermato':'da_verificare',reasons:[`Proposta semantica AI: ${m.reason}`,`Titolare: ${a.entity_name} · ${a.entity_tax_id}`,...m.missing_checks,'Collegamento da verificare dall’impresa, nessuna ammissibilità automatica']}:null;}).filter(Boolean);if(candidates.length)target.candidates=candidates;}
     }
     for(const item of batch)matched.add(keys.get(item.id));
     steps.matching.matched_requirements=[...matched];
     await checkpoint('matching',matched.size,`Confronto semantico: ${matched.size} richieste salvate`);
    }}else if(privateInference&&available.length)result.warnings.push('Patrimonio molto esteso: suggerimenti testuali disponibili; restringere le schede per un confronto semantico completo.');
    result.technical=analyses.flatMap(j=>j.result?.technical_criteria||[]).filter(c=>c.citation?.grounded);
    const questions=[];const seen=new Set();for(const c of result.contracts||[]){for(const f of c.fields.filter(f=>f.supported)){const key=commonFieldKey(f,c.id);const values=(result.form_proposals||[]).find(x=>x.contract_id===c.id)?.proposals.filter(x=>x.field_key===f.key)||[];if(!c.mapping[f.key]&&!values.length&&!seen.has(key)){questions.push({id:key,title:f.label,detail:canonicalField(f)?'Dato comune riutilizzabile: completalo una volta e riconferma nei modelli.':`Richiesta specifica del modello ${c.name}; non viene condivisa con altri campi omonimi.`,area:'moduli'});seen.add(key);}}if(c.format==='pdf_mapped'&&!c.constraints.mapping_confirmed)questions.push({id:c.id,title:`Conferma i campi di ${c.name}`,detail:'Il PDF non ha campi canonici: verifica le regioni nell’originale.',area:'moduli'});}
    for(const m of result.matches.filter(m=>!m.candidates.length)){const technical=/criterio\s+[a-z]\d|criterio\s+tecnico/i.test(m.description);questions.push({id:m.requirement_id,title:m.description,detail:technical?'Completa la proposta tecnica, le prove pertinenti e gli impegni del criterio.':'Nessuna scheda aziendale collegabile individuata: scegli una prova o registra la verifica manuale.',area:technical?'offerta':'requisiti'});}
    if(!scope.j)questions.unshift({id:'scope',title:'Conferma soggetti, fase e buste richieste',detail:'Attiva il percorso guidato prima di preparare la consegna.',area:'percorso'});
    if((result.dgue_inventory||[]).length)questions.push({id:'dgue-operators',title:'Completa i DGUE distinti per operatore e lotto',detail:'Il pacchetto mantiene risposte separate. Verifica quali soggetti devono produrre un DGUE nelle istruzioni.',area:'dgue'});result.questions=questions;
   });
   await stage('technical',85,'Preparazione della struttura tecnica e dei controlli',async()=>{
    const criteria=await ok(ctx.client.from('gare_technical_criteria').select('*').eq('participation_id',scope.p.id));
    result.review=criteria.filter(c=>!c.proposal?.trim()).map(c=>({severity:'attenzione',description:`Criterio ${c.code}: proposta tecnica da scrivere con prove e impegni`,offer_quote:'',verified:true}));
    if(scope.j?.configuration.expected_categories.includes('tecnica')&&criteria.length){
     let job=steps.technical?.job_ids?.[0]?await ok(ctx.client.from('gare_ai_jobs').select('*').eq('id',steps.technical.job_ids[0]).single()):null;
     job=await attachedJob('technical',0,{participation_id:scope.p.id,action:'bozza',category:'tecnica',deep:true,goal:'Organizza un capitolo per ciascun criterio registrato e relativo codice. Collega solo dati e prove del soggetto corretto; lascia da completare dati mancanti e da approvare ogni nuovo impegno. Segui i limiti espliciti. Escludi ribassi e prezzi dell’offerta economica dalla relazione tecnica. Nessun punteggio o probabilità di vittoria.'},job);
     steps.technical={...steps.technical,job_ids:[job.id]};await update({message:'Bozza tecnica per criteri in preparazione'});
     job=await waitForJob(job,progress=>85+Math.round(progress/10));
     if(job.status!=='done')fail(job.error||'Bozza tecnica interrotta: riprendi la preparazione.');result.draft_ids=job.result?.draft_id?[job.result.draft_id]:[];
    }
    result.review.push({severity:'attenzione',description:'Rivedere le proposte AI, la copertura delle pagine e i moduli prima di applicare i risultati. Firma e presentazione richiedono le operazioni sul portale.',offer_quote:'',verified:true});
   });
   const finalScope=await preparationScope(ctx,scope.p.id);
   const readingsChanged=result.analysis_reading_hash
    ? finalScope.analysis_reading_hash!==result.analysis_reading_hash : finalScope.reading_hash!==result.reading_hash;
   if(finalScope.hash!==run.request_hash||readingsChanged)fail('Il perimetro è cambiato durante l’elaborazione: conserva questi risultati e avvia una nuova preparazione.');
   result.reading_hash=finalScope.reading_hash;
   result.warnings=[...new Set(result.warnings)];
   signal.throwIfAborted();
   await update({status:'waiting_review',progress:100,message:'Preparazione salvata: rivedi proposte, dati mancanti e moduli',error:null});
  }catch(error){
   const cause=signal.aborted?signal.reason:error;
   if(!controller.signal.aborted||cause===shutdown||sessionInterrupted(cause)){
    const interrupted=signal.aborted||sessionInterrupted(cause)||cause.status>=500||cause.name==='TypeError';
    try{await write({status:interrupted?'interrupted':'error',message:'Risultati intermedi conservati. Puoi riprendere o avviare una nuova preparazione.',error:cause.message||'Elaborazione interrotta'});}
    catch{/* The persisted checkpoint remains visible, and its lease expires if the database is unreachable. */}
   }
  }finally{stopHeartbeat();}
 }
 async function cancel(ctx,id){
  const result=await preparationRpc(service,'gare_cancel_preparation',{p_company_id:ctx.companyId,p_actor_id:ctx.userId,p_run_id:id});
  if(result.cancelled)active.get(id)?.controller.abort(new Error('Interrotta dall’operatore'));
  return result;
 }
 async function stop(){
  closing=true;
  const executions=[...active.values()];
  for(const execution of executions)execution.controller.abort(shutdown);
  await Promise.allSettled(executions.map(execution=>execution.task));
 }
 return{start,cancel,stop};
}
