import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';

const pilot = 'd2000000-0000-4000-a000-000000000002';
const otherCompany = '50000000-0000-4000-a000-000000000001';
const member = '50000000-0000-4000-a000-000000000002';
const outsider = '50000000-0000-4000-a000-000000000003';
const staff = '50000000-0000-4000-a000-000000000004';
const db = new PGlite();

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    grant usage on schema auth, storage to anon, authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid stable language sql
      as $$select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid$$;
    create function auth.role() returns text stable language sql
      as $$select current_user::text$$;
    create function auth.jwt() returns jsonb stable language sql
      as $$select coalesce(nullif(current_setting('request.jwt.claims', true),''), '{}')::jsonb$$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] immutable language sql
      as $$select string_to_array(name, '/')$$;
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    create policy existing_storage_policy on storage.objects for all to public using (true) with check (true);
    create table public.companies (id uuid primary key, name text, status text);
    create table public.profiles (
      id uuid primary key references auth.users, company_id uuid references public.companies,
      first_name text, last_name text, is_blocked boolean default false, deleted_at timestamptz
    );
    create table public.user_roles (user_id uuid references auth.users, role text);
    create table public.staff_permissions (user_id uuid references auth.users, company_id uuid, can_manage_purchasing boolean);
    insert into public.companies values ('${pilot}', 'Demo Azienda 2 S.r.l.', 'active'), ('${otherCompany}', 'Altra azienda', 'active');
    insert into auth.users values ('${member}'), ('${outsider}'), ('${staff}');
    insert into public.profiles(id, company_id) values ('${member}', '${pilot}'), ('${outsider}', '${otherCompany}'), ('${staff}', '${pilot}');
    insert into public.user_roles values ('${member}','company_admin'), ('${outsider}','company_admin'), ('${staff}','company_staff');
    insert into storage.objects (bucket_id, name) values ('other-bucket','unchanged.txt');
    begin;
  `);
  const migration = await readFile(new URL('../supabase/migrations/20290528113200_gare_pilota_bozze.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec('commit');

  async function use(role, id = '', claims = '{}') {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [id, claims]);
    await db.exec(`set role ${role}`);
  }
  async function roleFor() {
    return (await db.query('select public.gare_pilot_role($1) as role', [pilot])).rows[0].role;
  }

  await use('authenticated', member);
  assert.equal(await roleFor(), null, 'the pilot is off by default');
  await use('postgres');
  await db.exec('update gare_private.pilot set enabled = true');
  await use('authenticated', member);
  assert.equal(await roleFor(), 'admin');

  const { rows: [{ id }] } = await db.query(
    "insert into public.gare_tenders (company_id, title, authority, territory) values ($1,'Gara sintetica','Ente','Lazio') returning id",
    [pilot],
  );
  const { rows: [{ id: participationId }] } = await db.query(
    "insert into public.gare_participations(company_id,tender_id,responsible) values ($1,$2,'Prova') returning id",
    [pilot, id],
  );
  const scenario = await db.query(
    "insert into public.gare_economic_scenarios(company_id,participation_id,title,input) values ($1,$2,'Costi interni',$3) returning id",
    [pilot, participationId, JSON.stringify({rule_source:'Prova locale',items:[{label:'Opere',amount:'1200',industrial_cost:'700',discountable:true}]})],
  );
  const economicId = scenario.rows[0].id;
  assert.equal((await db.query('select input from public.gare_economic_scenarios where id=$1', [economicId])).rows.length, 1);
  await db.query("update public.gare_participations set stage = 'in_revisione' where id = $1", [participationId]);
  await assert.rejects(db.query("update public.gare_participations set stage = 'presentata' where id = $1", [participationId]));
  await assert.rejects(db.query("update public.gare_participations set stage = 'pronta' where id = $1", [participationId]));
  await assert.rejects(db.query("update public.gare_participations set outcome = 'Aggiudicata' where id = $1", [participationId]));
  await assert.rejects(db.query('select public.gare_record_submission($1,null,null,now(),null,1)', [participationId]), /permission denied/);
  await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [`${pilot}/bozza.pdf`]);
  await assert.rejects(db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [`${otherCompany}/bozza.pdf`]));


  const historicalRequest = '60000000-0000-4000-a000-000000000001';
  const sourceRequest = '60000000-0000-4000-a000-000000000002';
  const response = '60000000-0000-4000-a000-000000000003';
  const responseUnknownSubject = '60000000-0000-4000-a000-000000000004';

  async function addDocument(documentId, category, sha256, generation = {review_flow_version:1}) {
    const name = documentId + '.xml';
    const path = pilot + '/' + name;
    await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [path]);
    await db.query(
      "insert into public.gare_documents (id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category,generation_snapshot) values ($1,$2,$3,$4,$5,$6,$7,1,$8,$9)",
      [documentId, pilot, id, category === 'fonte' ? null : participationId, name, path, sha256, category, generation],
    );
  }

  await addDocument(historicalRequest, 'amministrativa', '1'.repeat(64));
  await addDocument(sourceRequest, 'fonte', '2'.repeat(64));
  await addDocument(response, 'amministrativa', '3'.repeat(64));
  await addDocument(responseUnknownSubject, 'amministrativa', '4'.repeat(64), {review_flow_version:1,subject_snapshot:{id:'60000000-0000-4000-a000-000000000010',revision:1}});
  await use('postgres');
  async function addCheck(documentId, purpose, kind, options = {}) {
    const {blockers = [], dependencySha256 = null} = options;
    const {rows:[{id:checkId}]} = await db.query(
      `insert into public.gare_review_checks (company_id,document_id,document_sha256,created_by,purpose,validator_revision,status,reviewable,dependency_snapshot,request_hash,report,preview_confirmed,declarations_confirmed,scope_ack,note)
      select d.company_id,d.id,d.sha256,$2,$3,1,$4,$5,jsonb_build_object('document_sha256',coalesce($6,d.sha256),'category',d.category,'signature_required',d.signature_required),
             'fixture',$7,true,true,true,'Controllo sintetico'
      from public.gare_documents d where d.id=$1 returning id`,
      [documentId,member,purpose,blockers.length ? 'blocked' : 'attention',!blockers.length,dependencySha256,{detail:{kind},blockers,reviewable:!blockers.length}],
    );
    return checkId;
  }

  const oldHandoff = await addCheck(historicalRequest,'handoff','Request');
  const oldValidation = await addCheck(historicalRequest,'validation','Request');
  const newValidation = await addCheck(historicalRequest,'validation','Request',{blockers:[{code:'DGUE_REQUEST_AS_OFFER'}]});
  const sourceValidation = await addCheck(sourceRequest,'validation','Request');
  const goodHandoff = await addCheck(response,'handoff','Response');
  const staleValidation = await addCheck(response,'validation','Response',{dependencySha256:'a'.repeat(64)});
  const unknownSubjectHandoff = await addCheck(responseUnknownSubject,'handoff','Response');

  await use('authenticated', member);
  await db.query("update public.gare_documents set status='in_verifica' where id=$1", [historicalRequest]);
  // Preserve the historical handoff and state across the review migration.
  await use('postgres');
  const reviewMigration = await readFile(new URL('../supabase/migrations/20290609100001_gare_controlli_dgue_storici.sql', import.meta.url), 'utf8');
  await db.exec(reviewMigration);
  await use('authenticated', member);
  async function handoffCurrent(documentId) {
    return (await db.query('select public.gare_review_current($1) as current', [documentId])).rows[0].current;
  }
  async function checkCurrent(checkId) {
    return (await db.query('select public.gare_review_check_current($1) as current', [checkId])).rows[0].current;
  }
  assert.equal(await handoffCurrent(historicalRequest),false,'Historical Request handoff must be obsolete');
  assert.equal(await checkCurrent(oldHandoff),false,'Historical Request handoff check must be obsolete');
  assert.equal(await checkCurrent(oldValidation),false,'Historical Request validation must be obsolete');
  assert.equal(await checkCurrent(newValidation),true,'Current blocking validation must remain readable as current');
  assert.equal(await handoffCurrent(sourceRequest),false);
  assert.equal(await checkCurrent(sourceValidation),true,'Request source validation must remain current');
  assert.equal(await handoffCurrent(response),true,'Valid Response handoff must be visible to the update guard while draft');
  assert.equal(await checkCurrent(goodHandoff),true);
  assert.equal(await checkCurrent(staleValidation),false,'The dependency check must still reject an obsolete digest');
  assert.equal(await handoffCurrent(responseUnknownSubject),false,'The handoff must still require its subject to be current');
  assert.equal(await checkCurrent(unknownSubjectHandoff),false);
  await db.query("update public.gare_documents set status='in_verifica' where id=$1", [response]);
  assert.equal(await handoffCurrent(response),true);
  await use('authenticated',outsider);
  assert.deepEqual((await db.query('select input from public.gare_economic_scenarios where id=$1', [economicId])).rows, []);
  assert.deepEqual((await db.query("update public.gare_economic_scenarios set title='Modifica negata' where id=$1 returning id", [economicId])).rows, []);
  assert.deepEqual((await db.query("select storage_path from public.gare_documents where id=$1", [response])).rows, []);
  assert.equal(await handoffCurrent(response),false,'Different company cannot see the handoff');
  assert.equal(await checkCurrent(goodHandoff),false);
  await use('authenticated',member);
  console.log('Gare: controlli DGUE storici, transizione, dipendenze e isolamento verificati.');

  await use('authenticated', outsider);
  assert.equal(await roleFor(), null);
  assert.equal((await db.query('select id from public.gare_tenders')).rows.length, 0);
  assert.equal((await db.query("select id from storage.objects where bucket_id = 'gare-private'")).rows.length, 0);
  await assert.rejects(db.query("insert into public.gare_tenders (company_id,title,authority,territory) values ($1,'Gara negata','Ente','Lazio')", [pilot]));

  await use('anon');
  await assert.rejects(db.query('select public.gare_pilot_role($1)', [pilot]), /permission denied/);
  assert.equal((await db.query('select bucket_id from storage.objects')).rows[0].bucket_id, 'other-bucket');
  assert.equal((await db.query("select id from storage.objects where bucket_id='gare-private'")).rows.length, 0);

  await use('authenticated', member, '{"is_anonymous":true}');
  assert.equal(await roleFor(), null);
  await use('authenticated', staff);
  assert.equal(await roleFor(), null);
  await use('postgres');
  await db.query('insert into public.staff_permissions values ($1,$2,true)', [staff, pilot]);
  await use('authenticated', staff);
  assert.equal(await roleFor(), 'editor');
  await use('postgres');
  await db.query('update public.profiles set is_blocked = true where id = $1', [member]);
  await use('authenticated', member);
  assert.equal(await roleFor(), null);
  await use('postgres');
  await db.exec('update gare_private.pilot set enabled = false');
  await use('authenticated', staff);
  assert.equal(await roleFor(), null);
  assert.equal((await db.query('select id from public.gare_tenders')).rows.length, 0);
  console.log('Gare: migrazione, bozza, accesso aziendale, sospensione e storage verificati.');
} finally {
  await db.close();
}
