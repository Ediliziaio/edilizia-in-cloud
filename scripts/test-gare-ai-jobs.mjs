import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const pilot = 'd2000000-0000-4000-a000-000000000002';
const otherCompany = randomUUID();
const author = randomUUID();
const outsider = randomUUID();
const colleague = randomUUID();
const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite();

async function useRole(role, subject = '') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', '{}', false)", [subject]);
  await db.exec(`set role ${role}`);
}

async function one(sql, params) {
  const { rows: [row] } = await db.query(sql, params);
  return row;
}

const call = async (name, ...args) => {
  const placeholders = args.map((_, index) => '$' + (index + 1));
  return (await one(`select public.gare_ai_job_${name}(${placeholders}) as value`, args)).value;
};
const request = (data, actor = author, company = pilot) => call('request', company, actor, data);
const status = (id, actor = author, cancel = false) => call('status', pilot, actor, id, cancel);
const claim = (id, token, actor = author) => call('claim', pilot, actor, id, token, null, null);
const write = (id, token, change, data = {}, actor = author) => call('write', pilot, actor, id, token, change, data);

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    grant usage on schema auth, storage to authenticated;
    create table auth.users (id uuid primary key);
    create function auth.jwt() returns jsonb stable language sql as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    create function auth.uid() returns uuid stable language sql as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), auth.jwt()->>'sub')::uuid
    $$;
    create function auth.role() returns text stable language sql as $$select current_user::text$$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] immutable language sql as $$select string_to_array(name, '/')$$;
    alter table storage.objects enable row level security;
    grant select, insert on storage.objects to authenticated;
    create table public.companies (id uuid primary key, name text, status text);
    create table public.profiles (
      id uuid primary key references auth.users, company_id uuid references public.companies,
      first_name text, last_name text, is_blocked boolean default false, deleted_at timestamptz
    );
    create table public.user_roles (user_id uuid references auth.users, role text);
    create table public.staff_permissions (user_id uuid references auth.users, company_id uuid, can_manage_purchasing boolean);
    insert into public.companies values ('${pilot}', 'Azienda pilota sintetica', 'active'), ('${otherCompany}', 'Altra azienda sintetica', 'active');
    insert into auth.users values ('${author}'), ('${outsider}'), ('${colleague}');
    insert into public.profiles(id, company_id) values ('${author}', '${pilot}'), ('${outsider}', '${otherCompany}'), ('${colleague}', '${pilot}');
    insert into public.user_roles values ('${author}', 'company_admin'), ('${outsider}', 'company_admin'), ('${colleague}', 'company_staff');
    insert into public.staff_permissions values ('${colleague}', '${pilot}', true);
  `);
  await db.transaction(async tx => {
    for (const migration of [
      '20290528113200_gare_pilota_bozze.sql',
      '20290609100001_gare_controlli_dgue_storici.sql',
      '20290609100004_gare_ai_job_leases.sql',
      '20290609100005_gare_preparation_lease.sql',
    ]) await tx.exec(await readFile(new URL(migration, migrationDir), 'utf8'));
  });

  await useRole('postgres');
  await db.query('update gare_private.pilot set enabled = true where company_id = $1', [pilot]);
  await useRole('authenticated', author);

  const { id: tender } = await one(
    "insert into public.gare_tenders (company_id,title,authority,territory) values ($1,'Gara sintetica','Ente di prova','Lazio') returning id", [pilot]);
  const { id: participation } = await one(
    "insert into public.gare_participations (company_id,tender_id,responsible) values ($1,$2,'Operatore sintetico') returning id", [pilot, tender]);
  const document = randomUUID();
  const name = 'AI Jobs Fixture.txt';
  const path = `${pilot}/${name}`;
  const sha256 = '1'.repeat(64);
  await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [path]);
  await db.query(`insert into public.gare_documents
    (id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category)
    values ($1,$2,$3,$4,$5,$6,$7,1,'fonte')`,
  [document, pilot, tender, participation, name, path, sha256]);

  const newRequest = (action, letter, extra = {}) => ({
    participation_id: participation,
    operation_id: randomUUID(),
    operation_key: '2'.repeat(64),
    request_hash: letter.repeat(64),
    model: 'fixture-model',
    backend: 'fixture-local',
    input: { action, force: false, participation_id: participation, category: 'tecnica' },
    source_snapshot: [{ id: document, sha256, version: 1, name }],
    ...extra,
  });

  const base = newRequest('analizza', 'a');
  await assert.rejects(request(base), { code: '42501' });
  await useRole('anon');
  await assert.rejects(claim(null, randomUUID()), { code: '42501' });
  await useRole('service_role');
  await assert.rejects(request(base, outsider), { code: 'PT403' });
  await assert.rejects(request(base, author, otherCompany), { code: 'PT403' });
  await assert.rejects(request({ ...base, preparation_id: randomUUID(), preparation_token: randomUUID() }), { code: 'PT409' });
  await assert.rejects(request({ ...base, source_snapshot: [{ ...base.source_snapshot[0], sha256: '3'.repeat(64) }] }), { code: 'PT409' });
  const job = await request(base);
  assert.equal(job.status, 'queued');
  assert.equal((await request({ ...base, operation_id: randomUUID() }, colleague)).id, job.id);
  assert.equal((await request({ ...base, input: undefined })).id, job.id, 'Replays precede input/model checks');
  await assert.rejects(request({ ...base, operation_key: '4'.repeat(64) }), { code: 'PT409' });
  assert.equal((await claim(null, randomUUID())).state, 'busy', 'Pending jobs reserve priority over filters');
  assert.equal((await claim(job.id, randomUUID(), colleague)).state, 'unavailable');
  await assert.rejects(status(job.id, colleague, true), { code: 'PT403' });

  const token = randomUUID();
  assert.equal((await claim(job.id, token)).state, 'claimed');
  assert.equal((await claim(job.id, token)).job.status, 'running', 'Lost claim ACK reuses the same fence');
  assert.equal((await status(job.id)).status, 'running', 'Another request does not reset a live lease');
  assert.equal((await claim(job.id, randomUUID())).state, 'unavailable');
  assert.equal(await write(job.id, token, 'progress', { progress: 12, message: 'Pagina 1' }), true);
  assert.equal(await write(job.id, token, 'heartbeat'), true);
  assert.equal((await status(job.id)).progress, 12, 'Heartbeat does not overwrite the latest progress');
  assert.equal(await write(job.id, token, 'reading', {
    document_id: document, sha256, pages: [{ text: 'Testo della fonte' }], warnings: [],
    coverage: { reader_revision: 2, status: 'complete', partial: false },
  }), true);
  assert.equal(await write(job.id, token, 'reading', {
    document_id: document, sha256, pages: [], warnings: [],
    coverage: { reader_revision: 2, status: 'running', partial: true },
  }), true);
  assert.equal(await write(job.id, token, 'checkpoint', { checkpoint: { completed: 1 }, usage: { input_tokens: 14 } }), true);

  await useRole('postgres');
  await db.query("update gare_private.gare_ai_job_slot set expires_at = clock_timestamp() - interval '1 second' where job_id = $1", [job.id]);
  assert.equal((await one('select coverage from public.gare_document_texts where document_id = $1', [document])).coverage.status, 'complete');
  await useRole('service_role');
  assert.equal((await status(job.id)).status, 'interrupted');
  for (const change of ['heartbeat', 'progress', 'checkpoint', 'reading', 'finish', 'stop']) {
    assert.equal(await write(job.id, token, change, { status: 'interrupted' }), false, `Expired writer attempted ${change}`);
  }
  const retryRequest = {
    ...base, retry_id: job.id, operation_id: randomUUID(),
    input: { ...base.input, force: true },
  };
  const resumed = await request(retryRequest);
  assert.notEqual(resumed.id, job.id);
  assert.deepEqual(resumed.result, { analysis_checkpoint: { completed: 1 } });
  assert.deepEqual(resumed.usage, { input_tokens: 14 });
  assert.equal((await request(retryRequest)).id, resumed.id);
  const resumedToken = randomUUID();
  assert.equal((await claim(resumed.id, resumedToken)).state, 'claimed');
  const completedResult = { summary: 'Analisi pronta', analysis_checkpoint: { completed: 12 } };
  assert.equal(await write(resumed.id, resumedToken, 'finish', {
    usage: { input_tokens: 420 }, result: completedResult,
  }), true);
  assert.equal(await write(resumed.id, resumedToken, 'stop', { status: 'error' }), false);
  assert.equal((await status(resumed.id, author, true)).status, 'done');
  assert.equal((await request(retryRequest)).id, resumed.id);

  const regenerateRequest = { ...retryRequest, retry_id: resumed.id, operation_id: randomUUID() };
  const regenerated = await request(regenerateRequest);
  assert.notEqual(regenerated.id, resumed.id);
  assert.equal(regenerated.status, 'queued');
  assert.equal(regenerated.result, null, 'Rielabora da zero anche se lo storico contiene un checkpoint');
  assert.deepEqual(regenerated.usage, {});
  assert.equal((await request(regenerateRequest)).id, regenerated.id);
  assert.deepEqual((await status(resumed.id)).result, completedResult);
  await status(regenerated.id, author, true);

  const draftJob = await request(newRequest('bozza', 'b'), colleague);
  const draftToken = randomUUID();
  assert.equal((await claim(draftJob.id, draftToken, colleague)).state, 'claimed');
  const output = {
    usage: {}, result: { summary: 'Bozza sintetica' },
    draft: { title: 'Titolo', body: 'Bozza sintetica', missing_fields: [], facts: {} },
  };
  await useRole('postgres');
  await db.exec(`alter table public.gare_ai_jobs add constraint fixture_finish_fails check
    (status <> 'done' or action <> 'bozza')`);
  await useRole('service_role');
  await assert.rejects(write(draftJob.id, draftToken, 'finish', output, colleague), { code: '23514' });
  await useRole('postgres');
  assert.equal((await one('select count(*)::int as n from public.gare_ai_drafts where job_id = $1', [draftJob.id])).n, 0);
  await db.exec('alter table public.gare_ai_jobs drop constraint fixture_finish_fails');
  await useRole('service_role');
  assert.equal(await write(draftJob.id, draftToken, 'finish', output, colleague), true);
  assert.equal(await write(draftJob.id, draftToken, 'finish', output, colleague), false);
  const finished = await status(draftJob.id);
  assert.equal(finished.status, 'done');
  assert.ok(finished.result.draft_id);
  await useRole('postgres');
  const identified = await one(`
    select d.id, v.changed_by from public.gare_ai_drafts d
    join public.gare_ai_draft_versions v on v.draft_id = d.id
    where d.job_id = $1`, [draftJob.id]);
  assert.deepEqual(identified, { id: finished.result.draft_id, changed_by: colleague });

  await useRole('service_role');
  const toCancel = await request(newRequest('bozza', 'c'), colleague);
  const cancelToken = randomUUID();
  assert.equal((await claim(toCancel.id, cancelToken, colleague)).state, 'claimed');
  assert.equal((await status(toCancel.id, author, true)).status, 'cancelled', 'Admin can cancel a remote editor job');
  assert.equal(await write(toCancel.id, cancelToken, 'finish', output, colleague), false);
  assert.equal(await write(toCancel.id, cancelToken, 'heartbeat', {}, colleague), false);
  assert.equal(await write(toCancel.id, cancelToken, 'release', {}, colleague), true);
  assert.equal((await status(toCancel.id, author, true)).status, 'cancelled');
  assert.equal((await claim(toCancel.id, randomUUID(), colleague)).state, 'unavailable');

  const filterToken = randomUUID();
  assert.equal((await claim(null, filterToken)).state, 'claimed');
  assert.equal((await claim(null, randomUUID(), colleague)).state, 'busy');
  assert.equal(await write(null, filterToken, 'release'), true);
  await assert.rejects(db.query('select * from gare_private.gare_ai_job_requests'), { code: '42501' });

  async function claimPreparation(actor, fence, resumeId = null) {
    const { value } = await one(`
      select public.gare_claim_preparation($1,$2,$3,'scope','reading','{}',false,$4,null,$5,$6,30) as value
    `, [pilot, actor, participation, resumeId, randomUUID(), fence]);
    assert.equal(value.acquired, true);
    return value.run;
  }

  const parentToken = randomUUID();
  const parent = await claimPreparation(colleague, parentToken);
  const childRequest = newRequest('bozza', 'e', { preparation_id: parent.id, preparation_token: parentToken });
  const child = await request(childRequest, colleague);
  const childToken = randomUUID();
  assert.equal((await call('claim', pilot, colleague, child.id, childToken, parent.id, parentToken)).state, 'claimed');
  assert.equal(await write(child.id, childToken, 'stop', { status: 'interrupted' }, colleague), true);

  const retryChild = {
    ...childRequest, retry_id: child.id, operation_id: randomUUID(),
    input: { ...childRequest.input, force: true },
  };
  const succeeded = await request(retryChild, colleague);
  const successorToken = randomUUID();
  assert.equal((await call('claim', pilot, colleague, succeeded.id, successorToken, parent.id, parentToken)).state, 'claimed');
  assert.equal(await write(succeeded.id, successorToken, 'finish', output, colleague), true);

  // The first worker stops before updating the parent's step with the new child ID.
  assert.equal((await one(`
    select public.gare_write_preparation($1,$2,$3,$4,30,'{"status":"interrupted"}') as value
  `, [pilot, colleague, parent.id, parentToken])).value, true);
  const takeoverToken = randomUUID();
  await claimPreparation(author, takeoverToken, parent.id);
  await assert.rejects(request({ ...retryChild, preparation_token: takeoverToken }, colleague), { code: 'PT409' });
  const retriedByAdmin = await request({ ...retryChild, preparation_token: takeoverToken }, author);
  assert.equal(retriedByAdmin.id, succeeded.id);
  assert.equal(retriedByAdmin.created_by, colleague);
  assert.equal(retriedByAdmin.status, 'done');
  assert.ok(retriedByAdmin.result.draft_id);

  const standalone = await request(newRequest('bozza', 'f', { operation_id: retryChild.operation_id }), colleague);
  assert.notEqual(standalone.id, succeeded.id, 'Standalone receipts cannot collide with preparation receipts');
  await useRole('postgres');
  const { jobs, drafts } = await one(`
    select count(*)::int as jobs, count(d.id)::int as drafts
    from public.gare_ai_jobs j left join public.gare_ai_drafts d on d.job_id = j.id
    where j.preparation_run_id = $1
  `, [parent.id]);
  assert.deepEqual({ jobs, drafts }, { jobs: 2, drafts: 1 });

  console.log('Gare AI SQL: replay, proprietario, lease, lettura, checkpoint, bozza atomica, annullamento, filtri e ripresa amministratore verificati');
} finally {
  await db.close();
}
