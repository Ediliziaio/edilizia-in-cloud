import test from'node:test';import assert from'node:assert/strict';import{dossierCoverage,subjectIdentity}from'./subjects.mjs';import{checkedProposal}from'../gare-preparation/proposal.mjs';import{fixture}from'../gare-journey/fixtures.mjs';import{dgue}from'../gare-journey/service.mjs';import{mkdtemp,writeFile,rm}from'node:fs/promises';import{tmpdir}from'node:os';import path from'node:path';
test('Fascicolo: un partner non eredita anagrafica o prove dell’impresa principale',()=>{const subject={id:'partner',kind:'partner',name:'Partner',tax_id:'P',profile:{}},facts=[{key:'pec',value:'main@example.test',status:'confermato',verified_on:'2026-01-01'}],assets=[{id:'other-proof',kind:'authority',status:'confermato',reviewed_by:'r',verified_on:'2026-01-01',entity_tax_id:'MAIN',data:{}}];const result=dossierCoverage(subject,assets,facts,'2026-11-12');assert.ok(result.find(g=>g.id==='identity').missing_fields.includes('pec'));assert.deepEqual(result.find(g=>g.id==='signer').available_assets,[]);assert.equal(subjectIdentity(subject).signer,'');});
test('Fascicolo: scadenza e tipo della prova restano distinti dalla copertura anagrafica',()=>{const subject={id:'s',kind:'impresa',name:'Impresa',tax_id:'S',profile:{paese:'IT',pec:'a@example.test',sede:'Via Demo'}},asset={id:'cel',subject_id:'s',kind:'cel',status:'confermato',reviewed_by:'r',verified_on:'2026-01-01',expires_on:'2026-11-11'};const groups=dossierCoverage(subject,[asset],[],'2026-11-12');assert.equal(groups.find(g=>g.id==='identity').missing_fields.length,0);assert.equal(groups.find(g=>g.id==='experience').available_assets.length,0);});
test('Proposta CEL: conserva soltanto valori letterali, senza calcolare quote o importi',()=>{const quote='Committente Comune QA. CEL 123: categoria OG1, quota impresa 60 per cento, importo 120000 euro, periodo 2025.',p={kind:'cel',title:'CEL QA',entity_name:'',entity_tax_id:'',data:[{key:'client',value:'Comune QA'},{key:'share',value:'60'},{key:'amount',value:'72000'},{key:'category',value:'OG1'}]};const r=checkedProposal(p,quote,{quote});assert.equal(r.data.share,'60');assert.equal(r.data.category,'OG1');assert.equal(r.data.amount,undefined);assert.ok(r.warnings.some(w=>w.includes('amount')));});
for(const role of['LE','GM','OERON'])test(`Response distinta: ruolo ${role} e nome gruppo nel corretto ordine UBL`,async()=>{const dir=await mkdtemp(path.join(tmpdir(),'office-role-'));try{const source=path.join(dir,'r.xml');await writeFile(source,fixture());const r=await dgue({operation:'export',source,identity:{name:'Operatore '+role,tax_id:'QA-'+role,signer:'Firmatario sintetico',country:'IT'},answers:{Q1:'false'},lots:['LOT-1'],repetitions:{},working_only:false,confirmed:true,operator_role_code:role,group_name:'Raggruppamento sintetico'});const xml=Buffer.from(r.content_base64,'base64').toString();assert.equal(r.validation.xsd,true);assert.match(xml,new RegExp('>'+role+'</cbc:RoleCode>'));assert.match(xml,/<cbc:EconomicOperatorGroupName>Raggruppamento sintetico/);assert.match(xml,new RegExp('Operatore '+role));}finally{await rm(dir,{recursive:true,force:true});}});

test('Moduli: una citazione letterale del segnaposto non diventa un valore della gara',async()=>{const{groundedFormProposals}=await import('../gare-templates/assistance.mjs');const doc={id:'d',name:'Modello.docx',sha256:'a'.repeat(64)},quote='CIG della procedura: {{cig}}';const r=groundedFormProposals([{key:'cig',label:'CIG',supported:true}],[{field_key:'cig',value:'{{cig}}',citation:{document_id:'d',quote,page:null,section:'Sezione 1'}}],[{document_id:'d',text:quote,page:null,section:'Sezione 1'}],[doc]);assert.equal(r.accepted.length,0);assert.deepEqual(r.rejected,['cig']);});
test('Revisione moduli: valori da compilare restano bloccanti anche se il campo è non vuoto',async()=>{const{formReadiness}=await import('../gare-review/service.mjs');const r=formReadiness({preview_path:'preview',generation_snapshot:{mapping:{cig:'{{cig}}'},fields:[{key:'cig',label:'CIG',required:true,supported:true}],required_fields:['cig']}},{format:'docx_tokens'});assert.ok(r.blockers.some(b=>b.code==='PLACEHOLDER'));assert.equal(r.completed_fields,0);});

test('Fascicolo: il collegamento esplicito della prova prevale su una partita IVA condivisa', () => {
 const subject = {id:'partner', kind:'partner', name:'Partner', tax_id:'IT-001', profile:{}};
 const proof = {kind:'authority', status:'confermato', reviewed_by:'r', verified_on:'2026-01-01', entity_tax_id:'it-001'};
 const assets = [
  {...proof, id:'collegata-altrove', subject_id:'impresa'},
  {...proof, id:'collegata-al-partner', subject_id:subject.id},
  {...proof, id:'storica-senza-collegamento'},
 ];
 const result = dossierCoverage(subject, assets, [], '2026-11-12');
 assert.deepEqual(result.find(g => g.id === 'signer').available_assets, ['collegata-al-partner','storica-senza-collegamento']);
});

test('Fascicolo DGUE: una creazione concorrente restituisce il caso già registrato', async (t) => {
 const {installGareOffice} = await import('./service.mjs');
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const participation_id = 'e3000000-0000-4000-a000-000000000001';
 const source_id = 'e3000000-0000-4000-a000-000000000002';
 const subject_id = 'e3000000-0000-4000-a000-000000000003';
 const subject = {id:subject_id, name:'Operatore sintetico', tax_id:'QA', revision:2, profile:{}, status:'in_verifica'};
 const winner = {id:'caso-vincente', company_id:companyId, participation_id, source_id, subject_id};
 let lookups = 0;
 const client = {
  from(table) {
   const query = {
    eq:() => query, select:() => query, insert:() => ({select:() => ({
     single:async () => ({error:{code:'23505', message:'Caso già registrato'}}),
    })}),
    single:async () => ({data:table === 'gare_company_subjects' ? subject : {sha256:'a'.repeat(64)}}),
    maybeSingle:async () => ({data:++lookups === 1 ? null : winner}),
   };
   return query;
  },
 };
 t.mock.method(globalThis, 'fetch', async url => {
  assert.equal(url,'http://127.0.0.1:8081/api/gare-journey/dgue-inspect');
  return Response.json({questions:[{id:'domanda'}]});
 });
 let route;
 installGareOffice({use:(_prefix, handler) => {route = handler;}}, {
  auth:async () => ({client, companyId, role:'editor', config:{port:8081}}),
 });
 const input = {participation_id, source_id, subject_id, role:'SC', required:true, scope_note:'Scenario sintetico', confirmed:true};
 const req = {method:'POST', url:'/case-create', async *[Symbol.asyncIterator]() {yield JSON.stringify(input);}};
 let result;
 const res = {statusCode:200, setHeader() {}, end(raw) {result = JSON.parse(raw);}};
 await route(req, res, () => assert.fail('Rotta di creazione non riconosciuta'));
 assert.equal(res.statusCode, 200);
 assert.deepEqual(result, {...winner, question_count:1});
});

async function caseSaveFixture({ loseResponse = false } = {}) {
 const { installGareOffice } = await import('./service.mjs');
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const id = 'e3000000-0000-4000-a000-000000000001';
 const identity = { name:'Operatore sintetico', tax_id:'QA', signer:'', country:'IT' };
 const subject = { name:identity.name, tax_id:identity.tax_id, revision:2, profile:{}, status:'in_verifica' };
 let row = { id, revision:1, subject_id:'soggetto', subject_revision:2, identity, answers:{}, repetitions:{}, lot_ids:[] };
 let writes = 0;
 let route;
 const client = {
  from(table) {
   let patch;
   let revision;
   const query = {
    select:() => query,
    eq(key, value) { if (key === 'revision') revision = value; return query; },
    update(value) { patch = value; return query; },
    single:async () => ({ data:table === 'gare_company_subjects' ? subject : { ...row } }),
    maybeSingle:async () => {
     if (!patch) return { data:{ ...row } };
     if (revision !== row.revision) return { data:null };
     row = { ...row, ...patch, revision:row.revision + 1 };
     writes++;
     if (loseResponse) {
      loseResponse = false;
      return { data:null, error:{ message:'Risposta persa', code:'' }, status:0 };
     }
     return { data:{ ...row } };
    },
   };
   return query;
  },
 };
 installGareOffice({ use:(_prefix, handler) => { route = handler; } }, {
  auth:async () => ({ companyId, client, role:'editor' }),
 });
 async function save(answers) {
  const input = { id, expected_revision:1, identity, answers, repetitions:{}, lots:[] };
  const req = { method:'POST', url:'/case-save', async *[Symbol.asyncIterator]() { yield JSON.stringify(input); } };
  let result;
  const res = { statusCode:200, setHeader() {}, end(raw) { result = JSON.parse(raw); } };
  await route(req, res, () => assert.fail('Rotta di salvataggio non riconosciuta'));
  return { status:res.statusCode, result };
 }
 return { save, state:() => ({ row, writes }) };
}

test('DGUE: un commit con risposta persa viene recuperato senza riscrivere le risposte', async () => {
 const { save, state } = await caseSaveFixture({ loseResponse:true });
 const answers = { Q1:'prima risposta', Q2:false };
 const attempt = await save(answers);
 const replay = await save({ Q2:false, Q1:'prima risposta' });
 const conflict = await save({ Q1:'risposta differente' });
 assert.equal(attempt.status, 200);
 assert.deepEqual(replay, attempt);
 assert.equal(conflict.status, 409);
 assert.equal(state().row.revision, 2);
 assert.deepEqual(state().row.answers, answers);
 assert.equal(state().writes, 1);
});

test('DGUE: due salvataggi diversi non sovrascrivono il valore vincente', async () => {
 const { save, state } = await caseSaveFixture();
 const replies = await Promise.all([save({ Q1:'prima' }), save({ Q1:'seconda' })]);
 assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
 assert.equal(state().writes, 1);
 assert.deepEqual(state().row.answers, replies.find(r => r.status === 200).result.answers);
});
