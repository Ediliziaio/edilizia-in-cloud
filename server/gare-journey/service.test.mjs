import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dgue, installGareJourney } from './service.mjs';
import { fixture } from './fixtures.mjs';

const id = number => `b0000000-0000-4000-a000-${String(number).padStart(12, '0')}`;
const identity = { name: 'Impresa test', tax_id: 'IT-QA', signer: 'Firmatario QA', country: 'IT' };
const payload = {
  participation_id: id(1), document_id: id(2), identity,
  answers: { Q1: 'false' }, lots: ['LOT-1'], confirmed: true, working_only: false,
};

const newStore = () => ({ drafts: [], blobs: new Map() });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function request(route, body, { xml = fixture(), caseRecord, store = newStore() } = {}) {
  let handler;
  let document;
  const bytes = Buffer.from(xml);
  const companyId = id(3);
  const subject = { id: body.subject_id || id(4), kind: 'impresa', ...identity, profile: {}, revision: 2, status: 'confermato', reviewed_by: id(5), verified_on: '2026-01-01' };
  const tables = {
    gare_participations: { id: id(1), tender_id: id(6) },
    gare_documents: { id: id(2), tender_id: id(6), name: 'request.xml', storage_path: 'fixture.xml', category: 'fonte', sha256: sha256(bytes), size_bytes: bytes.length },
    gare_company_subjects: subject,
    gare_dgue_cases: caseRecord ? { ...caseRecord, source_sha256: sha256(bytes) } : undefined,
    gare_company_facts: [],
  };
  const client = {
    rpc: async () => ({ data: true }),
    storage: { from: () => ({
      download: async key => ({ data: new Blob([key === 'fixture.xml' ? bytes : store.blobs.get(key)]) }),
      upload: async (key, buffer) => { store.blobs.set(key, buffer); return { data: {} }; },
      remove: async keys => { for (const key of keys) store.blobs.delete(key); return { data: {} }; },
    }) },
    from(table) {
      const filters = new Map();
      let proposed;
      const query = {
        select: () => query, lte: () => query, order: () => query, limit: () => query,
        eq: (column, value) => { filters.set(column, value); return query; },
        single: async () => {
          if (!proposed) return { data: tables[table] };
          const duplicate = store.drafts.some(row => ['company_id','tender_id','sha256','category','version','lot_id'].every(key => row[key] === proposed[key]));
          if (duplicate) return { error: { code: '23505', message: 'duplicate key value violates unique constraint gare_same_file_once' } };
          store.drafts.push(proposed);
          document = proposed;
          return { data: document };
        },
        insert: data => { proposed = data; return query; },
        then: resolve => resolve({ data: table === 'gare_documents' ? store.drafts.filter(row => Array.from(filters).every(([column, value]) =>
          (column === 'generation_snapshot->>request_hash' ? row.generation_snapshot.request_hash : row[column]) === value)) : tables[table] }),
      };
      return query;
    },
  };
  installGareJourney({ use: (_, fn) => { handler = fn; } }, { auth: async () => ({ client, companyId, userId: id(5), role: 'editor' }) });
  const req = { method: 'POST', url: route, async *[Symbol.asyncIterator]() { yield JSON.stringify(body); } };
  const res = { statusCode: 200, setHeader() {}, end: data => { res.body = JSON.parse(data); } };
  await handler(req, res, () => assert.fail('Unmatched route'));
  return { ...res, document };
}

test('DGUE endpoint: una compilazione con il riferimento al fascicolo usa solo risposte già salvate', async () => {
  const record = { revision: 3, subject_revision: 2, role: 'SC', group_name: '', identity, answers: { Q1: 'true', Q2: 'Dichiarazione salvata' }, repetitions: {}, lot_ids: ['LOT-1'] };
  const input = { ...payload, subject_id: id(4), dgue_case_id: id(7), case_revision: 3, operator_role_code: 'SC' };
  const result = await request('/dgue-check', input, { caseRecord: record });
  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /salva le risposte/i);
  assert.equal(result.document, undefined);
  const saved = await request('/dgue-check', { ...input, answers: record.answers }, { caseRecord: record });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.can_compile, true);
});

test('DGUE endpoint: il questionario di ripiego rimane fuori dai documenti di offerta', async () => {
  const result = await request('/dgue-export', payload, { xml: fixture('2.2', 'PERIOD') });
  assert.equal(result.statusCode, 200);
  assert.match(result.body.name, /QUESTIONARIO/);
  assert.equal(result.document.archived, true);
  assert.equal(result.document.mandatory, false);
  assert.equal(result.document.generation_snapshot.working_only, true);
});

test('DGUE endpoint: un questionario storico non impedisce il nuovo salvataggio e il retry riusa il risultato', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'gare-dgue-legacy-'));
  const source = path.join(folder, 'request.xml');
  const input = { ...payload, working_only: true };
  try {
    await writeFile(source, fixture());
    const legacy = await dgue({ operation: 'export', source, ...input });
    const legacyBytes = Buffer.from(legacy.content_base64, 'base64');
    for (const archived of [true, false]) {
      const store = newStore();
      const original = {
        id: id(8), company_id: id(3), participation_id: id(1), tender_id: id(6), version: 1,
        category: 'amministrativa', document_kind: 'modello_compilato', storage_path: 'legacy.json',
        name: legacy.name, sha256: sha256(legacyBytes), archived, mandatory: !archived,
        generation_snapshot: { compiler_revision: 7, request_hash: 'old-request', working_only: archived },
      };
      store.drafts.push(original);
      store.blobs.set(original.storage_path, legacyBytes);
      const saved = await request('/dgue-export', input, { store });
      assert.equal(saved.statusCode, 200, saved.body.error);
      assert.equal(saved.document.archived, true);
      assert.equal(saved.document.mandatory, false);
      assert.notEqual(saved.document.id, original.id);
      assert.notEqual(saved.document.sha256, original.sha256);
      const retry = await request('/dgue-export', input, { store });
      assert.equal(retry.statusCode, 200);
      assert.equal(retry.body.reused, true);
      assert.equal(retry.body.document.id, saved.document.id);
      assert.equal(retry.body.content_base64, saved.body.content_base64);
      assert.equal(store.drafts.length, 2);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('DGUE endpoint: soggetti diversi con le stesse risposte hanno questionari distinti', async () => {
  const store = newStore();
  const input = { ...payload, working_only: true };
  const first = await request('/dgue-export', { ...input, subject_id: id(4) }, { store });
  const second = await request('/dgue-export', { ...input, subject_id: id(9) }, { store });
  assert.equal(first.statusCode, 200, first.body.error);
  assert.equal(second.statusCode, 200, second.body.error);
  assert.notEqual(first.document.sha256, second.document.sha256);
  assert.equal(first.document.generation_snapshot.subject_snapshot.id, id(4));
  assert.equal(second.document.generation_snapshot.subject_snapshot.id, id(9));
  assert.equal(store.drafts.length, 2);
});
