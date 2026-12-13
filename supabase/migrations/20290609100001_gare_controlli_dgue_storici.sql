-- A historical DGUE Request in an offer envelope cannot qualify for handoff.
-- The document status stays outside this predicate because the update guard
-- asks for a qualifying check before moving the draft into review.
create or replace function public.gare_review_current(did uuid)
returns boolean
language sql stable security invoker set search_path = ''
as $$
 select public.gare_subject_current(did) and exists (
  select 1
  from public.gare_review_checks c
  join public.gare_documents d on d.id = c.document_id and d.company_id = c.company_id
  where d.id = did
    and c.document_sha256 = d.sha256
    and d.category not in ('fonte', 'ricevuta')
    and c.report #>> '{detail,kind}' is distinct from 'Request'
    and c.purpose = 'handoff'
    and c.validator_revision = 1
    and c.reviewable
    and c.preview_confirmed
    and c.declarations_confirmed
    and c.status <> 'blocked'
    and (c.status = 'passed' or c.scope_ack)
    and gare_private.review_snapshot_current(d.id, c.dependency_snapshot)
 )
$$;

-- A new validation that explicitly reports the blocked Request remains current.
-- Request originals remain eligible for normal validation under category fonte.
create or replace function public.gare_review_check_current(cid uuid)
returns boolean
language sql stable security invoker set search_path = ''
as $$
 select exists (
  select 1
  from public.gare_review_checks c
  join public.gare_documents d on d.id = c.document_id and d.company_id = c.company_id
  where c.id = cid
    and c.document_sha256 = d.sha256
    and c.validator_revision = 1
    and (
      d.category = 'fonte'
      or c.report #>> '{detail,kind}' is distinct from 'Request'
      or c.report->'blockers' @> '[{"code":"DGUE_REQUEST_AS_OFFER"}]'::jsonb
    )
    and gare_private.review_snapshot_current(d.id, c.dependency_snapshot)
    and public.gare_subject_current(d.id)
 )
$$;
