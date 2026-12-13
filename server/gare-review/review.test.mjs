import test from'node:test';import assert from'node:assert/strict';import{formReadiness}from'./service.mjs';
const doc={preview_path:'preview',generation_snapshot:{fields:[{key:'name',label:'Impresa',required:true,supported:true},{key:'manual',label:'Scelta manuale',required:false,supported:true}],required_fields:['name'],mapping:{name:'Impresa QA',manual:''}}};
test('Un Word con anagrafica compilata conserva il blocco delle scelte dichiarative non gestite',()=>{const r=formReadiness({...doc,generation_snapshot:{...doc.generation_snapshot,manual_choices:3}});assert.ok(r.blockers.some(b=>b.code==='MANUAL_DECLARATIONS'));assert.equal(r.completed_fields,1);});
test('Consegna a revisione: dati obbligatori e segnaposto sono bloccanti, gli altri vuoti restano visibili',()=>{assert.equal(formReadiness(doc).blockers.length,0);assert.equal(formReadiness({...doc,generation_snapshot:{...doc.generation_snapshot,mapping:{name:''}}}).blockers[0].code,'MISSING_FIELD');assert.ok(formReadiness({...doc,generation_snapshot:{...doc.generation_snapshot,mapping:{name:'[DA COMPLETARE: Impresa]'}}}).blockers.some(x=>x.code==='PLACEHOLDER'));});
test('Consegna a revisione: PDF non mappato, anteprima assente e campi richiesti non supportati impediscono la consegna',()=>{const r=formReadiness({...doc,preview_path:null,generation_snapshot:{...doc.generation_snapshot,fields:[...doc.generation_snapshot.fields,{key:'signature',label:'Firma',required:true,supported:false}]}},{format:'pdf_mapped',constraints:{mapping_confirmed:false}});assert.deepEqual(r.blockers.map(x=>x.code).sort(),['NO_PREVIEW','PDF_MAPPING','UNSUPPORTED_FIELD']);});

test('Una Request DGUE valida può essere controllata come fonte e non consegnata come offerta', async () => {
 const {createHash} = await import('node:crypto');
 const {fixture} = await import('../gare-journey/fixtures.mjs');
 const {installGareReview} = await import('./service.mjs');
 const xml = fixture();
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const doc = {
  id:'e3000000-0000-4000-a000-000000000001', company_id:companyId,
  participation_id:'partecipazione', tender_id:'gara', revision:1,
  name:'Request.xml', storage_path:'request.xml', category:'amministrativa', signature_required:false,
  sha256:createHash('sha256').update(xml).digest('hex'),
 };
 let route;
 const writes = [];
 const client = {
  from(table) {
   const query = {
    select:() => query, eq:() => query,
    single:async () => ({data:table === 'gare_documents' ? doc : {profile:{}}}),
    update(patch) {writes.push({table, patch}); return query;},
    maybeSingle:async () => ({data:{...doc, status:'in_verifica'}}),
   };
   return query;
  },
  rpc:async () => ({data:true}),
  storage:{from:() => ({download:async () => ({data:new Blob([xml])})})},
 };
 const service = {
  from:table => ({
   insert(row) {
    writes.push({table, row});
    const response = {data:{id:'verifica', ...row}};
    return {
     select:() => ({single:async () => response}),
     then:resolve => resolve(response),
    };
   },
  }),
 };
 installGareReview({use:(_prefix, handler) => {route = handler;}}, {
  auth:async () => ({companyId, client, role:'editor', userId:'compilatore'}),
  service,
 });
 async function request(url, body) {
  const req = {method:'POST', url, async *[Symbol.asyncIterator]() {yield JSON.stringify(body);}};
  let result;
  const res = {statusCode:200, setHeader() {}, end(raw) {result = JSON.parse(raw);}};
  await route(req, res, () => assert.fail('Rotta di revisione non riconosciuta'));
  return {status:res.statusCode, result};
 }
 const handoff = await request('/handoff', {
  document_id:doc.id, expected_revision:1, preview_confirmed:true,
  declarations_confirmed:true, scope_ack:true, note:'Conferma sintetica',
 });
 assert.equal(handoff.status, 422);
 assert.ok(handoff.result.report.blockers.some(b => b.code === 'DGUE_REQUEST_AS_OFFER'));
 assert.deepEqual(writes, []);
 doc.category = 'fonte';
 doc.participation_id = null;
 const validation = await request('/validate', {document_id:doc.id});
 assert.equal(validation.status, 200);
 assert.equal(validation.result.report.detail.kind, 'Request');
 assert.equal(validation.result.report.reviewable, true);
 assert.equal(writes[0].row.purpose, 'validation');
});

async function reviewListFixture() {
 const {installGareReview} = await import('./service.mjs');
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const participationId = 'e3000000-0000-4000-a000-000000000001';
 const doc = {id:'documento', status:'bozza', category:'amministrativa'};
 const check = {id:'controllo', purpose:'handoff'};
 const client = {
  from(table) {
   const query = {
    select:() => query, eq:() => query, order:() => query, limit:() => query,
    single:async () => ({data:{id:participationId, tender_id:'gara'}}),
    maybeSingle:async () => ({data:check}),
    or:async () => ({data:[doc]}),
   };
   assert.ok(['gare_participations','gare_documents','gare_review_checks'].includes(table));
   return query;
  },
  rpc:async () => ({data:true}),
 };
 let route;
 installGareReview({use:(_prefix, handler) => {route = handler;}}, {
  auth:async () => ({companyId, client}),
 });
 async function list() {
  const req = {method:'POST', url:'/list', async *[Symbol.asyncIterator]() {yield JSON.stringify({participation_id:participationId});}};
  let result;
  const res = {statusCode:200, setHeader() {}, end(raw) {result = JSON.parse(raw);}};
  await route(req, res, () => assert.fail('Rotta di elenco non riconosciuta'));
  assert.equal(res.statusCode, 200);
  return result[0];
 }
 return {doc, check, list};
}

test('L’elenco distingue un controllo di consegna dal documento effettivamente in verifica', async () => {
 const {doc, check, list} = await reviewListFixture();
 const draft = await list();
 assert.equal(draft.handoff_current, false);
 assert.equal(draft.latest_current, true);
 assert.deepEqual(draft.latest, check);
 doc.status = 'in_verifica';
 assert.equal((await list()).handoff_current, true);
});

test('L’elenco scarta una Request storica consegnata come offerta e conserva i controlli della fonte', async () => {
 const {doc, check, list} = await reviewListFixture();
 doc.status = 'in_verifica';
 check.report = {detail:{kind:'Request'}, blockers:[], reviewable:true};
 const historical = await list();
 assert.equal(historical.handoff_current, false);
 assert.equal(historical.latest_current, false);
 assert.deepEqual(historical.latest, check);

 check.purpose = 'validation';
 assert.equal((await list()).handoff_current, false);
 assert.equal((await list()).latest_current, false);

 check.report.blockers = [{code:'DGUE_REQUEST_AS_OFFER'}];
 check.report.reviewable = false;
 const blocked = await list();
 assert.equal(blocked.handoff_current, false);
 assert.equal(blocked.latest_current, true);

 doc.category = 'fonte';
 check.report.blockers = [];
 check.report.reviewable = true;
 const source = await list();
 assert.equal(source.handoff_current, false);
 assert.equal(source.latest_current, true);

 doc.category = 'amministrativa';
 check.report.detail.kind = 'Response';
 const response = await list();
 assert.equal(response.handoff_current, true);
 assert.equal(response.latest_current, true);
});
