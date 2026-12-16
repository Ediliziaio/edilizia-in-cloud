-- Aggiornamento atomico. Mantiene RLS, vincoli e trigger delle singole operazioni.
create or replace function public.admin_feature_batch_v1(p_company uuid,p_action text,p_reason text,p_items jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
 actor uuid := auth.uid();
 item jsonb;
 k text;
 previous public.company_feature_overrides%rowtype;
 saved public.company_feature_overrides%rowtype;
 n integer := 0;
begin
 if actor is null or public.has_role(actor,'super_admin'::public.app_role) is not true then
  raise exception 'Accesso negato';
 end if;
 if p_company is null or p_action is null or p_action not in ('enable','disable','trial','reset')
 or coalesce(length(trim(p_reason)),0) not between 1 and 500
 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then
  raise exception 'Richiesta non valida';
 end if;
 if (select count(distinct value->>'key') from jsonb_array_elements(p_items))<>jsonb_array_length(p_items) then
  raise exception 'Selezione non valida';
 end if;
 for item in select value from jsonb_array_elements(p_items) order by value->>'key' loop
  k:=item->>'key';
  if k in ('white_label','modulo_cappotto_attivo','modulo_pompe_calore_attivo')
   or not exists(select 1 from public.platform_feature_flags where key=k) then
   raise exception 'Funzionalità non modificabile';
  end if;
  select * into previous from public.company_feature_overrides where company_id=p_company and feature_key=k for update;
  if previous.id is distinct from (item->>'id')::uuid or previous.updated_at is distinct from (item->>'updated')::timestamptz then
   raise exception 'Configurazione cambiata. Aggiorna la selezione.';
  end if;
  if p_action='reset' then
   if previous.id is null then raise exception 'Nessuna personalizzazione da ripristinare per %',k; end if;
   delete from public.company_feature_overrides where company_id=p_company and id=previous.id;
  elsif previous.id is null then
   insert into public.company_feature_overrides(company_id,feature_key,is_enabled,access_level,expires_at,override_reason,override_by,set_by,set_by_email,updated_at)
   values(p_company,k,p_action<>'disable',(case when p_action='disable' then 'disabled' else 'enabled' end)::public.feature_access_level,
    case when p_action='trial' then now()+interval '30 days' end,p_reason,actor,actor,auth.jwt()->>'email',now())
   returning * into saved;
  else
   if p_action='trial' then raise exception 'Esiste già una personalizzazione'; end if;
   update public.company_feature_overrides set is_enabled=p_action='enable',
    access_level=(case when p_action='enable' then 'enabled' else 'disabled' end)::public.feature_access_level,
    expires_at=null,override_reason=p_reason,override_by=actor,set_by=actor,set_by_email=auth.jwt()->>'email',updated_at=now()
    where company_id=p_company and id=previous.id returning * into saved;
  end if;
  if not found then raise exception 'Modifica non consentita'; end if;
  insert into public.company_flag_audit_log(company_id,changed_by,field_name,old_value,new_value,reason)
  values(p_company,actor,'feature_overrides',
    case when previous.id is not null then jsonb_build_object('feature_key',k,'is_enabled',previous.is_enabled,'access_level',previous.access_level,'limit_value',previous.limit_value,'price_override',previous.price_override,'expires_at',previous.expires_at) end,
    case when p_action<>'reset' then jsonb_build_object('feature_key',k,'is_enabled',saved.is_enabled,'access_level',saved.access_level,'limit_value',saved.limit_value,'price_override',saved.price_override,'expires_at',saved.expires_at) end,p_reason);
  n:=n+1;
 end loop;
 return n;
end;
$$;
revoke all on function public.admin_feature_batch_v1(uuid,text,text,jsonb) from public,anon;
grant execute on function public.admin_feature_batch_v1(uuid,text,text,jsonb) to authenticated;
