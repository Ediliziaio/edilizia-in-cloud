import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const pilot = 'd2000000-0000-4000-a000-000000000002';
const otherCompany = '50000000-0000-4000-a000-000000000001';
const author = '50000000-0000-4000-a000-000000000002';
const outsider = '50000000-0000-4000-a000-000000000003';
const colleague = '50000000-0000-4000-a000-000000000004';
const document = '60000000-0000-4000-a000-000000000001';
const staleDocument = '60000000-0000-4000-a000-000000000002';
const auditFailureDocument = '60000000-0000-4000-a000-000000000003';
const originalHash = '1'.repeat(64);
const staleHash = '2'.repeat(64);
const auditFailureHash = '3'.repeat(64);
const requestHash = 'a'.repeat(64);
const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite();

async function useRole(role, user = '', claims = '{}') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [user, claims]);
  await db.exec(`set role ${role}`);
}

function validation(documentId, hash, dependencyHash = hash) {
  return {
    preview_confirmed: true,
    declarations_confirmed: true,
    scope_ack: true,
    note: 'Controlli sintetici per la consegna interna',
    report: { document_id:documentId, document_sha256:hash, validator_revision:1, status:'passed', reviewable:true, detail:{kind:'manual'}, blockers:[], warnings:[] },
    dependency_snapshot: { document_sha256:dependencyHash, category:'amministrativa', signature_required:false },
  };
}

async function handoff({ company = pilot, actor = author, id = document, request = requestHash, review } = {}) {
  const { rows:[{ result }] } = await db.query('select public.gare_publish_review_handoff($1,$2,$3,$4,$5,$6) as result',
    [company, actor, id, 1, request, review ?? null]);
  return result;
}

try {
  // Minimal auth, tenant and storage tables required by the production migrations.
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
      '20290609100003_gare_consegna_revisore_atomica.sql',
    ]) await tx.exec(await readFile(new URL(migration, migrationDir), 'utf8'));
  });

  const review = validation(document, originalHash);
  await useRole('service_role');
  await assert.rejects(handoff({ review }), { code:'PT403', message:'Permesso di consegna richiesto' });
  await useRole('postgres');
  await db.query('update gare_private.pilot set enabled = true where company_id = $1', [pilot]);
  await useRole('authenticated', author);

  const { rows:[{ id:tender }] } = await db.query(
    "insert into public.gare_tenders (company_id,title,authority,territory) values ($1,'Gara sintetica','Ente di prova','Lazio') returning id", [pilot]);
  const { rows:[{ id:participation }] } = await db.query(
    "insert into public.gare_participations (company_id,tender_id,responsible) values ($1,$2,'Operatore sintetico') returning id", [pilot, tender]);
  for (const [id, hash] of [[document, originalHash], [staleDocument, staleHash], [auditFailureDocument, auditFailureHash]]) {
    const name = `${id}.txt`;
    const path = `${pilot}/${name}`;
    await db.query("insert into storage.objects (bucket_id,name) values ('gare-private',$1)", [path]);
    await db.query(`insert into public.gare_documents
      (id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category,generation_snapshot)
      values ($1,$2,$3,$4,$5,$6,$7,1,'amministrativa','{"review_flow_version":1}')`,
    [id, pilot, tender, participation, name, path, hash]);
  }

  await assert.rejects(handoff({ review }), { code:'42501' });
  await useRole('anon');
  await assert.rejects(handoff({ review }), { code:'42501' });
  await useRole('service_role', '', '{"role":"service_role"}');
  await assert.rejects(handoff({ actor:outsider, review }), { code:'PT403' });
  await assert.rejects(handoff({ company:otherCompany, review }), { code:'PT403' });
  assert.equal(await handoff(), null, 'Il recupero su una bozza senza consegna non scrive');

  const saved = await handoff({ review });
  assert.equal(saved.document.status, 'in_verifica');
  assert.equal(saved.document.revision, 2);
  assert.equal(saved.check.created_by, author);
  assert.deepEqual(await handoff(), saved);
  await assert.rejects(handoff({ actor:colleague }), { code:'PT409' });
  await assert.rejects(handoff({ request:'b'.repeat(64) }), { code:'PT409' });
  await assert.rejects(handoff({ id:staleDocument, review:validation(staleDocument, staleHash, originalHash) }), { code:'PT409' });
  const { rows:[claims] } = await db.query(`select current_setting('request.jwt.claim.sub') as subject,
    current_setting('request.jwt.claims')::jsonb as jwt`);
  assert.deepEqual(claims, { subject:'', jwt:{role:'service_role'} });

  await useRole('postgres');
  await db.exec(`
    create function public.reject_synthetic_handoff_audit() returns trigger language plpgsql set search_path = '' as $$
    begin
      if new.entity_type = 'gare_review_checks' and new.details->>'source_document_id' = '${auditFailureDocument}' then
        raise exception 'Errore sintetico nel registro';
      end if;
      return new;
    end;
    $$;
    create trigger reject_synthetic_handoff_audit before insert on public.gare_audit
    for each row execute function public.reject_synthetic_handoff_audit();
  `);
  await useRole('service_role');
  await assert.rejects(handoff({ id:auditFailureDocument, review:validation(auditFailureDocument, auditFailureHash) }),
    { code:'P0001', message:'Errore sintetico nel registro' });

  await useRole('authenticated', author);
  const { rows:[check] } = await db.query('select public.gare_review_current($1) as current', [document]);
  assert.equal(check.current, true);
  const { rows:checks } = await db.query('select id from public.gare_review_checks');
  assert.deepEqual(checks, [{ id:saved.check.id }]);
  const { rows:audits } = await db.query(`select entity_type,actor from public.gare_audit
    where entity_id = $1 and entity_type = 'gare_review_checks'
      or entity_id = $2 and entity_type = 'gare_documents' and action = 'UPDATE'
    order by entity_type`, [saved.check.id, document]);
  assert.deepEqual(audits, [{ entity_type:'gare_documents', actor:author }, { entity_type:'gare_review_checks', actor:author }]);
  for (const id of [staleDocument, auditFailureDocument]) {
    const { rows:[state] } = await db.query('select status,revision from public.gare_documents where id = $1', [id]);
    assert.deepEqual(state, { status:'bozza', revision:1 });
    const { rows:updates } = await db.query("select id from public.gare_audit where entity_id = $1 and action = 'UPDATE'", [id]);
    assert.deepEqual(updates, []);
  }
  console.log('Consegna Gare: gate, ACL, attribuzione, replay, conflitti e rollback verificati in PGlite.');
} finally {
  await db.close();
}
