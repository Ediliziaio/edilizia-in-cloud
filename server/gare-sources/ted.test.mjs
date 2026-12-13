import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {collectPage} from './ted.mjs';

const record=i=>({'publication-number':i+'-2026','procedure-identifier':'P'+i,'publication-date':'2026-03-01','notice-title':{ita:'Test '+i}});
function environment({conflict=false,failOnce=false,linked=[]}={}){
 const versions=[],events=[],calls=[];
 const response=data=>Response.json(data);
 const service=createClient('https://local.invalid','test',{global:{fetch:async(url,init)=>{
  const u=new URL(String(url)),table=u.pathname.split('/').pop(),params=u.searchParams;
  const body=init.body&&JSON.parse(init.body);
  calls.push([table,init.method]);
  if(init.method==='POST'){
   assert.equal(init.headers.get('Prefer').includes('resolution=ignore-duplicates'),true);
   assert.ok(body.every(row=>row.company_id==='company'));
   if(table==='gare_notice_versions'){
    assert.equal(params.get('on_conflict'),'company_id,source_id,publication_number,sha256');
    const inserted=body.map((row,i)=>({...row,id:'v'+(versions.length+i),fetched_at:'2026-03-02T00:00:00Z'}));
    versions.push(...inserted);
    return response(conflict?[]:inserted);
   }
   assert.equal(table,'gare_source_changes');
   const fresh=body.filter(row=>!events.some(e=>e.tender_id===row.tender_id&&e.notice_version_id===row.notice_version_id));
   events.push(...fresh.map(row=>({...row,status:'pending'})));
   return response(fresh);
  }
  assert.equal(params.get('company_id'),'eq.company');
  if(table==='gare_notice_versions'){
   assert.equal(params.get('source_id'),'eq.TED');
   return response(versions.filter(row=>params.get('sha256').includes(row.sha256)));
  }
  if(table==='gare_tenders'){
   assert.equal(params.get('limit'),'100');
   return response(linked.slice(Number(params.get('offset')),Number(params.get('offset'))+100));
  }
  if(table==='gare_source_changes'){
   assert.equal(params.get('status'),'eq.pending');
   return response(events.filter(e=>e.status==='pending'&&params.get('notice_version_id')==='eq.'+e.notice_version_id));
  }
  assert.equal(table,'gare_participations');
  assert.equal(params.get('stage'),'eq.pronta');
  assert.equal(params.get('tender_id'),'in.(a)');
  assert.deepEqual(body,{stage:'in_revisione'});
  if(failOnce){failOnce=false;return Response.json({message:'interruzione simulata'},{status:503});}
  return new Response(null,{status:204});
 }}});
 return {calls,events,versions,run:rows=>collectPage(service,{client:service,companyId:'company'},{id:'TED'},rows)};
}

test('dieci avvisi in tre chiamate e due al riuso, senza unire lotti o procedure',async()=>{
 const state=environment();
 const rows=Array.from({length:10},(_,i)=>({...record(i),'procedure-identifier':'P'}));
 assert.equal((await state.run(rows)).notices.length,10);
 assert.equal(state.calls.length,3);
 assert.equal((await state.run(rows)).notices.length,10);
 assert.equal(state.calls.length,5);
 assert.equal(state.versions.length,10);
});
test('concorrenza, duplicati e validazione prima di scrivere',async()=>{
 const state=environment({conflict:true});
 await assert.rejects(state.run([record(1),{}]),/Identificativo/);
 assert.equal(state.calls.length,0);
 const result=await state.run([record(1),record(1)]);
 assert.equal(result.notices.length,1);
 assert.equal(result.notices[0].id,'v0');
 assert.equal(state.versions.length,1);
});
test('una rettifica interrotta è ripresa, una già revisionata non riapre la pratica',async()=>{
 const prior={source_id:'TED',publication_number:'9-2026',procedure_identifier:'P1',publication_date:'2026-01-01',fetched_at:'2026-01-02T10:00:00Z'};
 const state=environment({failOnce:true,linked:[
  ...Array.from({length:100},(_,i)=>({id:'ignored'+i,notice:{...prior,publication_date:'2026-04-04'}})),
  {id:'a',notice:prior},{id:'b',notice:{...prior,source_id:'other'}},
 ]});
 await assert.rejects(state.run([record(1)]),/interruzione/);
 assert.equal(state.events.length,1);
 assert.equal((await state.run([record(1)])).changes,0);
 state.events[0].status='reviewed';
 assert.equal((await state.run([record(1)])).changes,0);
 assert.equal(state.events.length,1);
 assert.equal(state.calls.filter(([,method])=>method==='PATCH').length,2);
});
