-- Durable job requests and a single execution slot for the Gare AI worker.
alter table public.gare_ai_jobs add column preparation_run_id uuid,
  add column execution_backend text,
  add column lease_managed boolean not null default false;

create index gare_ai_jobs_owner_active on public.gare_ai_jobs(company_id, created_by, created_at)
  where status in ('queued', 'running');
create index gare_ai_jobs_preparation_active on public.gare_ai_jobs(company_id, preparation_run_id)
  where preparation_run_id is not null and status in ('queued', 'running');
create index gare_ai_jobs_request_done on public.gare_ai_jobs(company_id, request_hash, created_at desc)
  where status = 'done';

create table gare_private.gare_ai_job_requests (
  company_id uuid not null,
  actor_id uuid not null references auth.users(id),
  request_id text not null,
  request_key text not null,
  job_id uuid not null,
  primary key (company_id, actor_id, request_id),
  foreign key (company_id, job_id) references public.gare_ai_jobs(company_id, id) on delete cascade
);
create table gare_private.gare_ai_job_slot (
  company_id uuid primary key references public.gare_companies(id),
  actor_id uuid not null references auth.users(id),
  job_id uuid,
  token uuid not null,
  expires_at timestamptz not null,
  foreign key (company_id, job_id) references public.gare_ai_jobs(company_id, id) on delete cascade
);
alter table gare_private.gare_ai_job_requests enable row level security;
alter table gare_private.gare_ai_job_slot enable row level security;
revoke all on gare_private.gare_ai_job_requests, gare_private.gare_ai_job_slot
  from public, anon, authenticated, service_role;

create function gare_private.gare_ai_actor(p_company_id uuid, p_actor_id uuid) returns text
language plpgsql set search_path = '' as $$
declare
  member_role text;
begin
  if p_company_id is distinct from 'd2000000-0000-4000-a000-000000000002'::uuid or p_actor_id is null then
    raise exception 'Accesso AI Gare non abilitato' using errcode = 'PT403';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
  perform pg_catalog.set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_actor_id::text, 'role', 'authenticated', 'is_anonymous', false
  )::text, true);
  member_role := public.gare_pilot_role(p_company_id);
  if coalesce(member_role, '') not in ('admin', 'editor') then
    raise exception 'Accesso AI Gare non abilitato' using errcode = 'PT403';
  end if;
  return member_role;
end;
$$;

create function gare_private.gare_ai_lock(p_company_id uuid) returns void
language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gare-ai:' || p_company_id::text, 0))
$$;

-- The preparation migration replaces this hook. Until then, child requests fail closed.
create function gare_private.gare_ai_preparation_guard(
  p_company_id uuid, p_actor_id uuid, p_participation_id uuid, p_run_id uuid, p_run_token uuid
) returns void
language plpgsql set search_path = '' as $$
begin
  if p_run_id is not null or p_run_token is not null then
    raise exception 'Preparazione locale non attiva' using errcode = 'PT409';
  end if;
end;
$$;

-- Called under the company lock, against a specific job. Older workers heartbeat
-- via updated_at, so records created before this migration get the same grace period.
create function gare_private.gare_ai_reconcile_job(p_job public.gare_ai_jobs) returns public.gare_ai_jobs
language plpgsql set search_path = '' as $$
begin
  if (p_job.status = 'queued' and p_job.execution_backend is null
        and p_job.updated_at <= clock_timestamp() - interval '30 seconds')
     or (p_job.status = 'running'
     and (p_job.lease_managed or p_job.updated_at <= clock_timestamp() - interval '30 seconds')
     and not exists (
       select 1 from gare_private.gare_ai_job_slot s
       where s.company_id = p_job.company_id and s.job_id = p_job.id and s.expires_at > clock_timestamp()
     )) then
    update public.gare_ai_jobs j set status = 'interrupted',
      message = 'Elaborazione interrotta. Accedi e scegli Riprova per riprendere.',
      error = null, updated_at = clock_timestamp()
    where j.id = p_job.id returning j.* into p_job;
  end if;
  return p_job;
end;
$$;

-- Preparation cancellation takes the parent row lock before this company lock,
-- as child enqueue and claim do. Cancelled child writes then fail their fence.
create function gare_private.gare_ai_cancel_preparation(p_company_id uuid, p_run_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform gare_private.gare_ai_lock(p_company_id);
  update public.gare_ai_jobs set status = 'cancelled', message = 'Preparazione annullata dall’utente',
    error = null, updated_at = clock_timestamp()
  where company_id = p_company_id and preparation_run_id = p_run_id and status in ('queued', 'running');
end;
$$;

create function public.gare_ai_job_request(p_company_id uuid, p_actor_id uuid, p_request jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job public.gare_ai_jobs;
  previous public.gare_ai_jobs;
  receipt gare_private.gare_ai_job_requests;
  receipt_actor_id uuid := p_actor_id;
  participation uuid := (p_request->>'participation_id')::uuid;
  preparation_id uuid := (p_request->>'preparation_id')::uuid;
  retry_id uuid := (p_request->>'retry_id')::uuid;
  requested_operation text := coalesce((p_request->>'operation_id')::uuid::text, 'retry:' || retry_id::text);
  requested_key text := p_request->>'operation_key';
  requested_hash text := p_request->>'request_hash';
  v_input jsonb := p_request->'input';
  snapshot jsonb := p_request->'source_snapshot';
  v_model text := p_request->>'model';
  v_backend text := p_request->>'backend';
  legacy_hash text := p_request->>'legacy_hash';
  force boolean := coalesce((v_input->>'force')::boolean, false);
  copy_checkpoint boolean := false;
begin
  perform gare_private.gare_ai_actor(p_company_id, p_actor_id);
  perform gare_private.gare_ai_preparation_guard(p_company_id, p_actor_id, participation,
    preparation_id, (p_request->>'preparation_token')::uuid);
  if preparation_id is not null and requested_operation is not null then
    -- The guard has locked this run and verified the executing actor. Its
    -- original owner scopes receipts across authorized administrator takeovers.
    select r.created_by into strict receipt_actor_id from public.gare_preparation_runs r
    where r.company_id = p_company_id and r.participation_id = participation and r.id = preparation_id;
    requested_operation := 'preparation:' || preparation_id::text || ':' || requested_operation;
  end if;
  perform gare_private.gare_ai_lock(p_company_id);

  if requested_operation is not null then
    if requested_key is null or requested_key !~ '^[a-f0-9]{64}$' then
      raise exception 'Identificatore elaborazione non valido' using errcode = 'PT400';
    end if;
    select r.* into receipt from gare_private.gare_ai_job_requests r
    where r.company_id = p_company_id and r.actor_id = receipt_actor_id and r.request_id = requested_operation;
    if found then
      if receipt.request_key is distinct from requested_key then
        raise exception 'Identificatore già usato per un’altra elaborazione' using errcode = 'PT409';
      end if;
      select j.* into job from public.gare_ai_jobs j where j.id = receipt.job_id and j.company_id = p_company_id;
      return to_jsonb(gare_private.gare_ai_reconcile_job(job));
    end if;
  end if;

  -- Recovery before document/model preflight can only retrieve an existing receipt.
  if v_input is null then return null; end if;
  if requested_hash is null or requested_hash !~ '^[a-f0-9]{64}$' or v_model is null or v_backend is null
     or v_input->>'participation_id' is distinct from participation::text
     or coalesce(v_input->>'action', '') not in ('analizza', 'confronta', 'bozza', 'rispondi')
     or jsonb_typeof(snapshot) is distinct from 'array' or jsonb_array_length(snapshot) < 1 then
    raise exception 'Richiesta AI Gare non valida' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.gare_participations p where p.company_id = p_company_id and p.id = participation)
     or exists (
       select 1 from jsonb_array_elements(snapshot) s
       where not exists (
         select 1 from public.gare_documents d join public.gare_participations p
           on p.company_id = d.company_id and p.tender_id = d.tender_id
         where d.company_id = p_company_id and p.id = participation and d.category = 'fonte'
           and d.id = (s->>'id')::uuid and d.sha256 = s->>'sha256' and d.version = (s->>'version')::int
       )
     ) then
    raise exception 'Le fonti non corrispondono alla procedura' using errcode = 'PT409';
  end if;

  if retry_id is not null then
    select j.* into previous from public.gare_ai_jobs j
    where j.company_id = p_company_id and j.participation_id = participation and j.id = retry_id
      and j.action = v_input->>'action'
      and (j.preparation_run_id is null or j.preparation_run_id = preparation_id);
    if not found then raise exception 'Elaborazione da riprendere non trovata' using errcode = 'PT404'; end if;
    previous := gare_private.gare_ai_reconcile_job(previous);
    if previous.status not in ('done', 'error', 'interrupted', 'cancelled') then
      raise exception 'L’elaborazione non richiede una ripresa' using errcode = 'PT409';
    end if;
    copy_checkpoint := previous.status in ('error', 'interrupted', 'cancelled')
      and (previous.request_hash = requested_hash
        or (previous.preparation_run_id is null and previous.request_hash = legacy_hash))
      and v_input->>'action' = 'analizza'
      and previous.result ? 'analysis_checkpoint';
  end if;

  select j.* into job from public.gare_ai_jobs j
  where j.company_id = p_company_id and j.request_hash = requested_hash
    and j.preparation_run_id is not distinct from preparation_id and j.status in ('queued', 'running');
  if found then job := gare_private.gare_ai_reconcile_job(job); end if;
  if job.status is null or job.status = 'interrupted' then
    if not force then
      select j.* into job from public.gare_ai_jobs j
      where j.company_id = p_company_id and j.request_hash = requested_hash and j.status = 'done'
        and j.preparation_run_id is not distinct from preparation_id
      order by j.created_at desc, j.id desc limit 1;
    else job := null;
    end if;
  end if;
  if job.id is null then
    insert into public.gare_ai_jobs (
      company_id, participation_id, created_by, action, model, input, request_hash, source_snapshot,
      preparation_run_id, execution_backend, message, result, usage
    ) values (
      p_company_id, participation, p_actor_id, v_input->>'action', v_model, v_input, requested_hash, snapshot,
      preparation_id, v_backend, 'In coda per l’elaborazione locale',
      case when copy_checkpoint
        then jsonb_build_object('analysis_checkpoint', previous.result->'analysis_checkpoint') end,
      case when copy_checkpoint then previous.usage else '{}'::jsonb end
    ) returning * into job;
  end if;
  if requested_operation is not null then
    insert into gare_private.gare_ai_job_requests values(p_company_id, receipt_actor_id, requested_operation, requested_key, job.id);
  end if;
  return to_jsonb(job);
end;
$$;

create function public.gare_ai_job_status(
  p_company_id uuid, p_actor_id uuid, p_job_id uuid, p_cancel boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job public.gare_ai_jobs;
  member_role text := gare_private.gare_ai_actor(p_company_id, p_actor_id);
begin
  perform gare_private.gare_ai_lock(p_company_id);
  select j.* into job from public.gare_ai_jobs j where j.company_id = p_company_id and j.id = p_job_id;
  if not found then raise exception 'Elaborazione non trovata' using errcode = 'PT404'; end if;
  if p_cancel then
    if job.created_by is distinct from p_actor_id and member_role <> 'admin' then
      raise exception 'Non puoi annullare questa elaborazione' using errcode = 'PT403';
    end if;
    if job.status in ('queued', 'running') then
      update public.gare_ai_jobs set status = 'cancelled', message = 'Elaborazione annullata dall’utente',
        error = null, updated_at = clock_timestamp()
      where id = job.id returning * into job;
    end if;
  else
    job := gare_private.gare_ai_reconcile_job(job);
  end if;
  return to_jsonb(job);
end;
$$;

create function public.gare_ai_job_claim(
  p_company_id uuid, p_actor_id uuid, p_job_id uuid, p_token uuid, p_preparation_id uuid, p_preparation_token uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job public.gare_ai_jobs;
  slot gare_private.gare_ai_job_slot;
  member_role text := gare_private.gare_ai_actor(p_company_id, p_actor_id);
begin
  if p_token is null then raise exception 'Lease non valida' using errcode = 'PT400'; end if;
  if p_job_id is not null then
    select j.* into job from public.gare_ai_jobs j where j.company_id = p_company_id and j.id = p_job_id;
    if not found or job.preparation_run_id is distinct from p_preparation_id
       or (job.created_by is distinct from p_actor_id and (p_preparation_id is null or member_role <> 'admin')) then
      return jsonb_build_object('state', 'unavailable');
    end if;
  end if;
  perform gare_private.gare_ai_preparation_guard(
    p_company_id, p_actor_id, job.participation_id, p_preparation_id, p_preparation_token
  );
  perform gare_private.gare_ai_lock(p_company_id);

  select s.* into slot from gare_private.gare_ai_job_slot s where s.company_id = p_company_id;
  if slot.expires_at > clock_timestamp() and slot.token = p_token and slot.actor_id = p_actor_id
    and slot.job_id is not distinct from p_job_id then
    select j.* into job from public.gare_ai_jobs j where j.company_id = p_company_id and j.id = p_job_id;
    return jsonb_build_object('state', 'claimed', 'job', to_jsonb(job));
  end if;
  if p_job_id is not null then
    select j.* into job from public.gare_ai_jobs j where j.company_id = p_company_id and j.id = p_job_id;
    job := gare_private.gare_ai_reconcile_job(job);
    if job.status is distinct from 'queued' or job.execution_backend is null then return jsonb_build_object('state', 'unavailable'); end if;
    -- Only queued work with a worker still trying to claim it reserves priority over ad hoc filters.
    update public.gare_ai_jobs set updated_at = clock_timestamp()
    where id = p_job_id and updated_at < clock_timestamp() - interval '10 seconds';
  end if;
  if slot.expires_at > clock_timestamp() then return jsonb_build_object('state', 'busy'); end if;
  if p_job_id is null and exists (
    select 1 from public.gare_ai_jobs j where j.company_id = p_company_id
      and ((j.status = 'queued' and j.updated_at > clock_timestamp() - interval '30 seconds')
        or (j.status = 'running' and not j.lease_managed and j.updated_at > clock_timestamp() - interval '30 seconds'))
  ) then return jsonb_build_object('state', 'busy'); end if;
  if p_job_id is not null and exists (
    select 1 from public.gare_ai_jobs j where j.company_id = p_company_id
      and j.status = 'running' and not j.lease_managed and j.updated_at > clock_timestamp() - interval '30 seconds'
  ) then return jsonb_build_object('state', 'busy'); end if;

  insert into gare_private.gare_ai_job_slot values(
    p_company_id, p_actor_id, p_job_id, p_token, clock_timestamp() + interval '30 seconds'
  ) on conflict (company_id) do update set actor_id = excluded.actor_id, job_id = excluded.job_id,
    token = excluded.token, expires_at = excluded.expires_at;
  if p_job_id is not null then
    update public.gare_ai_jobs set status = 'running', lease_managed = true, progress = 2,
      message = 'Verifica degli originali e delle versioni', updated_at = clock_timestamp()
    where id = p_job_id returning * into job;
  end if;
  return jsonb_build_object('state', 'claimed', 'job', to_jsonb(job));
end;
$$;

-- Every job write, including the extraction cache, uses the same current fence.
-- Saving the draft and publishing its result are one transaction.
create function public.gare_ai_job_write(
  p_company_id uuid, p_actor_id uuid, p_job_id uuid, p_token uuid, p_change text, p_data jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job public.gare_ai_jobs;
  draft_id uuid;
  doc_id uuid;
  draft jsonb := p_data->'draft';
  next_status text := p_data->>'status';
  v_result jsonb := p_data->'result';
begin
  perform gare_private.gare_ai_actor(p_company_id, p_actor_id);
  perform gare_private.gare_ai_lock(p_company_id);
  if not exists (
    select 1 from gare_private.gare_ai_job_slot s
    where s.company_id = p_company_id and s.actor_id = p_actor_id and s.token = p_token
      and s.job_id is not distinct from p_job_id and s.expires_at > clock_timestamp()
  ) then return false; end if;
  -- A cancelled owner can return the slot after its local inference is aborted.
  if p_change = 'release' then
    if p_job_id is null or exists (
      select 1 from public.gare_ai_jobs j where j.company_id = p_company_id and j.id = p_job_id
        and j.status not in ('queued', 'running')
    ) then
      delete from gare_private.gare_ai_job_slot where company_id = p_company_id;
      return true;
    end if;
    return false;
  end if;
  if p_job_id is not null then
    select j.* into job from public.gare_ai_jobs j
    where j.company_id = p_company_id and j.id = p_job_id and j.status = 'running';
    if not found then return false; end if;
  end if;

  if p_change = 'heartbeat' then
    update gare_private.gare_ai_job_slot set expires_at = clock_timestamp() + interval '30 seconds'
    where company_id = p_company_id;
    update public.gare_ai_jobs set updated_at = clock_timestamp() where id = p_job_id;
  elsif p_job_id is null then
    raise exception 'Operazione lease non valida' using errcode = 'PT400';
  elsif p_change = 'progress' then
    update public.gare_ai_jobs set progress = (p_data->>'progress')::int, message = p_data->>'message',
      updated_at = clock_timestamp() where id = p_job_id;
  elsif p_change = 'checkpoint' and job.action = 'analizza' then
    update public.gare_ai_jobs set result = jsonb_build_object('analysis_checkpoint', p_data->'checkpoint'),
      usage = p_data->'usage', updated_at = clock_timestamp() where id = p_job_id;
  elsif p_change = 'reading' then
    doc_id := (p_data->>'document_id')::uuid;
    if not exists (
      select 1 from jsonb_array_elements(job.source_snapshot) source
      join public.gare_documents doc on doc.company_id = p_company_id and doc.id = (source->>'id')::uuid
      where doc.id = doc_id and doc.sha256 = source->>'sha256' and doc.sha256 = p_data->>'sha256'
    ) then
      raise exception 'Originale modificato durante la lettura' using errcode = 'PT409';
    end if;
    insert into public.gare_document_texts as reading(company_id, document_id, sha256, pages, warnings, coverage)
    values(p_company_id, doc_id, p_data->>'sha256', p_data->'pages', p_data->'warnings', p_data->'coverage')
    on conflict (document_id) do update set sha256 = excluded.sha256, pages = excluded.pages,
      warnings = excluded.warnings, coverage = excluded.coverage
    where reading.sha256 <> excluded.sha256
      or reading.coverage->>'reader_revision' is distinct from excluded.coverage->>'reader_revision'
      or reading.coverage->>'status' is distinct from 'complete'
      or reading.coverage->>'partial' is distinct from 'false'
      or (excluded.coverage->>'status' = 'complete' and excluded.coverage->>'partial' = 'false');
  elsif p_change = 'finish' then
    if (job.action = 'bozza') is distinct from (draft is not null)
       or jsonb_typeof(v_result) is distinct from 'object' then
      raise exception 'Risultato elaborazione non coerente' using errcode = 'PT400';
    end if;
    if draft is not null then
      insert into public.gare_ai_drafts (
        company_id, participation_id, job_id, title, category, body, source_snapshot, missing_fields, fact_snapshot
      ) values (
        p_company_id, job.participation_id, p_job_id, draft->>'title', job.input->>'category',
        draft->>'body', job.source_snapshot, draft->'missing_fields', draft->'facts'
      ) returning id into draft_id;
      v_result := v_result || jsonb_build_object('draft_id', draft_id);
    end if;
    update public.gare_ai_jobs set status = 'done', progress = 100,
      message = 'Elaborazione completata: revisione umana richiesta', result = v_result,
      usage = p_data->'usage', error = null, updated_at = clock_timestamp()
    where id = p_job_id;
    delete from gare_private.gare_ai_job_slot where company_id = p_company_id;
  elsif p_change = 'stop' and next_status in ('interrupted', 'error') then
    update public.gare_ai_jobs set status = next_status,
      message = case next_status when 'interrupted' then 'Elaborazione interrotta. Accedi e scegli Riprova per riprendere.'
        else 'Elaborazione non completata' end,
      usage = coalesce(p_data->'usage', usage), error = p_data->>'error', updated_at = clock_timestamp()
    where id = p_job_id;
    delete from gare_private.gare_ai_job_slot where company_id = p_company_id;
  else raise exception 'Scrittura elaborazione non valida' using errcode = 'PT400';
  end if;
  return true;
end;
$$;

revoke all on function
  gare_private.gare_ai_actor(uuid, uuid),
  gare_private.gare_ai_lock(uuid),
  gare_private.gare_ai_preparation_guard(uuid, uuid, uuid, uuid, uuid),
  gare_private.gare_ai_reconcile_job(public.gare_ai_jobs),
  gare_private.gare_ai_cancel_preparation(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function
  public.gare_ai_job_request(uuid, uuid, jsonb),
  public.gare_ai_job_status(uuid, uuid, uuid, boolean),
  public.gare_ai_job_claim(uuid, uuid, uuid, uuid, uuid, uuid),
  public.gare_ai_job_write(uuid, uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.gare_ai_job_request(uuid, uuid, jsonb),
  public.gare_ai_job_status(uuid, uuid, uuid, boolean),
  public.gare_ai_job_claim(uuid, uuid, uuid, uuid, uuid, uuid),
  public.gare_ai_job_write(uuid, uuid, uuid, uuid, text, jsonb)
  to service_role;
