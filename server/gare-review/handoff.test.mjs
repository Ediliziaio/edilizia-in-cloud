import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { installGareReview } from './service.mjs';

test('La risposta persa dopo la consegna conserva documento, controllo e registro, con replay per il compilatore', async () => {
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const buffer = Buffer.from('Offerta sintetica');
 let document = {
  id:'e3000000-0000-4000-a000-000000000001', company_id:companyId,
  participation_id:'partecipazione', tender_id:'gara', revision:1, status:'bozza',
  name:'Offerta.txt', storage_path:'offerta.txt', category:'amministrativa', signature_required:false,
  sha256:createHash('sha256').update(buffer).digest('hex'),
 };
 const checks = new Map();
 const audit = [];
 let route;
 const lost = { error:{ message:'Risposta persa dopo il commit', code:'' }, status:0, data:null };
 const client = {
  from(table) {
   const query = {
    select:() => query, eq:() => query, update:() => query,
    single:async () => ({ data:table === 'gare_documents' ? { ...document } : { profile:{} } }),
    maybeSingle:async () => {
     document = { ...document, revision:2, status:'in_verifica' };
     return lost;
    },
   };
   return query;
  },
  rpc:async () => ({ data:true }),
  storage:{ from:() => ({ download:async () => ({ data:new Blob([buffer]) }) }) },
 };
 const service = {
  from:table => ({
   insert(row) {
    const check = { id:'controllo', ...row };
    if (table === 'gare_review_checks') checks.set(check.id, check);
    else audit.push(row);
    return { select:() => ({ single:async () => ({ data:check }) }) };
   },
   delete:() => ({ eq:async (_key, id) => checks.delete(id) }),
  }),
  async rpc(name, args) {
   assert.equal(name, 'gare_publish_review_handoff');
   assert.equal(args.p_company_id, companyId);
   assert.equal(args.p_document_id, document.id);
   if (document.revision !== args.p_expected_revision) {
    const check = checks.get('controllo');
    if (check?.created_by === args.p_actor_id && check.request_hash === args.p_request_hash) {
     return { data:{ check, report:check.report, document } };
    }
    return { error:{ code:'PT409', message:'Il documento è cambiato: ricarica i dati' }, status:409 };
   }
   if (!args.p_review) return { data:null };
   const check = { id:'controllo', created_by:args.p_actor_id, request_hash:args.p_request_hash, ...args.p_review };
   checks.set(check.id, check);
   audit.push({ entity_id:check.id, actor:args.p_actor_id });
   document = { ...document, revision:2, status:'in_verifica' };
   return lost;
  },
 };
 installGareReview({ use:(_prefix, handler) => { route = handler; } }, {
  auth:async req => ({ companyId, client, role:'editor', userId:req.actor }),
  service,
 });
 async function request(actor, note = 'Conferma sintetica') {
  const input = { document_id:document.id, expected_revision:1, preview_confirmed:true, declarations_confirmed:true, scope_ack:true, note };
  const req = { actor, method:'POST', url:'/handoff', async *[Symbol.asyncIterator]() { yield JSON.stringify(input); } };
  let result;
  const res = { statusCode:200, setHeader() {}, end(raw) { result = JSON.parse(raw); } };
  await route(req, res, () => assert.fail('Rotta di consegna non riconosciuta'));
  return { status:res.statusCode, result };
 }
 const attempt = await request('compilatore');
 assert.equal(document.status, 'in_verifica');
 assert.equal(checks.size, 1, 'Il controllo deve sopravvivere alla risposta persa');
 assert.equal(audit.length, 1);
 assert.equal(attempt.status, 200);
 assert.deepEqual(await request('compilatore'), attempt);
 assert.equal((await request('altro compilatore')).status, 409);
 assert.equal((await request('compilatore', 'Nota concorrente')).status, 409);
 assert.equal(checks.size, 1);
 assert.equal(audit.length, 1);
});
