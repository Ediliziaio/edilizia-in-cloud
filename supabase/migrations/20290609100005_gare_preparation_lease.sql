-- Preparation workers hold a short, renewable lease. A new process can only
-- take over expired work through an authenticated request for the same run.
alter table public.gare_preparation_runs add column lease_expires_at timestamptz;

create table gare_private.preparation_leases (
  run_id uuid primary key references public.gare_preparation_runs(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  token uuid not null
);

create table gare_private.preparation_requests (
  company_id uuid not null,
  actor_id uuid not null references auth.users(id),
  operation_id uuid not null,
  participation_id uuid not null,
  resume_id uuid,
  base_run_id uuid,
  force boolean not null,
  run_id uuid not null,
  primary key (company_id, actor_id, operation_id),
  foreign key (company_id, run_id) references public.gare_preparation_runs(company_id, id) on delete cascade
);
alter table gare_private.preparation_leases enable row level security;
alter table gare_private.preparation_requests enable row level security;
revoke all on gare_private.preparation_leases, gare_private.preparation_requests from public, anon, authenticated, service_role;

create function public.gare_claim_preparation(
  p_company_id uuid, p_actor_id uuid, p_participation_id uuid, p_request_hash text,
  p_reading_hash text, p_snapshot jsonb, p_force boolean, p_resume_id uuid, p_base_run_id uuid,
  p_operation_id uuid, p_token uuid, p_lease_seconds int
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_role text := gare_private.gare_ai_actor(p_company_id, p_actor_id);
  run public.gare_preparation_runs;
  replay gare_private.preparation_requests;
  acquired boolean := false;
begin
  if p_operation_id is null or p_token is null or p_force is null or p_lease_seconds is null
     or p_lease_seconds not between 5 and 120 or p_request_hash is null
     or not exists (select 1 from public.gare_participations
       where company_id = p_company_id and id = p_participation_id) then
    raise exception 'Dati della preparazione non validi' using errcode = 'PT400';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    concat('gare-preparation-operation:', p_company_id, ':', p_actor_id, ':', p_operation_id), 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    concat('gare-preparation-participation:', p_company_id, ':', p_participation_id), 0));

  select * into replay from gare_private.preparation_requests
  where company_id = p_company_id and actor_id = p_actor_id and operation_id = p_operation_id;
  if found then
    if replay.participation_id is distinct from p_participation_id or replay.force is distinct from p_force
       or replay.resume_id is distinct from p_resume_id or replay.base_run_id is distinct from p_base_run_id then
      raise exception 'Riferimento della richiesta già usato per un’altra preparazione' using errcode = 'PT409';
    end if;
    select * into run from public.gare_preparation_runs where company_id = p_company_id and id = replay.run_id;
    -- A replay inside the accepting process can recover an RPC response lost
    -- before it was able to launch. Another process may only observe this lease.
    select exists (select 1 from gare_private.preparation_leases
      where run_id = run.id and actor_id = p_actor_id and token = p_token)
      and coalesce(run.lease_expires_at > clock_timestamp(), false) into acquired;
    return jsonb_build_object('run', to_jsonb(run), 'acquired', acquired);
  end if;

  if p_resume_id is not null then
    select * into run from public.gare_preparation_runs
    where company_id = p_company_id and participation_id = p_participation_id and id = p_resume_id
    for update;
    if not found then raise exception 'Preparazione non trovata' using errcode = 'PT404'; end if;
    if run.created_by <> p_actor_id and actor_role <> 'admin' then
      raise exception 'Permesso di ripresa richiesto' using errcode = 'PT403';
    end if;
    if run.request_hash <> p_request_hash then
      raise exception 'Fonti, patrimonio o perimetro sono cambiati: avvia una nuova preparazione per conservare lo storico.' using errcode = 'PT409';
    end if;
    acquired := run.status in ('interrupted', 'error', 'cancelled')
      or (run.status in ('queued', 'running') and coalesce(run.lease_expires_at <= clock_timestamp(), true));
  else
    -- A queued/running run for this input takes precedence over historical
    -- output. Legacy rows without a lease are eligible for explicit resume.
    select * into run from public.gare_preparation_runs
    where company_id = p_company_id and participation_id = p_participation_id
      and request_hash = p_request_hash and status in ('queued', 'running')
    order by created_at desc, id desc limit 1 for update;

    if found and p_force and coalesce(run.lease_expires_at <= clock_timestamp(), true) then
      -- An explicit new analysis after expiry preserves the old checkpoint.
      if run.created_by <> p_actor_id and actor_role <> 'admin' then
        raise exception 'Permesso di sostituzione della preparazione richiesto' using errcode = 'PT403';
      end if;
      perform gare_private.gare_ai_cancel_preparation(p_company_id, run.id);
      update public.gare_preparation_runs set status = 'interrupted', lease_expires_at = null,
        message = 'Servizio interrotto. I passaggi salvati sono conservati.', revision = revision + 1, updated_at = clock_timestamp()
      where id = run.id;
      delete from gare_private.preparation_leases where run_id = run.id;
      run := null;
    end if;

    if run.id is null and (not p_force or p_base_run_id is not null) then
      select * into run from public.gare_preparation_runs
      where company_id = p_company_id and participation_id = p_participation_id
        and request_hash = p_request_hash and status in ('waiting_review', 'done')
        and (result->>'reading_hash' is null or result->>'reading_hash' = p_reading_hash)
      order by created_at desc, id desc limit 1;
      if p_force and run.id = p_base_run_id then run := null; end if;
    end if;

    if run.id is null then
      insert into public.gare_preparation_runs(company_id, participation_id, created_by, request_hash, snapshot, message)
      values (p_company_id, p_participation_id, p_actor_id, p_request_hash, p_snapshot, 'Preparazione locale in coda')
      returning * into run;
      acquired := true;
    end if;
  end if;

  if acquired then
    -- The existing partial unique index serializes this scope even for rows
    -- dating from before leases were added.
    if exists (select 1 from public.gare_preparation_runs where company_id = p_company_id
      and request_hash = p_request_hash and id <> run.id and status in ('queued', 'running')) then
      raise exception 'Esiste già una preparazione per questi originali.' using errcode = 'PT409';
    end if;
    insert into gare_private.preparation_leases(run_id, actor_id, token) values (run.id, p_actor_id, p_token)
    on conflict (run_id) do update set actor_id = excluded.actor_id, token = excluded.token;
    update public.gare_preparation_runs
    set status = 'queued', error = null,
      message = case when p_resume_id is null then message else 'Ripresa dai passaggi già salvati' end,
      revision = revision + 1, updated_at = clock_timestamp(),
      lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds)
    where id = run.id returning * into run;
  end if;

  insert into gare_private.preparation_requests(company_id, actor_id, operation_id, participation_id, resume_id, base_run_id, force, run_id)
  values (p_company_id, p_actor_id, p_operation_id, p_participation_id, p_resume_id, p_base_run_id, p_force, run.id);
  return jsonb_build_object('run', to_jsonb(run), 'acquired', acquired);
end;
$$;

create function public.gare_write_preparation(
  p_company_id uuid, p_actor_id uuid, p_run_id uuid, p_token uuid, p_lease_seconds int, p_patch jsonb
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  run public.gare_preparation_runs;
  next_status text;
begin
  perform gare_private.gare_ai_actor(p_company_id, p_actor_id);
  if p_lease_seconds is null or p_lease_seconds not between 5 and 120 then return false; end if;
  select * into run from public.gare_preparation_runs
  where company_id = p_company_id and id = p_run_id for update;
  if not found or run.status not in ('queued', 'running') or run.lease_expires_at is null
    or run.lease_expires_at <= clock_timestamp() or not exists (
      select 1 from gare_private.preparation_leases where run_id = run.id and actor_id = p_actor_id and token = p_token
    ) then return false; end if;

  if p_patch is null then
    update public.gare_preparation_runs set lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds)
    where id = run.id;
    return true;
  end if;

  next_status := coalesce(p_patch->>'status', run.status);
  if next_status not in ('queued', 'running', 'waiting_review', 'interrupted', 'error') then
    raise exception 'Stato della preparazione non valido' using errcode = 'PT400';
  end if;
  update public.gare_preparation_runs
  set status = next_status,
    progress = greatest(run.progress, coalesce((p_patch->>'progress')::int, run.progress)),
    message = coalesce(p_patch->>'message', run.message),
    error = case when p_patch ? 'error' then p_patch->>'error' else run.error end,
    steps = coalesce(p_patch->'steps', run.steps), result = coalesce(p_patch->'result', run.result),
    revision = run.revision + 1, updated_at = clock_timestamp(),
    lease_expires_at = case when next_status in ('queued', 'running')
      then clock_timestamp() + make_interval(secs => p_lease_seconds) else null end
  where id = run.id;
  if next_status not in ('queued', 'running') then
    delete from gare_private.preparation_leases where run_id = run.id;
  end if;
  return true;
end;
$$;

create function public.gare_cancel_preparation(p_company_id uuid, p_actor_id uuid, p_run_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_role text := gare_private.gare_ai_actor(p_company_id, p_actor_id);
  run public.gare_preparation_runs;
begin
  select * into run from public.gare_preparation_runs
  where company_id = p_company_id and id = p_run_id for update;
  if not found then raise exception 'Preparazione non trovata' using errcode = 'PT404'; end if;
  if run.created_by <> p_actor_id and actor_role <> 'admin' then
    raise exception 'Permesso di interruzione richiesto' using errcode = 'PT403';
  end if;
  if run.status in ('queued', 'running') then
    perform gare_private.gare_ai_cancel_preparation(p_company_id, p_run_id);
    update public.gare_preparation_runs
    set status = 'cancelled', lease_expires_at = null, error = null,
      message = 'Preparazione annullata. I passaggi salvati sono conservati.',
      revision = revision + 1, updated_at = clock_timestamp()
    where id = run.id returning * into run;
    delete from gare_private.preparation_leases where run_id = run.id;
  end if;
  return jsonb_build_object('cancelled', run.status = 'cancelled', 'status', run.status);
end;
$$;

create or replace function gare_private.gare_ai_preparation_guard(
  p_company_id uuid, p_actor_id uuid, p_participation_id uuid, p_run_id uuid, p_run_token uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  run public.gare_preparation_runs;
begin
  if p_run_id is null and p_run_token is null then return; end if;
  select * into run from public.gare_preparation_runs
  where id = p_run_id and company_id = p_company_id and participation_id = p_participation_id for share;
  if not found or run.status not in ('queued', 'running') or run.lease_expires_at is null
    or run.lease_expires_at <= clock_timestamp() or not exists (
      select 1 from gare_private.preparation_leases where run_id = run.id and actor_id = p_actor_id and token = p_run_token
    ) then
    raise exception 'La preparazione non è più in carico a questo servizio' using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.gare_claim_preparation(uuid, uuid, uuid, text, text, jsonb, boolean, uuid, uuid, uuid, uuid, int),
  public.gare_write_preparation(uuid, uuid, uuid, uuid, int, jsonb), public.gare_cancel_preparation(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.gare_claim_preparation(uuid, uuid, uuid, text, text, jsonb, boolean, uuid, uuid, uuid, uuid, int),
  public.gare_write_preparation(uuid, uuid, uuid, uuid, int, jsonb), public.gare_cancel_preparation(uuid, uuid, uuid)
  to service_role;
revoke all on function gare_private.gare_ai_preparation_guard(uuid, uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- Company extraction is a synchronous request with its own scope. Expiry is
-- reconciled only when a user requests that same file again.
alter table public.gare_asset_extractions add column lease_expires_at timestamptz;

create function public.gare_claim_asset_extraction(
  p_company_id uuid, p_actor_id uuid, p_source_id uuid, p_source_sha256 text, p_request_hash text,
  p_force boolean, p_lease_seconds int
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  extraction public.gare_asset_extractions;
begin
  perform gare_private.gare_ai_actor(p_company_id, p_actor_id);
  if p_lease_seconds is null or p_lease_seconds not between 5 and 120 or p_request_hash is null or p_force is null then
    raise exception 'Dati di estrazione non validi' using errcode = 'PT400';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    concat('gare-asset-extraction:', p_company_id, ':', p_source_id), 0));

  if not p_force then
    select * into extraction from public.gare_asset_extractions
    where company_id = p_company_id and source_file_id = p_source_id
      and source_sha256 = p_source_sha256 and request_hash = p_request_hash and status = 'done'
    order by created_at desc, id desc limit 1;
    if found then return jsonb_build_object('row', to_jsonb(extraction), 'acquired', false); end if;
  end if;
  update public.gare_asset_extractions
  set status = 'interrupted', error = 'Lettura interrotta. I risultati completati sono conservati.',
    lease_expires_at = null, updated_at = clock_timestamp()
  where company_id = p_company_id and source_file_id = p_source_id and request_hash = p_request_hash
    and status = 'running' and coalesce(lease_expires_at <= clock_timestamp(), true);
  if exists (select 1 from public.gare_asset_extractions
    where company_id = p_company_id and source_file_id = p_source_id and request_hash = p_request_hash and status = 'running') then
    raise exception 'La lettura di questa prova è ancora in corso' using errcode = 'PT409';
  end if;
  insert into public.gare_asset_extractions(company_id, source_file_id, source_sha256, created_by, request_hash, status, lease_expires_at)
  values(p_company_id, p_source_id, p_source_sha256, p_actor_id, p_request_hash, 'running',
    clock_timestamp() + make_interval(secs => p_lease_seconds)) returning * into extraction;
  return jsonb_build_object('row', to_jsonb(extraction), 'acquired', true);
end;
$$;

create function public.gare_write_asset_extraction(
  p_company_id uuid, p_actor_id uuid, p_extraction_id uuid, p_lease_seconds int, p_patch jsonb
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  extraction public.gare_asset_extractions;
  reading jsonb := p_patch->'reading';
  next_status text := case when p_patch is null then 'running' else p_patch->>'status' end;
begin
  perform gare_private.gare_ai_actor(p_company_id, p_actor_id);
  if p_lease_seconds is null or p_lease_seconds not between 5 and 120 then return false; end if;
  select * into extraction from public.gare_asset_extractions
  where company_id = p_company_id and id = p_extraction_id and created_by = p_actor_id for update;
  if not found or extraction.status <> 'running' or extraction.lease_expires_at is null
     or extraction.lease_expires_at <= clock_timestamp() then return false; end if;

  if reading is not null then
    if reading->>'company_id' is distinct from p_company_id::text
       or reading->>'document_id' is distinct from extraction.source_file_id::text
       or reading->>'sha256' is distinct from extraction.source_sha256
       or jsonb_typeof(reading->'pages') is distinct from 'array'
       or jsonb_typeof(reading->'warnings') is distinct from 'array'
       or jsonb_typeof(reading->'coverage') is distinct from 'object' then
      raise exception 'Lettura aziendale non coerente con l’originale' using errcode = 'PT409';
    end if;
    insert into public.gare_company_document_texts as saved(company_id, document_id, sha256, pages, warnings, coverage)
    values (p_company_id, extraction.source_file_id, extraction.source_sha256,
      reading->'pages', reading->'warnings', reading->'coverage')
    on conflict (document_id) do update set sha256 = excluded.sha256, pages = excluded.pages,
      warnings = excluded.warnings, coverage = excluded.coverage
    where saved.company_id = p_company_id and (saved.sha256 is distinct from excluded.sha256
      or saved.coverage->>'status' is distinct from 'complete' or saved.coverage->>'partial' = 'true'
      or (excluded.coverage->>'status' = 'complete' and excluded.coverage->>'partial' = 'false'));
    return true;
  end if;

  if next_status is null or next_status not in ('running', 'done', 'error', 'interrupted') then return false; end if;
  update public.gare_asset_extractions
  set status = next_status, result = coalesce(p_patch->'result', result), error = p_patch->>'error',
    lease_expires_at = case when next_status = 'running'
      then clock_timestamp() + make_interval(secs => p_lease_seconds) else null end,
    updated_at = clock_timestamp()
  where id = extraction.id;
  return true;
end;
$$;

revoke all on function public.gare_claim_asset_extraction(uuid, uuid, uuid, text, text, boolean, int),
  public.gare_write_asset_extraction(uuid, uuid, uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.gare_claim_asset_extraction(uuid, uuid, uuid, text, text, boolean, int),
  public.gare_write_asset_extraction(uuid, uuid, uuid, int, jsonb) to service_role;
