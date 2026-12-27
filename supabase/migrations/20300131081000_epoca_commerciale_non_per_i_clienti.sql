-- Creare un cliente svuotava la pagina a tutta l'azienda. Il cliente nuovo aggiunge una riga in `user_roles` (e senza
-- portale il suo profilo nasce bloccato): i due trigger alzavano la revisione degli accessi, e il browser di ogni
-- collega la leggeva come «i permessi sono cambiati» e ricreava la pagina, cancellando i moduli aperti.
-- Un cliente che nasce non toglie accessi a nessuno, e un'anagrafica senza account non è di nessuno che sia collegato:
-- per loro la revisione non cambia. Un cliente con l'account del portale che viene bloccato o tolto la alza come prima.
-- «E basta» vuol dire: solo il ruolo customer, nessun accesso ad altre aziende, nessuna riga di permessi. Chi ha
-- anche un ruolo di lavoro, o lo riceve o lo perde, fa scattare la revisione come prima.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION private.commercial_epoch_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb;old_d jsonb;company uuid;actor uuid;affected uuid;
begin
 if TG_OP='DELETE' then d:=to_jsonb(OLD);else d:=to_jsonb(NEW);end if;
 if TG_OP='UPDATE' then old_d:=to_jsonb(OLD);end if;
 actor:=coalesce(private.commercial_uuid(d->>'user_id'),case when TG_TABLE_NAME='profiles' then private.commercial_uuid(d->>'id') else null end);
 -- Un cliente e basta che nasce, o un'anagrafica senza account: nessuno di collegato guadagna o perde un accesso.
 -- Togliere il ruolo o bloccare un cliente che entra nel portale fa invece scattare la revisione come prima.
 if TG_TABLE_SCHEMA='public' and actor is not null
    and ((TG_TABLE_NAME='user_roles' and TG_OP='INSERT' and d->>'role'='customer')
      or (not exists(select 1 from auth.users u where u.id=actor)
          and ((TG_TABLE_NAME='user_roles' and TG_OP='DELETE' and d->>'role'='customer')
            or (TG_TABLE_NAME='profiles' and TG_OP='UPDATE'
                and exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='customer')))))
    and not exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text<>'customer')
    and not exists(select 1 from public.multi_company_access m where m.user_id=actor)
    and not exists(select 1 from public.staff_permissions s where s.user_id=actor) then
  return null;
 end if;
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
end $function$;
