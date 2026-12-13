import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createJobQueue } from './job-queue.mjs';

const actor = 'editor';
const backend = 'local';
const model = 'fixture';
const job = { id: 'job', created_by: actor, status: 'queued', execution_backend: backend, model };
const session = (userId = actor) => ({
  companyId: 'company',
  userId,
  token: `token.${Buffer.from(JSON.stringify({ exp: 4_102_444_800 })).toString('base64url')}.signature`,
});
const client = callback => ({
  rpc(name, params) {
    assert.equal(params.p_company_id, 'company');
    return { async abortSignal(signal) {
      assert.equal(signal.aborted, false);
      return { error: null, status: 200, ...await callback(name, params) };
    } };
  },
});

async function eventually(check) {
  const start = Date.now();
  while (!check()) {
    assert.ok(Date.now() - start < 1500, 'Il callback del worker non è arrivato');
    await wait(5);
  }
}

test('Un ACK di claim perso riusa lo stesso token e avvia una sola esecuzione', async t => {
  const claims = [];
  const changes = [];
  const service = client((name, params) => {
    if (name.endsWith('_request')) {
      assert.equal(params.p_request.operation_id, 'request');
      assert.equal(JSON.stringify(params).includes('signature'), false);
      return { data: job };
    }
    if (name.endsWith('_claim')) {
      claims.push(params.p_token);
      if (claims.length === 1) return { error: { message: 'Socket chiuso' }, status: 0 };
      return { data: { state: 'claimed', job: { ...job, status: 'running' } } };
    }
    changes.push(params.p_change);
    return { data: true };
  });
  let runs = 0;
  const queue = createJobQueue(service, {
    backend, model, pollMs: 5,
    async run(ctx, claimed, lease) {
      runs++;
      assert.equal(ctx.userId, actor);
      assert.equal(claimed.status, 'running');
      await lease.write('finish', { result: {} });
    },
  });
  t.after(() => queue.stop());
  await queue.request(session(), { operation_id: 'request', input: {} });
  await eventually(() => changes.includes('release'));
  assert.equal(runs, 1);
  assert.equal(claims.length, 2);
  assert.equal(claims[0], claims[1]);
  assert.deepEqual(changes, ['finish', 'release']);
});

test('Il worker che perde la lease interrompe il calcolo e non tenta di pubblicare', async t => {
  const changes = [];
  let happened;
  const service = client((name, params) => {
    if (name.endsWith('_request')) return { data: job };
    if (name.endsWith('_claim')) return { data: { state: 'claimed', job: { ...job, status: 'running' } } };
    changes.push(params.p_change);
    return { data: params.p_change !== 'heartbeat' };
  });
  const queue = createJobQueue(service, {
    backend, model, heartbeatMs: 5,
    async run(_ctx, _job, lease) {
      try {
        await wait(1000, null, { signal: lease.signal });
        await lease.write('finish', { result: {} });
      } catch (error) {
        happened = error.name;
      }
    },
  });
  t.after(() => queue.stop());
  await queue.request(session(), { input: {} });
  await eventually(() => changes.includes('release'));
  assert.equal(happened, 'AbortError');
  assert.deepEqual(changes, ['heartbeat', 'release']);
});

test('Una sessione di un altro utente può rileggere il job deduplicato senza agganciarlo', async t => {
  const service = client(name => {
    assert.match(name, /_request$/);
    return { data: job };
  });
  const queue = createJobQueue(service, {
    backend, model,
    async run() { assert.fail('Contesto di un altro autore'); },
  });
  t.after(() => queue.stop());
  const result = await queue.request(session('editor-2'), { input: {} });
  assert.equal(result.id, job.id);
});
