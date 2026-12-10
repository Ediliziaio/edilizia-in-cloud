-- Advisory metadata only: existing authorization and revision increments are unchanged.
-- Old/global writers leave a stale affected_revision; clients MUST compare it with
-- revision and accept ONLY the next contiguous revision for a DIFFERENT user.
set local lock_timeout='3s';
alter table public.commercial_access_revisions
 add column if not exists affected_user_id uuid,
 add column if not exists affected_revision bigint;
comment on column public.commercial_access_revisions.affected_user_id is
 'Only a staff_permissions UPDATE with unchanged user_id/company_id can be scoped. Not an authorization grant.';
comment on column public.commercial_access_revisions.affected_revision is
 'Scope is valid only when exactly equal to revision. Other revision writers intentionally invalidate it by incrementing revision.';

create or replace function private.commercial_epoch_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare d jsonb;old_d jsonb;company uuid;actor uuid;affected uuid;
begin
 if TG_OP='DELETE' then d:=to_jsonb(OLD);else d:=to_jsonb(NEW);end if;
 if TG_OP='UPDATE' then old_d:=to_jsonb(OLD);end if;
 actor:=coalesce(private.commercial_uuid(d->>'user_id'),case when TG_TABLE_NAME='profiles' then private.commercial_uuid(d->>'id') else null end);
 -- Inserts/deletes and identity/company moves retain the conservative global fence.
 if TG_TABLE_SCHEMA='public' and TG_TABLE_NAME='staff_permissions' and TG_OP='UPDATE'
    and actor is not null and private.commercial_uuid(d->>'company_id') is not null
    and d->>'user_id' is not distinct from old_d->>'user_id'
    and d->>'company_id' is not distinct from old_d->>'company_id' then
  affected:=actor;
 end if;
 for company in select distinct id from(
  select private.commercial_uuid(d->>'company_id') id
  union select private.commercial_uuid(old_d->>'company_id')
  union select p.company_id from public.profiles p where p.id=actor
  union select m.company_id from public.multi_company_access m where m.user_id=actor
 ) candidates where id is not null loop
  insert into public.commercial_access_revisions(company_id,revision,affected_user_id,affected_revision)
  select company,1,case when company=private.commercial_uuid(d->>'company_id') then affected end,
   case when affected is not null and company=private.commercial_uuid(d->>'company_id') then 1 end
  from public.companies where id=company
  on conflict(company_id) do update set
   revision=public.commercial_access_revisions.revision+1,updated_at=now(),
   affected_user_id=excluded.affected_user_id,
   affected_revision=case when excluded.affected_user_id is not null then public.commercial_access_revisions.revision+1 end;
 end loop;
 return null;
end $$;
