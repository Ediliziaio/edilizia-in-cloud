import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createCoordinator, preparationScope } from './coordinator.mjs';
import { stableJson } from './data.mjs';
import { readingFingerprint } from '../gare-ai/reading-fingerprint.mjs';
import { ANALYSIS_REVISION } from '../gare-ai/inference.mjs';
import { READER_REVISION } from '../gare-ai/extract.mjs';

const run = { id: 'run', company_id: 'company', created_by: 'creator', status: 'running', progress: 37 };

function clients() {
 const calls = [];
 const row = { ...run };
 const service = {
  from(table) {
   return {
    update(patch) {
     calls.push(['update', table, patch]);
     return { in: async (_column, statuses) => {
      if (statuses.includes(row.status)) Object.assign(row, patch);
      return { data: null, error: null };
     } };
    },
   };
  },
  rpc(name, params) {
   return { abortSignal: async () => {
    calls.push(['rpc', name, params]);
    assert.equal(name, 'gare_cancel_preparation');
    assert.equal(params.p_run_id, row.id);
    assert.equal(params.p_company_id, row.company_id);
    if (params.p_actor_id !== row.created_by) return { data: null, error: { code: 'PT403', message: 'Permesso di interruzione richiesto' } };
    row.status = 'cancelled';
    return { data: { cancelled: true, status: row.status }, error: null };
   } };
  },
 };
 const ctx = { companyId: row.company_id, userId: row.created_by, role: 'editor', client: {
  from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { ...row }, error: null }) }) }) }),
 } };
 return { service, ctx, calls, row };
}

test('l’avvio del secondo coordinatore non interrompe il lavoro del primo', async () => {
 const { service, calls, row } = clients();
 createCoordinator({ service });
 createCoordinator({ service });
 await Promise.resolve();
 assert.deepEqual(calls, []);
 assert.equal(row.status, 'running');
});

test('l’annullamento ricevuto su un altro processo rimane salvato', async () => {
 const { service, ctx, row } = clients();
 const anotherWorker = createCoordinator({ service });
 const result = await anotherWorker.cancel(ctx, row.id);
 assert.equal(result.cancelled, true);
 assert.equal(row.status, 'cancelled');
 assert.equal(row.progress, 37);
});

test('un risultato storico senza impronta restituisce lo stesso nuovo tentativo dopo il completamento', async () => {
 const source = { id: 'source', name: 'Bando.pdf', sha256: 'sha', document_kind: 'allegato', version: 1, archived: false };
 const tables = {
  gare_participations: { id: 'participation', tender_id: 'tender' }, gare_companies: { profile: {} },
  gare_documents: [source], gare_document_texts: [],
 };
 const ctx = {userId:'creator',companyId:'company',token:'dummy.'+Buffer.from(JSON.stringify({exp:9_999_999_999})).toString('base64url')+'.dummy',
  client:{from(table){
   const query={select:()=>query,eq:()=>query,order:()=>query,not:()=>query,range:()=>query,single:()=>query,
    then(resolve){return Promise.resolve({data:tables[table]??[],error:null}).then(resolve);}};
   return query;
  }},
 };
 const originalId='00000000-0000-4000-a000-000000000001';
 const legacy={...run,id:'legacy-preparation',status:'waiting_review',result:{}};
 const requests=[],upgrades=new Map();
 const coordinator=createCoordinator({service:{rpc(name,params){return{abortSignal:async()=>{
  assert.equal(name,'gare_claim_preparation');
  requests.push(params);
  if(params.p_operation_id===originalId)return{data:{run:legacy,acquired:false}};
  if(!upgrades.has(params.p_operation_id))upgrades.set(params.p_operation_id,{
   ...legacy,id:'new-preparation-'+upgrades.size,status:'queued',result:{},
  });
  return{data:{run:upgrades.get(params.p_operation_id),acquired:false}};
 }};}}});
 const accepted=await coordinator.start(ctx,'participation',{operationId:originalId});
 assert.equal(accepted.id,'new-preparation-0');
 accepted.status='done';
 tables.gare_document_texts=[{document_id:source.id,sha256:source.sha256,coverage:{reader_revision:READER_REVISION,status:'complete'},pages:[{text:'Testo aggiornato'}]}];
 accepted.result.reading_hash=(await preparationScope(ctx,'participation')).reading_hash;
 const replayed=await coordinator.start(ctx,'participation',{operationId:originalId});
 assert.equal(replayed.id,accepted.id);
 assert.equal(replayed.status,'done');
 assert.equal(upgrades.size,1);
 assert.equal(requests.length,4);
 const [first,upgrade,retry,replayedUpgrade]=requests;
 assert.equal(first.p_operation_id,retry.p_operation_id);
 assert.equal(upgrade.p_operation_id,replayedUpgrade.p_operation_id);
 assert.notEqual(upgrade.p_reading_hash,replayedUpgrade.p_reading_hash);
 assert.equal(upgrade.p_request_hash,replayedUpgrade.p_request_hash);
 for(const claim of [upgrade,replayedUpgrade]){
  assert.equal(claim.p_force,true);
  assert.equal(claim.p_base_run_id,legacy.id);
  assert.equal(claim.p_resume_id,null);
 }
});

const cases = [
 {title:'la ripresa sostituisce soltanto l’analisi che ha usato una lettura incompleta', expanded:true},
 {title:'la ripresa verifica anche una fase storica completata con figli privi di impronta', unsigned:true},
 {title:'la preparazione storica non riusa le vecchie letture anche con la stessa impronta', oldReader:true},
 {title:'la preparazione storica non riusa le analisi della pipeline precedente', oldAnalysis:true},
 {title:'una preparazione aggiornata riprende senza rielaborare i gruppi già salvati', modern:true},
];
const digest = value => createHash('sha256').update(stableJson(value)).digest('hex');

for (const {title,expanded,unsigned,oldReader,oldAnalysis,modern} of cases) test(title, async () => {
 const source = { id: 'changed-source', name: 'Bando.pdf', sha256: 'sha', document_kind: 'allegato', version: 1, archived: false };
 const unchangedSources = Array.from({length:12},(_,index)=>({...source,id:`source-${index}`,name:`Allegato ${index}.pdf`}));
 const partial = { document_id: source.id, sha256: source.sha256, pages: [{ page: 1, section: 'Pagina 1', text: 'Testo della prima pagina' }], coverage: { reader_revision: READER_REVISION, status: 'partial', partial: true, total_pages: 2 } };
 const current = { ...partial, pages: [...partial.pages, { page: 2, section: 'Pagina 2', text: 'Requisito aggiuntivo alla seconda pagina' }],
  coverage: { ...partial.coverage, status: 'complete', partial: false } };
 const unchangedReadings = unchangedSources.map(document=>({...current,document_id:document.id}));
 const cached = oldReader ? {...current,coverage:{...current.coverage,reader_revision:READER_REVISION-1}} : current;
 const previousReading = expanded ? partial : cached;
 const staleJob = { id: 'stale-job', preparation_run_id: 'run', status: 'done', progress: 100, input: { analysis_scope: 'operativa' },
  source_snapshot: [source,...unchangedSources.slice().sort((a,b)=>a.id.localeCompare(b.id)).slice(0,11)] };
 const unchangedJob = { ...staleJob, id: 'unchanged-job', source_snapshot: [unchangedSources[9]] };
 const jobs = new Map([
  [staleJob.id, {...staleJob,result:{analysis_revision:oldAnalysis?ANALYSIS_REVISION-1:ANALYSIS_REVISION,
   ...(unsigned?{}:{reading_hash:readingFingerprint(staleJob.source_snapshot,[previousReading,...unchangedReadings])}),warnings:[]}}],
  [unchangedJob.id, {...unchangedJob,result:{analysis_revision:ANALYSIS_REVISION,reading_hash:readingFingerprint(unchangedJob.source_snapshot,unchangedReadings),warnings:[]}}],
 ]);
 const tables = {
  gare_participations: { id: 'participation', tender_id: 'tender' }, gare_companies: { profile: {} },
  gare_documents: [source,...unchangedSources], gare_document_texts: [cached,...unchangedReadings],
 };
 const ctx = { userId: 'creator', companyId: 'company', token: `dummy.${Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString('base64url')}.dummy`,
  client: { from(table) {
   let id, ids, single;
   const query = {
    select: () => query, order: () => query, not: () => query, range: () => query,
    eq: (field, value) => { if(field==='id')id=value;return query; },
    in: (field, values) => { if(field==='id')ids=values;return query; },
    single: () => { single=true;return query; },
    then(resolve) {
     const data=table==='gare_ai_jobs'?(single?jobs.get(id):ids.map(id=>jobs.get(id))):tables[table]??[];
     return Promise.resolve({data,error:null}).then(resolve);
    },
   };
   return query;
  } },
 };
 const scope=await preparationScope(ctx,'participation');
 const previousRequestHash=digest({version:8,company:ctx.companyId,pid:'participation',snapshot:scope.snapshot});
 const oldReadingHash=digest(tables.gare_document_texts.map(row=>({
  id:row.document_id,sha256:row.sha256,pages:row.pages,reader:row.coverage.reader_revision,status:row.coverage.status,
 })).sort((a,b)=>a.id.localeCompare(b.id)));
 const previousResult={analysis_ids:[staleJob.id,unchangedJob.id],analysis_reading_hash:scope.analysis_reading_hash,
  reading_hash:modern?scope.reading_hash:oldReadingHash,matches:modern?[]:[{requirement_id:'obsoleto'}]};
 const interrupted={...run,status:'interrupted',request_hash:previousRequestHash,steps:{
  inventory:{status:'done'},analysis:{status:expanded?'running':'done',job_ids:[staleJob.id,unchangedJob.id]},
  ...(expanded?{}:{matching:{status:'done'}}),
 },result:expanded?{}:previousResult};
 const created=[];
 let finish;
 const completion=new Promise(resolve=>{finish=resolve;});
 const coordinator=createCoordinator({
  service:{rpc(name,params){return{abortSignal:async()=>{
   if(name==='gare_claim_preparation'){
    assert.equal(params.p_request_hash,previousRequestHash);
    if(!params.p_resume_id){
     const reused=params.p_reading_hash===oldReadingHash;
     return{data:{run:{id:reused?'old-prep':'new-prep'},acquired:false}};
    }
    return{data:{run:interrupted,acquired:true}};
   }
   if(['waiting_review','error','interrupted'].includes(params.p_patch?.status))finish(params.p_patch);
   return{data:true};
  }};}},
  createJob:async(_ctx,payload,options)=>{
   created.push({payload,options});
   tables.gare_document_texts[0]=current;
   const next={...staleJob,id:'fresh-job',result:{analysis_revision:ANALYSIS_REVISION,reading_hash:readingFingerprint(staleJob.source_snapshot,[current,...unchangedReadings]),warnings:[]}};
   jobs.set(next.id,next);
   return next;
  },
  readJob:async(_ctx,id)=>jobs.get(id),
 });
 try{
  if(oldAnalysis)assert.equal((await coordinator.start(ctx,'participation')).id,'new-prep');
  await coordinator.start(ctx,'participation',{resumeId:interrupted.id});
  const saved=await completion;
  const finalScope=await preparationScope(ctx,'participation');
  assert.equal(saved.status,'waiting_review',saved.error);
  assert.deepEqual(saved.result.analysis_ids,[modern?staleJob.id:'fresh-job',unchangedJob.id]);
  assert.equal(created.length,modern?0:1);
  if(!modern){
   assert.equal(created[0].options.resume.id,staleJob.id);
   assert.equal(created[0].payload.force,true);
   const oldOperation=digest([interrupted.id,'analysis',0,staleJob.id]).replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,'$1-$2-8$3-8$4-$5');
   assert.notEqual(created[0].options.operationId,oldOperation);
  }
  assert.equal(saved.result.analysis_reading_hash,finalScope.analysis_reading_hash);
  assert.equal(saved.result.reading_hash,finalScope.reading_hash);
  assert.deepEqual(saved.result.matches,[]);
 }finally{await coordinator.stop();}
});
