-- Publish one validated local template draft and its mapping in the same transaction.
set local lock_timeout = '3s';
set local statement_timeout = '90s';

-- Persist staged manifests across worker restarts. Only the worker RPCs can
-- advance a manifest or obtain cleanup paths.
create table gare_private.template_fill_attempts (
  id uuid primary key,
  company_id uuid not null,
  contract_id uuid not null,
  actor_id uuid not null,
  expected_revision integer not null check (expected_revision>0),
  intention_hash text not null check (intention_hash ~ '^[a-f0-9]{64}$'),
  manifest jsonb not null,
  result_document_id uuid,
  result_revision integer,
  reused boolean,
  abandoned boolean not null default false,
  foreign key(company_id,contract_id) references public.gare_document_contracts(company_id,id) on delete cascade
);
alter table gare_private.template_fill_attempts enable row level security;
revoke all on gare_private.template_fill_attempts from public, anon, authenticated, service_role;
create index template_fill_attempts_intention on gare_private.template_fill_attempts(company_id,contract_id,expected_revision,intention_hash);

create function gare_private.template_worker_actor(cid uuid, actor_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if cid is distinct from 'd2000000-0000-4000-a000-000000000002'::uuid or actor_id is null then
    raise sqlstate 'PT403' using message='Permesso di compilazione richiesto';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.sub', actor_id::text, true);
  perform pg_catalog.set_config(
    'request.jwt.claims',
    jsonb_build_object('sub',actor_id,'role','authenticated','is_anonymous',false)::text, true
  );
  if coalesce(public.gare_pilot_role(cid), '') not in ('admin','editor') then
    raise sqlstate 'PT403' using message='Permesso di compilazione richiesto';
  end if;
end
$$;
revoke all on function gare_private.template_worker_actor(uuid,uuid) from public, anon, authenticated, service_role;

create function public.gare_get_template_contract(
  p_cid uuid, p_actor_id uuid, p_participation_id uuid, p_source_id uuid, p_source_sha256 text, p_contract jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  source_tender_id uuid;
  existing public.gare_document_contracts;
begin
  perform gare_private.template_worker_actor(p_cid,p_actor_id);
  select p.tender_id into source_tender_id from public.gare_participations p
    where p.id=p_participation_id and p.company_id=p_cid for update;
  if not found or not exists(
    select 1 from public.gare_documents s where s.id=p_source_id and s.company_id=p_cid
      and s.tender_id=source_tender_id and s.category='fonte' and s.sha256=p_source_sha256
      and public.gare_source_current(s.id)
  ) then
    raise sqlstate 'PT409' using message='Fonte o archivio aggiornato: usare il modello corrente';
  end if;

  select c.* into existing from public.gare_document_contracts c
    where c.company_id=p_cid and c.participation_id=p_participation_id and c.source_document_id=p_source_id
      and c.source_sha256=p_source_sha256 order by c.created_at,c.id limit 1;
  if not found then
    insert into public.gare_document_contracts(company_id,participation_id,source_document_id,source_sha256,format,name,fields,constraints,mapping)
    values(p_cid,p_participation_id,p_source_id,p_source_sha256,p_contract->>'format',p_contract->>'name',
      p_contract->'fields',p_contract->'constraints',p_contract->'mapping')
    returning * into existing;
  end if;
  return to_jsonb(existing);
end
$$;
revoke all on function public.gare_get_template_contract(uuid,uuid,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.gare_get_template_contract(uuid,uuid,uuid,uuid,text,jsonb) to service_role;

create function public.gare_stage_template_draft(
  p_cid uuid, p_actor_id uuid, p_contract_id uuid, p_expected_revision integer, p_intention_hash text, p_document jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  candidate public.gare_documents;
  prefix text;
  locked_revision integer;
begin
  perform gare_private.template_worker_actor(p_cid,p_actor_id);
  select c.revision into locked_revision from public.gare_document_contracts c
    where c.id=p_contract_id and c.company_id=p_cid for update;
  if not found then
    raise sqlstate 'PT404' using message='Modello non disponibile';
  end if;
  if p_expected_revision is null or p_expected_revision not between locked_revision-1 and locked_revision then
    raise sqlstate 'PT409' using message='Modulo aggiornato: riapri i campi e verifica prima di riprovare.';
  end if;
  candidate := jsonb_populate_record(null::public.gare_documents, p_document);
  prefix := p_cid::text || '/' || candidate.id::text || '/';
  if candidate.id is null or candidate.name is null or position('/' in candidate.name)>0
    or candidate.storage_path is distinct from prefix || candidate.name
    or (candidate.preview_path is not null and candidate.preview_path not in (candidate.storage_path,prefix || 'anteprima.pdf'))
  then
    raise exception 'Percorso della bozza non coerente';
  end if;

  insert into gare_private.template_fill_attempts(id,company_id,contract_id,actor_id,expected_revision,intention_hash,manifest)
    values(candidate.id,p_cid,p_contract_id,p_actor_id,p_expected_revision,p_intention_hash,p_document)
    on conflict(id) do nothing;
  if not found and not exists(select 1 from gare_private.template_fill_attempts a
    where a.id=candidate.id and a.company_id=p_cid and a.contract_id=p_contract_id and a.actor_id=p_actor_id
      and a.expected_revision=p_expected_revision and a.intention_hash=p_intention_hash and a.manifest=p_document
  ) then
    raise exception 'Tentativo di compilazione non coerente';
  end if;
end
$$;
revoke all on function public.gare_stage_template_draft(uuid,uuid,uuid,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.gare_stage_template_draft(uuid,uuid,uuid,integer,text,jsonb) to service_role;

create function gare_private.template_publication_result(attempt gare_private.template_fill_attempts) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'document',to_jsonb(d),
    'reused',attempt.reused,
    'contract_revision',attempt.result_revision,
    'discard_paths',coalesce((
      select jsonb_agg(distinct paths.path)
        from gare_private.template_fill_attempts a
        cross join lateral (values (a.manifest->>'storage_path'),(a.manifest->>'preview_path')) paths(path)
        where a.company_id=attempt.company_id and a.contract_id=attempt.contract_id
          and (a.abandoned or (a.expected_revision=attempt.expected_revision and a.intention_hash=attempt.intention_hash
            and a.result_document_id is not null and a.result_document_id<>a.id))
          and paths.path is not null
          and not exists(
            select 1 from public.gare_documents registered
              where registered.storage_path=paths.path or registered.preview_path=paths.path
          )
    ),'[]'::jsonb)
  ) from public.gare_documents d where d.id=attempt.result_document_id and d.company_id=attempt.company_id
    and d.template_contract_id=attempt.contract_id
$$;
revoke all on function gare_private.template_publication_result(gare_private.template_fill_attempts)
  from public, anon, authenticated, service_role;

create function public.gare_publish_template_draft(
  p_cid uuid, p_actor_id uuid, p_contract_id uuid, p_expected_revision integer, p_document jsonb, p_bindings jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  contract public.gare_document_contracts;
  source_doc public.gare_documents;
  candidate public.gare_documents;
  previous public.gare_documents;
  published public.gare_documents;
  attempt gare_private.template_fill_attempts;
  used_existing boolean;
  saved_revision integer;
  snapshot jsonb;
  subject_id uuid;
  failed_constraint text;
begin
  perform gare_private.template_worker_actor(p_cid,p_actor_id);

  select c.* into contract from public.gare_document_contracts c
    where c.id=p_contract_id and c.company_id=p_cid for update;
  if not found then
    raise sqlstate 'PT404' using message='Modello non disponibile';
  end if;
  candidate := jsonb_populate_record(null::public.gare_documents, p_document);
  select a.* into attempt from gare_private.template_fill_attempts a
    where a.id=candidate.id and a.company_id=p_cid and a.contract_id=contract.id and a.actor_id=p_actor_id
      and a.expected_revision=p_expected_revision and a.manifest=p_document;
  if not found then
    raise exception 'Tentativo di compilazione non registrato';
  end if;
  if attempt.result_document_id is not null then
    return gare_private.template_publication_result(attempt);
  end if;
  if attempt.abandoned then
    raise sqlstate 'PT409' using message='Modulo aggiornato: riapri i campi e verifica prima di riprovare.';
  end if;

  select s.* into source_doc from public.gare_documents s
    join public.gare_participations p on p.id=contract.participation_id and p.company_id=p_cid
    where s.id=contract.source_document_id and s.company_id=p_cid and s.tender_id=p.tender_id and s.category='fonte';
  if not found or source_doc.sha256 is distinct from contract.source_sha256 or not public.gare_source_current(source_doc.id) then
    raise sqlstate 'PT409' using message='Il modello è stato aggiornato: ispeziona e compila la versione attuale.';
  end if;

  snapshot := candidate.generation_snapshot;
  subject_id := (snapshot #>> '{subject_snapshot,id}')::uuid;
  if coalesce(candidate.category,'') not in ('amministrativa','tecnica','economica')
    or (candidate.preview_path is null) <> (candidate.preview_sha256 is null)
    or (candidate.preview_path=candidate.storage_path and candidate.preview_sha256 is distinct from candidate.sha256)
    or jsonb_typeof(snapshot->'mapping') is distinct from 'object'
    or jsonb_typeof(snapshot->'required_fields') is distinct from 'array'
    or candidate.signature_required is null
  then
    raise exception 'Metadati della bozza non coerenti';
  end if;

  if snapshot->'fields' is distinct from contract.fields
    or (subject_id is not null and (
      not exists(select 1 from public.gare_company_subjects s where s.id=subject_id and s.company_id=p_cid for share)
      or not gare_private.subject_current(snapshot)
    ))
  then
    raise sqlstate 'PT409' using message='Modello o soggetto modificato: riapri i campi e verifica prima di riprovare.';
  end if;

  -- Historical rows can include a manually uploaded successor without a contract.
  with recursive candidate_versions as (
    select d.* from public.gare_documents d
      where d.company_id=p_cid and d.participation_id=contract.participation_id
        and d.template_contract_id=contract.id and d.category=candidate.category
        and d.generation_snapshot #>> '{subject_snapshot,id}' is not distinct from subject_id::text
    union
    select n.* from candidate_versions d join public.gare_documents n on n.previous_id=d.id
      where n.company_id=p_cid and n.participation_id=contract.participation_id and n.category=candidate.category
        and (n.template_contract_id is null or n.template_contract_id=contract.id)
        and (
          n.generation_snapshot #>> '{subject_snapshot,id}' is not distinct from subject_id::text
          or (n.template_contract_id is null and n.generation_snapshot #>> '{subject_snapshot,id}' is null)
        )
  )
  select d.* into previous from candidate_versions d
    order by d.version desc, d.created_at desc, d.id desc limit 1;

  if previous.id is not null and previous.template_contract_id=contract.id and not previous.archived
    and not exists(select 1 from public.gare_documents n where n.previous_id=previous.id)
    and (previous.preview_path is not null or candidate.preview_path is null)
    and coalesce(previous.generation_snapshot->'manual_choices','0'::jsonb)=snapshot->'manual_choices'
    and previous.generation_snapshot #>> '{subject_snapshot,revision}' is not distinct from snapshot #>> '{subject_snapshot,revision}'
    and coalesce(previous.generation_snapshot->'profile_values','{}'::jsonb)=snapshot->'profile_values'
    and coalesce(previous.generation_snapshot->'form_sources','[]'::jsonb)=snapshot->'form_sources'
    and coalesce(previous.generation_snapshot->'reusable_assets','[]'::jsonb)=snapshot->'reusable_assets'
    and coalesce(previous.generation_snapshot->'reusable_facts','[]'::jsonb)=snapshot->'reusable_facts'
    and (not (previous.generation_snapshot ? 'asset_bindings') or previous.generation_snapshot->'asset_bindings'=snapshot->'asset_bindings')
    and previous.generation_snapshot->'fields'=snapshot->'fields'
    and previous.generation_snapshot->'mapping'=snapshot->'mapping'
    and previous.generation_snapshot->'required_fields'=snapshot->'required_fields'
    and previous.signature_required=candidate.signature_required
    and (
      p_expected_revision=contract.revision
      or (p_expected_revision=contract.revision-1 and previous.generation_snapshot->>'contract_revision'=p_expected_revision::text)
    )
  then
    published := previous;
    used_existing := true;
    saved_revision := contract.revision;
  else
    if p_expected_revision is distinct from contract.revision then
      raise sqlstate 'PT409' using message='Modulo compilato da un altro operatore: riapri i campi e verifica prima di riprovare.';
    end if;

    snapshot := snapshot || jsonb_build_object(
      'source_id',source_doc.id,'source_sha256',source_doc.sha256,'contract_id',contract.id,
      'contract_revision',contract.revision,'confirmed_by',p_actor_id,'signature_required',candidate.signature_required
    );
    insert into public.gare_documents(
      id,company_id,tender_id,participation_id,name,storage_path,sha256,size_bytes,category,document_kind,
      mandatory,signature_required,unresolved_fields,template_contract_id,previous_id,version,generation_snapshot,
      preview_path,preview_sha256
    ) values (
      candidate.id,p_cid,source_doc.tender_id,contract.participation_id,candidate.name,candidate.storage_path,
      candidate.sha256,candidate.size_bytes,candidate.category,'modello_compilato',
      true,candidate.signature_required,candidate.unresolved_fields,contract.id,previous.id,coalesce(previous.version,0)+1,
      snapshot,candidate.preview_path,candidate.preview_sha256
    ) returning * into published;

    update public.gare_document_contracts c set
      mapping=snapshot->'mapping',
      confirmed_by=p_actor_id,
      constraints=c.constraints || jsonb_build_object(
        'subject_id',subject_id,'source_bindings',coalesce(p_bindings,'{}'::jsonb),
        'asset_bindings',coalesce(snapshot->'asset_bindings','{}'::jsonb),
        'required_fields',snapshot->'required_fields','signature_required',candidate.signature_required
      ),
      revision=c.revision+1
      where c.id=contract.id and c.company_id=p_cid;
    used_existing := false;
    saved_revision := contract.revision+1;
  end if;

  update gare_private.template_fill_attempts a
    set result_document_id=published.id,result_revision=saved_revision,
      reused=case when a.id=candidate.id then used_existing else true end
    where a.company_id=p_cid and a.contract_id=contract.id and a.expected_revision=attempt.expected_revision
      and a.intention_hash=attempt.intention_hash and a.result_document_id is null and not a.abandoned;
  update gare_private.template_fill_attempts a set abandoned=true
    where a.company_id=p_cid and a.contract_id=contract.id and a.result_document_id is null
      and a.expected_revision<saved_revision-1 and not a.abandoned;
  select a.* into attempt from gare_private.template_fill_attempts a where a.id=candidate.id;
  return gare_private.template_publication_result(attempt);
exception when unique_violation then
  get stacked diagnostics failed_constraint = constraint_name;
  if failed_constraint='gare_one_next_version' then
    raise sqlstate 'PT409' using message='Bozza aggiornata durante la compilazione: ricarica il modulo e riprova.';
  end if;
  raise;
end
$$;

revoke all on function public.gare_publish_template_draft(uuid,uuid,uuid,integer,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.gare_publish_template_draft(uuid,uuid,uuid,integer,jsonb,jsonb)
  to service_role;
