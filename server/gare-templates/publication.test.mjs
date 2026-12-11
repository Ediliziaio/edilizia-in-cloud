import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { draftFile } from '../gare-ai/documents.mjs';
import { installGareTemplates } from './service.mjs';

const id = number => `c0000000-0000-4000-a000-${String(number).padStart(12, '0')}`;
const fixture = await draftFile({title:'Modulo QA', revision:1, body:'Ragione sociale: {{ragione_sociale}}'},'docx');
const source = {
  id:id(1), tender_id:id(2), name:'modulo.docx', storage_path:'fixture.docx', category:'fonte',
  sha256:createHash('sha256').update(fixture.buffer).digest('hex'),
};
const companyId = id(3);
const input = {
  contract_id:id(4), category:'amministrativa', confirmed:true, signature_required:false,
  required_fields:['ragione_sociale'], values:{ragione_sociale:'Impresa QA A'},
};
const success = data => ({data});
const failure = (code, message) => ({data:null, error:{code,message}});

function setup() {
  let contract = {
    id:input.contract_id, company_id:companyId, participation_id:id(5), source_document_id:source.id,
    source_sha256:source.sha256, revision:1, format:'docx_tokens', constraints:{}, mapping:{},
    fields:[{key:'ragione_sociale', supported:true, required:true}],
  };
  const state = {drafts:[], blobs:new Map(), attempts:new Map(), fault:null};
  const bucket = {
    download: async key => success(new Blob([key === source.storage_path ? fixture.buffer : state.blobs.get(key)])),
    async upload(key, contents) {
      if (state.fault === 'preview' && key.endsWith('/anteprima.pdf')) {
        state.fault = null;
        return failure('', 'Upload anteprima interrotto');
      }
      state.blobs.set(key, contents);
      if (state.fault === 'upload-response') {
        state.fault = null;
        return failure('', 'Risposta upload persa');
      }
      if (state.uploadBarrier && key.endsWith('.docx')) await state.uploadBarrier();
      return success({});
    },
    async remove(keys) {
      for (const key of keys) state.blobs.delete(key);
      return success({});
    },
  };
  const client = {
    rpc: async () => success(true),
    storage:{from: () => ({...bucket, remove:async () => failure('42501', 'Accesso negato')})},
    from(table) {
      const filters = {};
      const query = {
        select:() => query, lte:() => query, limit:() => query, order:() => query,
        range:() => query, not:() => query,
        eq:(key,value) => { filters[key] = value; return query; },
        single:async () => success(table === 'gare_document_contracts' ? structuredClone(contract) : source),
        maybeSingle:async () => success(state.drafts.find(row =>
          Object.entries(filters).every(([key,value]) => row[key] === value)) || null),
        then:resolve => resolve(success([])),
      };
      return query;
    },
  };
  const service = {
    storage:{from:() => bucket},
    async rpc(name, args) {
      const candidate = args.p_document;
      if (name === 'gare_stage_template_draft') {
        state.attempts.set(candidate.id, {candidate, revision:args.p_expected_revision, hash:args.p_intention_hash});
        return success(null);
      }
      assert.equal(name, 'gare_publish_template_draft');
      const attempt = state.attempts.get(candidate.id);
      const existing = state.drafts.at(-1);
      if (state.fault === 'publish-uncertain') return failure('', 'Esito sconosciuto');
      if (state.fault === 'publish-interrupted') {
        state.fault = null;
        return failure('', 'Salvataggio interrotto prima della richiesta');
      }
      if (state.fault === 'insert') {
        state.fault = null;
        return failure('23514', 'Salvataggio interrotto');
      }
      if (!attempt.result) {
        const sameMapping = existing && JSON.stringify(existing.generation_snapshot.mapping) === JSON.stringify(candidate.generation_snapshot.mapping);
        const sameRevision = contract.revision === args.p_expected_revision;
        const sameImmediateReplay = contract.revision === args.p_expected_revision+1 &&
          existing?.generation_snapshot.contract_revision === args.p_expected_revision;
        let document;
        if (sameMapping && (sameRevision || sameImmediateReplay)) {
          document = existing;
        } else {
          if (!sameRevision) return failure('PT409', 'Modulo aggiornato');
          const {generation_snapshot: snapshot} = candidate;
          document = {
            ...candidate, company_id:args.p_cid, template_contract_id:args.p_contract_id,
            previous_id:existing?.id || null, version:(existing?.version || 0) + 1,
            generation_snapshot:{...snapshot, confirmed_by:args.p_actor_id, contract_revision:args.p_expected_revision},
          };
          state.drafts.push(document);
          contract = {...contract, revision:contract.revision+1, mapping:snapshot.mapping};
        }
        for (const other of state.attempts.values()) {
          if (other.revision===attempt.revision && other.hash===attempt.hash && !other.result) {
            other.result = {document, reused:other.candidate.id!==document.id, contract_revision:contract.revision};
          }
        }
      }
      if (state.fault === 'publish-response' ||
          state.fault === 'reused-response' && attempt.result.reused) {
        state.fault = null;
        return failure('', 'Risposta salvataggio persa');
      }
      const discard_paths = [...state.attempts.values()]
        .filter(other => other.hash===attempt.hash && other.result?.reused)
        .flatMap(other => [other.candidate.storage_path,other.candidate.preview_path].filter(Boolean));
      return success({...attempt.result,discard_paths});
    },
  };
  function session(userId) {
    let fill;
    installGareTemplates({use:(_path, handler) => { fill = handler; }}, {
      auth:async () => ({client, userId, companyId, role:'editor', company:{profile:{}}}), service,
    });
    return async (values = input.values, expectedRevision = contract.revision) => {
      const req = {method:'POST', url:'/fill', async *[Symbol.asyncIterator]() { yield JSON.stringify({...input, values, expected_revision:expectedRevision === null ? undefined : expectedRevision}); }};
      const res = {setHeader() {}, end:body => { res.body = JSON.parse(body); }};
      await fill(req, res, () => assert.fail('Percorso /fill non disponibile'));
      return res;
    };
  }
  return {state, alice:session(id(20)), bruno:session(id(21)), contract:() => contract};
}

function synchronizeUploads(state) {
  let count = 0;
  let release;
  const together = new Promise(resolve => { release = resolve; });
  state.uploadBarrier = () => {
    count += 1;
    if (count === 2) {
      state.uploadBarrier = null;
      release();
    }
    return together;
  };
}

function different(value) {
  return {ragione_sociale:`Impresa QA ${value}`};
}

function checkBlobs(state) {
  const published = new Set(state.drafts.flatMap(doc => [doc.storage_path, doc.preview_path].filter(Boolean)));
  assert.deepEqual(new Set(state.blobs.keys()), published);
}

test('Due operatori con la stessa prima compilazione ottengono una sola versione', async () => {
  const {state, alice, bruno, contract} = setup();
  synchronizeUploads(state);
  const [a,b] = await Promise.all([alice(), bruno()]);
  assert.deepEqual([a.statusCode,b.statusCode], [200,200]);
  assert.equal(state.drafts.length, 1);
  assert.equal(a.body.document.id, b.body.document.id);
  assert.equal(state.drafts[0].version, 1);
  assert.equal(contract().revision, 2);
  checkBlobs(state);
});

test('Due operatori con valori diversi non pubblicano due prime versioni', async () => {
  const {state, alice, bruno, contract} = setup();
  synchronizeUploads(state);
  const responses = await Promise.all([alice(), bruno(different('B'))]);
  assert.deepEqual(responses.map(r => r.statusCode).sort(), [200,409]);
  assert.equal(state.drafts.length, 1);
  assert.deepEqual(contract().mapping, state.drafts[0].generation_snapshot.mapping);
  assert.equal(contract().revision, 2);
  checkBlobs(state);
});

test('Due nuove compilazioni della stessa bozza producono un solo figlio e consentono il retry', async () => {
  const {state, alice, bruno, contract} = setup();
  const initial = await alice();
  assert.equal(initial.statusCode, 200);
  synchronizeUploads(state);
  const responses = await Promise.all([alice(different('B')), bruno(different('C'))]);
  assert.deepEqual(responses.map(r => r.statusCode).sort(), [200,409]);
  assert.equal(state.drafts.length, 2);
  assert.equal(state.drafts[1].previous_id, initial.body.document.id);
  assert.deepEqual(contract().mapping, state.drafts[1].generation_snapshot.mapping);
  const loser = responses[0].statusCode === 409 ? await alice(different('B')) : await bruno(different('C'));
  assert.equal(loser.statusCode, 200);
  assert.equal(loser.body.document.previous_id, state.drafts[1].id);
  assert.equal(loser.body.document.version, 3);
  checkBlobs(state);
});

for (const [fault, label] of [
  ['upload-response', 'La risposta di upload persa'],
  ['preview', 'L’interruzione del caricamento anteprima'],
  ['insert', 'Il salvataggio rifiutato'],
]) {
  test(`${label} lascia invariati mapping e documenti`, async () => {
    const {state, alice, contract} = setup();
    state.fault = fault;
    const result = await alice();
    assert.equal(result.statusCode, 400);
    assert.equal(state.drafts.length, 0);
    assert.equal(contract().revision, 1);
    assert.deepEqual(contract().mapping, {});
    checkBlobs(state);
    assert.equal((await alice()).statusCode, 200);
    assert.equal(state.drafts.length, 1);
    checkBlobs(state);
  });
}

test('La risposta di pubblicazione persa conserva il file e riusa la versione', async () => {
  const {state, alice, contract} = setup();
  state.fault = 'publish-response';
  const first = await alice();
  assert.equal(first.statusCode, 200);
  const retry = await alice();
  assert.equal(retry.statusCode, 200);
  assert.equal(first.body.document.id, retry.body.document.id);
  assert.equal(state.drafts.length, 1);
  assert.equal(contract().revision, 2);
  checkBlobs(state);
});

test('L’esito della pubblicazione incerto conserva i file per la riconciliazione', async () => {
  const {state, alice, contract} = setup();
  state.fault = 'publish-uncertain';
  const result = await alice();
  assert.equal(result.statusCode, 503);
  assert.equal(state.drafts.length, 0);
  assert.equal(contract().revision, 1);
  assert.ok(state.blobs.size > 0);
});

test('Due viste aperte sulla stessa revisione non possono sovrascriversi in sequenza', async () => {
  const {state, alice, bruno, contract} = setup();
  const first = await alice(input.values, 1);
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.contract_revision, 2);
  const unchanged = await bruno(input.values, 1);
  assert.equal(unchanged.body.document.id, first.body.document.id);
  const stale = await bruno(different('B'), 1);
  assert.equal(stale.statusCode, 409);
  assert.equal(state.drafts.length, 1);
  const refreshed = await bruno(different('B'), 2);
  assert.equal(refreshed.statusCode, 200);
  assert.equal(refreshed.body.contract_revision, 3);
  assert.equal(refreshed.body.document.previous_id, first.body.document.id);
  assert.equal((await alice(input.values, 1)).statusCode, 409);
  assert.equal((await bruno(different('B'), 1)).statusCode, 409);
  assert.equal(contract().revision, 3);
  checkBlobs(state);
});

test('Una compilazione senza la revisione mostrata chiede di ricaricare il modello', async () => {
  const {state, alice, contract} = setup();
  assert.equal((await alice(input.values, null)).statusCode, 409);
  assert.equal(contract().revision, 1);
  assert.equal(state.drafts.length, 0);
  checkBlobs(state);
});

test('Un’interruzione prima della pubblicazione consente la ripetizione dello stesso tentativo', async () => {
  const {state, alice} = setup();
  state.fault = 'publish-interrupted';
  const result = await alice();
  assert.equal(result.statusCode, 200);
  assert.equal(state.attempts.size, 1);
  assert.equal(state.drafts.length, 1);
  checkBlobs(state);
});

test('Una risposta persa dopo il riuso non lascia i file della seconda generazione', async () => {
  const {state, alice, bruno} = setup();
  const first = await alice(input.values, 1);
  state.fault = 'reused-response';
  const replay = await bruno(input.values, 1);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body.reused, true);
  assert.equal(replay.body.contract_revision, 2);
  assert.equal(replay.body.document.id, first.body.document.id);
  checkBlobs(state);
});

test('Ripresa dopo arresto o risposta incerta riconcilia i percorsi rimasti in staging', async () => {
  const {state, alice, bruno} = setup();
  state.fault = 'publish-uncertain';
  assert.equal((await alice(input.values, 1)).statusCode, 503);
  assert.ok(state.blobs.size > 0);
  state.fault = null;
  const resumed = await bruno(input.values, 1);
  assert.equal(resumed.statusCode, 200);
  assert.equal(state.drafts.length, 1);
  checkBlobs(state);
});
