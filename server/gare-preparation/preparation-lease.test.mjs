import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = '../../supabase/migrations/20290609100005_gare_preparation_lease.sql';
const company = 'd2000000-0000-4000-a000-000000000002';
const creator = randomUUID(), editor = randomUUID(), participation = randomUUID(), file = randomUUID();

test('la migrazione protegge lease, checkpoint, replay ed estrazioni del singolo originale', async () => {
 const sql = await PGlite.create();
 try {
  await sql.exec(`
   create role anon;
   create role authenticated;
   create role service_role;
   create schema auth;
   create schema gare_private;
   create table auth.users(id uuid primary key);
   create table public.gare_participations(id uuid primary key, company_id uuid not null);
   create table public.gare_preparation_runs (
    id uuid primary key default gen_random_uuid(), company_id uuid not null, participation_id uuid not null,
    created_by uuid not null references auth.users(id), request_hash text not null, snapshot jsonb not null,
    status text not null default 'queued', progress int not null default 0, message text not null,
    steps jsonb not null default '{}', result jsonb not null default '{}', error text,
    revision int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    unique (company_id,id)
   );
   create unique index gare_preparation_active on public.gare_preparation_runs(company_id,request_hash) where status in ('queued','running');
   create table public.gare_asset_extractions (
    id uuid primary key default gen_random_uuid(), company_id uuid not null, source_file_id uuid not null,
    source_sha256 text not null, created_by uuid not null references auth.users(id), request_hash text not null,
    status text not null, result jsonb not null default '{}', error text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
   );
   create table public.gare_company_document_texts (
    document_id uuid primary key, company_id uuid not null, sha256 text not null,
    pages jsonb not null, warnings jsonb not null, coverage jsonb not null
   );
   create table gare_private.actors(id uuid primary key, role text not null);
   create table gare_private.cancelled_children(company_id uuid, run_id uuid);
   create function gare_private.gare_ai_actor(p_company_id uuid, p_actor_id uuid) returns text language plpgsql as $$
   declare member_role text;
   begin
    select role into member_role from gare_private.actors where id = p_actor_id;
    if member_role is null then raise exception 'Accesso AI Gare non abilitato' using errcode = 'PT403'; end if;
    return member_role;
   end;
   $$;
   create function gare_private.gare_ai_cancel_preparation(p_company_id uuid, p_run_id uuid) returns void language sql as $$
    insert into gare_private.cancelled_children values (p_company_id, p_run_id);
   $$;
  `);
  await sql.query('insert into auth.users values ($1),($2)', [creator, editor]);
  await sql.query("insert into gare_private.actors values ($1,'editor'),($2,'editor')", [creator, editor]);
  await sql.query('insert into public.gare_participations values ($1,$2)', [participation, company]);
  await sql.exec(await readFile(new URL(migration, import.meta.url), 'utf8'));

  async function query(statement, params) {
   return (await sql.query(statement, params)).rows[0].value;
  }
  const operation = randomUUID(), firstToken = randomUUID();
  const claim = ({ actor = creator, op = randomUUID(), token = randomUUID(), resume = null, force = false, base = null, hash = 'request' } = {}) =>
   query("select public.gare_claim_preparation($1,$2,$3,$4,'reading','{}',$5,$6,$7,$8,$9,30) as value",
    [company, actor, participation, hash, force, resume, base, op, token]);
  const write = (id, token, patch, actor = creator) =>
   query('select public.gare_write_preparation($1,$2,$3,$4,30,$5) as value', [company, actor, id, token, patch]);
  const cancel = (id, actor = creator) => query('select public.gare_cancel_preparation($1,$2,$3) as value', [company, actor, id]);
  const assertGuard = (id, token) => query('select gare_private.gare_ai_preparation_guard($1,$2,$3,$4,$5) as value', [company, creator, participation, id, token]);
  const expire = id => sql.query("update public.gare_preparation_runs set lease_expires_at = clock_timestamp()-interval '1 second' where id = $1", [id]);
  const first = await claim({ op: operation, token: firstToken });
  const id = first.run.id;
  assert.equal(first.acquired, true);
  assert.equal((await claim()).run.id, id);
  assert.equal((await claim({ op: operation, token: firstToken })).acquired, true);
  assert.equal((await claim({ op: operation })).acquired, false);
  await assertGuard(id, firstToken);
  await assert.rejects(assertGuard(id, randomUUID()), { code: 'PT409' });
  await assert.rejects(claim({ actor: editor, resume: id }), { code: 'PT403' });
  await assert.rejects(cancel(id, editor), { code: 'PT403' });
  assert.equal(await write(id, firstToken, { status: 'running', progress: 47, steps: { analysis: { status: 'done' } }, result: { analysis_ids: ['saved-job'] } }), true);
  assert.equal((await claim({ resume: id })).acquired, false);

  await expire(id);
  assert.equal(await write(id, firstToken, null), false);
  const resumeToken = randomUUID();
  const resumed = await claim({ resume: id, token: resumeToken });
  assert.equal(resumed.acquired, true);
  assert.equal(resumed.run.progress, 47);
  assert.deepEqual(resumed.run.result, { analysis_ids: ['saved-job'] });
  assert.equal(await write(id, firstToken, { status: 'waiting_review', progress: 100 }), false);
  assert.equal(await write(id, resumeToken, { status: 'running', progress: 15 }), true);
  assert.deepEqual(await cancel(id), { cancelled: true, status: 'cancelled' });
  assert.deepEqual(await cancel(id), { cancelled: true, status: 'cancelled' });
  assert.equal(await query('select count(*)::int as value from gare_private.cancelled_children where run_id = $1', [id]), 1);
  assert.equal(await write(id, resumeToken, { status: 'waiting_review' }), false);
  await assert.rejects(assertGuard(id, resumeToken), { code: 'PT409' });

  const completeToken = randomUUID();
  const complete = await claim({ token: completeToken });
  assert.equal(await write(complete.run.id, completeToken, { status: 'waiting_review', progress: 100 }), true);
  assert.deepEqual(await cancel(complete.run.id), { cancelled: false, status: 'waiting_review' });
  const forceOp = randomUUID(), forceToken = randomUUID();
  const forced = await claim({ force: true, base: complete.run.id, op: forceOp, token: forceToken });
  assert.notEqual(forced.run.id, complete.run.id);
  assert.equal(await write(forced.run.id, forceToken, { status: 'waiting_review', progress: 100 }), true);
  assert.equal((await claim({ force: true, base: complete.run.id, op: forceOp })).run.id, forced.run.id);
  assert.equal((await claim({ force: true, base: complete.run.id })).run.id, forced.run.id);
  const expired = await claim({ force: true, base: forced.run.id });
  await expire(expired.run.id);
  await assert.rejects(claim({ actor: editor, force: true }), { code: 'PT403' });
  const replacement = await claim({ force: true });
  assert.equal(replacement.acquired, true);
  assert.notEqual(replacement.run.id, expired.run.id);
  assert.notEqual(replacement.run.id, forced.run.id);
  assert.notEqual(replacement.run.id, complete.run.id);
  assert.equal(await query('select status as value from public.gare_preparation_runs where id=$1', [expired.run.id]), 'interrupted');
  assert.equal(await query('select count(*)::int as value from gare_private.cancelled_children where run_id=$1', [expired.run.id]), 1);

  const extraction = (source = file, force = false) => query(
   "select public.gare_claim_asset_extraction($1,$2,$3,'sha','hash',$4,30) as value", [company, creator, source, force]);
  const writeExtraction = (id, patch) => query(
   'select public.gare_write_asset_extraction($1,$2,$3,30,$4) as value', [company, creator, id, patch]);
  const unrelated = await extraction(randomUUID());
  const attempt = await extraction();
  await assert.rejects(extraction(), { code: 'PT409' });
  await sql.query("update public.gare_asset_extractions set lease_expires_at=clock_timestamp()-interval '1 second' where id=$1", [attempt.row.id]);
  const recovered = await extraction();
  assert.notEqual(recovered.row.id, attempt.row.id);
  const reading = (status, words) => ({
   reading: { company_id: company, document_id: file, sha256: 'sha', pages: [{ text: words }], warnings: [],
    coverage: { status, partial: status !== 'complete', reader_revision: 1 } },
  });
  await assert.rejects(writeExtraction(recovered.row.id, { reading: { ...reading('complete','wrong').reading, sha256: 'wrong' } }), { code: 'PT409' });
  assert.equal(await writeExtraction(recovered.row.id, reading('complete', 'testo leggibile')), true);
  assert.equal(await writeExtraction(recovered.row.id, reading('partial', 'incompleta')), true);
  assert.equal(await writeExtraction(attempt.row.id, reading('interrupted', 'obsoleta')), false);
  assert.deepEqual(await query('select pages as value from public.gare_company_document_texts where document_id=$1', [file]), [{ text: 'testo leggibile' }]);
  assert.equal(await writeExtraction(attempt.row.id, { status: 'done' }), false);
  assert.equal(await writeExtraction(recovered.row.id, { status: 'done', result: { proposals: [] } }), true);
  assert.equal((await extraction()).row.id, recovered.row.id);
  assert.equal(await query('select status as value from public.gare_asset_extractions where id=$1', [unrelated.row.id]), 'running');

  const actorToken = randomUUID();
  const revocable = await claim({ token: actorToken, hash: 'another' });
  await sql.query('delete from gare_private.actors where id = $1', [creator]);
  await assert.rejects(write(revocable.run.id, actorToken, null), { code: 'PT403' });
  assert.equal(await query("select has_function_privilege('authenticated', 'public.gare_cancel_preparation(uuid,uuid,uuid)', 'execute') as value"), false);
  assert.equal(await query("select has_table_privilege('authenticated', 'gare_private.preparation_leases', 'select') as value"), false);
 } finally {
  await sql.close();
 }
});
