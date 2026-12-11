import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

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
  await db.query("update public.gare_participations set stage = 'in_revisione' where id = $1", [participationId]);
  await assert.rejects(db.query("update public.gare_participations set stage = 'presentata' where id = $1", [participationId]));
  await assert.rejects(db.query("update public.gare_participations set stage = 'pronta' where id = $1", [participationId]));
  await assert.rejects(db.query("update public.gare_participations set outcome = 'Aggiudicata' where id = $1", [participationId]));
  await assert.rejects(db.query('select public.gare_record_submission($1,null,null,now(),null,1)', [participationId]), /permission denied/);
  await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [`${pilot}/bozza.pdf`]);
  await assert.rejects(db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [`${otherCompany}/bozza.pdf`]));


  const sourceId = '60000000-0000-4000-a000-000000000001';
  const templateId = '60000000-0000-4000-a000-000000000002';
  const unknownSubjectId = '60000000-0000-4000-a000-000000000003';
  const sourceSha = 'a'.repeat(64);
  const fields = [{key:'ragione_sociale',supported:true,required:true}];
  await db.query(
    "insert into public.gare_documents (id,company_id,tender_id,name,storage_path,sha256,size_bytes,category) values ($1,$2,$3,'modulo.pdf',$4,$5,1,'fonte')",
    [sourceId, pilot, id, pilot+'/bozza.pdf', sourceSha],
  );
  await use('postgres');
  await db.query("insert into public.staff_permissions values ($1,$2,true)", [staff, pilot]);
  await db.query(
    "insert into public.gare_document_contracts (id,company_id,participation_id,source_document_id,source_sha256,format,name,fields,constraints) values ($1,$2,$3,$4,$5,'pdf_acroform','Modulo QA',$6,'{}')",
    [templateId, pilot, participationId, sourceId, sourceSha, fields],
  );
  await db.exec('begin');
  await db.exec(await readFile(new URL('../supabase/migrations/20290609100002_gare_pubblicazione_modulo_atomica.sql', import.meta.url), 'utf8'));
  await db.exec('commit');

  function candidate(n, value, extra = {}) {
    const docId = `60000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
    const name = 'BOZZA_compilata_modulo.pdf';
    const storagePath = `${pilot}/${docId}/${name}`;
    return {
      id:docId,name,storage_path:storagePath,preview_path:storagePath,sha256:'b'.repeat(64),preview_sha256:'b'.repeat(64),
      size_bytes:1,category:'amministrativa',signature_required:false,unresolved_fields:0,
      generation_snapshot:{
        manual_choices:0,review_flow_version:1,profile_values:{},form_sources:[],reusable_assets:[],reusable_facts:[],
        fields,mapping:{ragione_sociale:value},required_fields:['ragione_sociale'],asset_bindings:{},...extra,
      },
    };
  }
  async function stage(doc) {
    await use('postgres');
    await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [doc.storage_path]);
    await use('service_role');
  }
  const staged = new Set();
  async function reserve(doc, revision, actor = member, cid = pilot) {
    const intention = createHash('sha256').update(JSON.stringify(doc.generation_snapshot)).digest('hex');
    await db.query('select public.gare_stage_template_draft($1,$2,$3,$4,$5,$6)',
      [cid, actor, templateId, revision, intention, doc]);
    staged.add(doc.id);
  }
  async function publish(doc, revision, actor = member, cid = pilot) {
    if (!staged.has(doc.id)) await reserve(doc,revision,actor,cid);
    return (await db.query(
      'select public.gare_publish_template_draft($1,$2,$3,$4,$5,$6) as result',
      [cid, actor, templateId, revision, doc, {}],
    )).rows[0].result;
  }
  async function contract() {
    return (await db.query('select revision,mapping,confirmed_by from public.gare_document_contracts where id=$1',[templateId])).rows[0];
  }
  async function count() {
    return (await db.query('select count(*) as count from public.gare_documents where template_contract_id=$1', [templateId])).rows[0].count;
  }

  const first = candidate(11, 'Impresa A');
  const same = candidate(12, 'Impresa A');
  const next = candidate(13, 'Impresa B');
  const different = candidate(14, 'Impresa C');
  const missing = candidate(15, 'Impresa D');
  const badScope = candidate(16, 'Impresa D', {subject_snapshot:{id:unknownSubjectId,revision:1}});
  for (const doc of [first,same,next,different,badScope]) await stage(doc);
  await use('authenticated', member);
  await assert.rejects(publish(first, 1), {code:'42501'});
  await assert.rejects(db.query('select * from gare_private.template_fill_attempts'), {code:'42501'});
  await use('anon');
  await assert.rejects(publish(first, 1), {code:'42501'});
  await assert.rejects(db.query('select * from gare_private.template_fill_attempts'), {code:'42501'});
  await use('service_role');
  await assert.rejects(publish(first, 1, outsider), {code:'PT403'});
  await assert.rejects(publish(first, 1, member, otherCompany), {code:'PT403'});

  const getContract = async () => (await db.query('select public.gare_get_template_contract($1,$2,$3,$4,$5,$6) as value',
    [pilot,member,participationId,sourceId,sourceSha,{format:'pdf_acroform',name:'Modulo QA',fields,constraints:{},mapping:{}}])).rows[0].value;
  assert.equal((await getContract()).id,templateId);
  assert.equal((await getContract()).id,templateId);

  await reserve(first, 1);
  await reserve(same, 1, staff);
  const savedFirst = await publish(first, 1);

  assert.equal(savedFirst.document.version, 1);
  assert.equal(savedFirst.document.previous_id, null);
  assert.equal(savedFirst.document.generation_snapshot.confirmed_by, member);
  assert.equal(savedFirst.document.generation_snapshot.source_sha256, sourceSha);
  assert.equal(savedFirst.reused, false);
  assert.equal(savedFirst.contract_revision, 2);
  assert.ok(savedFirst.discard_paths.includes(same.storage_path));
  assert.equal(savedFirst.discard_paths.includes(first.storage_path), false);
  assert.equal((await publish(first, 1)).document.id, first.id);
  const reused = await publish(same, 1, staff);
  assert.equal(reused.reused, true);
  assert.equal(reused.document.id, first.id);
  await assert.rejects(publish(candidate(31, 'Impresa B'), 1, staff), {code:'PT409'});
  assert.equal(Number(await count()), 1);
  assert.deepEqual(await contract(), {revision:2,mapping:{ragione_sociale:'Impresa A'},confirmed_by:member});

  const savedNext = await publish(next, 2, staff);
  assert.equal(savedNext.document.previous_id, first.id);
  assert.equal(savedNext.document.version, 2);
  assert.equal(savedNext.document.generation_snapshot.confirmed_by, staff);
  assert.deepEqual(await contract(), {revision:3,mapping:{ragione_sociale:'Impresa B'},confirmed_by:staff});
  assert.equal((await db.query("select actor from public.gare_audit where entity_id=$1 and entity_type='gare_documents'", [next.id])).rows[0].actor, staff);
  await assert.rejects(publish(candidate(32, 'Impresa C'), 2), {code:'PT409'});
  await assert.rejects(publish(candidate(33, 'Impresa B'), 1), {code:'PT409'});
  await assert.rejects(publish(badScope, 3), {code:'PT409'});
  await assert.rejects(publish(missing, 3), /Anteprima privata non disponibile/);
  await assert.rejects(publish({...candidate(34,'Impresa D'),preview_path:null,preview_sha256:null}, 3), /Caricare il file/);
  assert.equal(Number(await count()), 2);
  assert.deepEqual(await contract(), {revision:3,mapping:{ragione_sociale:'Impresa B'},confirmed_by:staff});

  await use('postgres');
  await db.exec(`
    create function gare_private.test_rollback() returns trigger language plpgsql as $$
    begin raise exception 'Simulated contract failure'; end $$;
    create trigger test_rollback before update on public.gare_document_contracts for each row execute function gare_private.test_rollback();
  `);
  await use('service_role');
  await assert.rejects(publish(different, 3), /Simulated contract failure/);
  assert.equal(Number(await count()), 2);
  assert.deepEqual(await contract(), {revision:3,mapping:{ragione_sociale:'Impresa B'},confirmed_by:staff});
  assert.equal((await db.query('select actor from public.gare_audit where entity_id=$1', [different.id])).rows.length, 0);

  await use('postgres');
  await db.exec('drop trigger test_rollback on public.gare_document_contracts');
  const manual = candidate(17, 'Bozza corretta a mano');
  await stage(manual);
  await use('authenticated', member);
  await db.query(
    "insert into public.gare_documents (id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category,previous_id,version) values ($1,$2,$3,$4,$5,$6,$7,1,'amministrativa',$8,3)",
    [manual.id,pilot,id,participationId,manual.name,manual.storage_path,'c'.repeat(64),next.id],
  );
  await use('service_role');
  const restored = await publish(different, 3);
  assert.equal(restored.document.version, 4);
  assert.equal(restored.document.previous_id, manual.id);
  assert.equal((await publish(next, 2, staff)).document.id, next.id, 'a transmitted id remains replayable after supersession');

  await use('postgres');
  await db.exec("create table public.gare_memberships(company_id uuid,user_id uuid,role text)");
  await db.query("insert into public.gare_memberships values ($1,$2,'editor')", [pilot, staff]);
  await db.exec(await readFile(new URL('../dev/gare-local/pilot.sql', import.meta.url), 'utf8'));
  await use('service_role');
  const current = candidate(35, 'Impresa A');
  await stage(current);
  await assert.rejects(publish(current, 4), {code:'PT403'});
  const standalone = await publish(current, 4, staff);
  assert.equal(standalone.document.version, 5);
  assert.equal(standalone.document.generation_snapshot.confirmed_by, staff);
  const wrongScope = candidate(18, 'Impresa C', {subject_snapshot:{id:unknownSubjectId,revision:1}});
  const otherAttempt = candidate(19, 'Impresa A');
  await stage(wrongScope);
  await stage(otherAttempt);
  await use('authenticated', member);
  await db.query(
    "insert into public.gare_documents (id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category,previous_id,version,template_contract_id,generation_snapshot) values ($1,$2,$3,$4,$5,$6,$7,1,'amministrativa',$8,6,$9,$10)",
    [wrongScope.id,pilot,id,participationId,wrongScope.name,wrongScope.storage_path,'c'.repeat(64),current.id,templateId,wrongScope.generation_snapshot],
  );
  await use('service_role');
  await assert.rejects(publish(otherAttempt, 5, staff), {code:'PT409'}, 'a different subject cannot be inherited or make a superseded draft reusable');
  assert.equal((await contract()).revision, 5);
  console.log('Moduli SQL/PGlite: ACL, attore, inizializzazione canonica, revisione, riuso, rollback, staging, successori e gate standalone verificati.');
} finally {
  await db.close();
}
