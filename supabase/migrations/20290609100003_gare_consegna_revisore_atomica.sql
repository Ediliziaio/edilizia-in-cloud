-- Keep the technical check, the status change and the audit event in one commit.
-- Older checks have no handoff revision and remain available as history.
alter table public.gare_review_checks
  add column handoff_revision int,
  add constraint gare_review_handoff_revision_valid check (
    handoff_revision is null or (purpose = 'handoff' and handoff_revision > 0)
  );

create unique index gare_review_handoff_one_per_revision
  on public.gare_review_checks(company_id, document_id, handoff_revision)
  where handoff_revision is not null;

create function public.gare_publish_review_handoff(
  p_company_id uuid,
  p_actor_id uuid,
  p_document_id uuid,
  p_expected_revision int,
  p_request_hash text,
  p_review jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  doc public.gare_documents;
  saved public.gare_review_checks;
begin
  if p_company_id is distinct from 'd2000000-0000-4000-a000-000000000002'::uuid or p_actor_id is null then
    raise exception 'Permesso di consegna richiesto' using errcode = 'PT403';
  end if;

  -- The worker supplies the verified session user. The gate and the existing
  -- triggers evaluate that user for this RPC transaction, including the audit.
  perform pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
  perform pg_catalog.set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_actor_id::text, 'role', 'authenticated', 'is_anonymous', false
  )::text, true);
  if coalesce(public.gare_pilot_role(p_company_id), '') not in ('admin', 'editor') then
    raise exception 'Permesso di consegna richiesto' using errcode = 'PT403';
  end if;
  if p_expected_revision is null or p_expected_revision < 1
     or p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Ricarica il documento prima di consegnarlo' using errcode = 'PT409';
  end if;

  select * into doc
  from public.gare_documents
  where id = p_document_id and company_id = p_company_id
  for update;
  if not found or doc.participation_id is null or doc.category in ('fonte', 'ricevuta') then
    raise exception 'La consegna richiede una bozza di offerta' using errcode = 'PT403';
  end if;

  if doc.revision <> p_expected_revision then
    if doc.revision - 1 = p_expected_revision and doc.status = 'in_verifica' then
      select * into saved
      from public.gare_review_checks
      where company_id = p_company_id and document_id = p_document_id
        and handoff_revision = p_expected_revision and created_by = p_actor_id
        and request_hash = p_request_hash;
      if found and public.gare_review_check_current(saved.id) then
        return jsonb_build_object('check', to_jsonb(saved), 'report', saved.report, 'document', to_jsonb(doc));
      end if;
    end if;
    raise exception 'Il documento è cambiato: ricarica i dati' using errcode = 'PT409';
  end if;

  -- A recovery call supplies no candidate. It can only return an already
  -- committed result, even if the original transaction never reached the DB.
  if p_review is null then return null; end if;
  if p_review->>'preview_confirmed' is distinct from 'true'
     or p_review->>'declarations_confirmed' is distinct from 'true'
     or length(trim(coalesce(p_review->>'note', ''))) not between 10 and 2000
     or p_review #>> '{report,reviewable}' is distinct from 'true'
     or coalesce(p_review #>> '{report,status}', '') not in ('passed', 'attention')
     or (p_review #>> '{report,status}' = 'attention' and p_review->>'scope_ack' is distinct from 'true')
     or p_review #>> '{report,detail,kind}' = 'Request'
     or p_review #>> '{report,document_id}' is distinct from doc.id::text
     or p_review #>> '{report,document_sha256}' is distinct from doc.sha256 then
    raise exception 'Completa i controlli e le conferme prima di consegnare';
  end if;

  insert into public.gare_review_checks (
    company_id, document_id, document_sha256, created_by, purpose, handoff_revision,
    validator_revision, status, reviewable, dependency_snapshot, request_hash, report,
    preview_confirmed, declarations_confirmed, scope_ack, note
  ) values (
    p_company_id, doc.id, doc.sha256, p_actor_id, 'handoff', p_expected_revision,
    (p_review #>> '{report,validator_revision}')::int, p_review #>> '{report,status}', true,
    p_review->'dependency_snapshot', p_request_hash, p_review->'report', true, true,
    coalesce((p_review->>'scope_ack')::boolean, false), p_review->>'note'
  ) returning * into saved;

  if not public.gare_review_check_current(saved.id) then
    raise exception 'Dati o fonti cambiati durante il controllo: ripeti la verifica' using errcode = 'PT409';
  end if;

  update public.gare_documents set status = 'in_verifica'
  where id = p_document_id and company_id = p_company_id and revision = p_expected_revision
  returning * into doc;
  if not found then
    raise exception 'Il documento è cambiato: ricarica i dati' using errcode = 'PT409';
  end if;

  insert into public.gare_audit(company_id, actor, entity_type, entity_id, action, details)
  values (p_company_id, p_actor_id, 'gare_review_checks', saved.id::text, 'INSERT', jsonb_build_object(
    'source_document_id', doc.id, 'scope', 'Consegna alla revisione, nessuna approvazione',
    'after', jsonb_build_object('document_id', doc.id, 'purpose', saved.purpose, 'status', saved.status)
  ));

  return jsonb_build_object('check', to_jsonb(saved), 'report', saved.report, 'document', to_jsonb(doc));
end;
$$;

revoke all on function public.gare_publish_review_handoff(uuid, uuid, uuid, int, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.gare_publish_review_handoff(uuid, uuid, uuid, int, text, jsonb)
  to service_role;
