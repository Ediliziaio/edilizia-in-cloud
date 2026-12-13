-- Il riquadro «Da pagare» usa le uscite del quadro, senza ricostruire gli
-- incassi cliente, i crediti a misura o le rate di tutte le unità immobiliari.
-- Le formule delle uscite e i due rami autorizzativi restano quelli esistenti.
begin;
-- Espone soltanto un esito di autorizzazione, non dati finanziari; permette al
-- dispatcher invoker di mantenere il controllo fiscale interno senza concedere
-- ai client l'esecuzione di quel lettore privilegiato.
create function private.commessa_costi_lettura_ammessa(p_company uuid,p_order uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or p_company is null or p_order is null then return false;end if;
 return public.get_order_company_id(p_order) is not distinct from p_company
   and public.user_can_access_company(p_company) is true
   and public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is true
   and public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is true
   and private.office_visible_order(p_order) is true
   and private.fattura_commessa_commerciale_visibile(p_company,p_order) is true;
end $$;
revoke all on function private.commessa_costi_lettura_ammessa(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.commessa_costi_lettura_ammessa(uuid,uuid) to authenticated;

create function private.commessa_costi_metadati(p_order uuid)
returns table(id uuid,company_id uuid,iva numeric)
language sql stable security definer set search_path='' as $$
 select o.id,o.company_id,coalesce(o.vat_rate,22)::numeric
 from public.orders o
 where o.id=p_order and o.deleted_at is null
   and private.commessa_costi_lettura_ammessa(o.company_id,p_order);
$$;
revoke all on function private.commessa_costi_metadati(uuid) from public,anon,authenticated,service_role;
grant execute on function private.commessa_costi_metadati(uuid) to authenticated;

do $costi$
declare d text;prefix text;tail text;r record;target text;branches integer:=0;
begin
 d:=pg_get_functiondef('private.office_quadro_pagamenti_raw(uuid)'::regprocedure);
 if position('FUNCTION private.office_quadro_pagamenti_raw(p_order_id uuid)' in d)=0 then raise exception 'Firma quadro diversa dal previsto';end if;
 d:=replace(d,'FUNCTION private.office_quadro_pagamenti_raw(p_order_id uuid)','FUNCTION private.office_quadro_uscite_raw(p_order_id uuid)');
 prefix:=$s$  'incassi_unita',$s$;
 tail:=$s$  'uscite', coalesce($s$;
 if position(prefix in d)=0 or position(tail in d)<=position(prefix in d) then raise exception 'Sezioni del quadro non riconosciute';end if;
 d:=left(d,position(prefix in d)-1)||$s$  'rate', '[]'::jsonb, 'sal_cliente', '[]'::jsonb,
  'incassi_unita', null::jsonb, 'crediti_misura', null::jsonb,
$s$||substring(d from position(tail in d));
 -- Elimina anche i CTE degli incassi: non devono introdurre letture o
 -- privilegi su rate, SAL o documenti cliente nemmeno durante la pianificazione.
 prefix:='rate AS (';tail:='costi AS (';
 if position(prefix in d)=0 or position(tail in d)<=position(prefix in d) then raise exception 'CTE del quadro non riconosciuti';end if;
 d:=left(d,position(prefix in d)-1)||substring(d from position(tail in d));
 prefix:='SELECT id, company_id, coalesce(vat_rate, 22) AS iva FROM public.orders WHERE id = p_order_id AND deleted_at IS NULL';
 if position(prefix in d)=0 then raise exception 'Perimetro quadro non riconosciuto';end if;
 -- La tabella grezza degli ordini resta inaccessibile ai client. Ai costi
 -- servono soltanto identità, azienda e aliquota, dopo il controllo puntuale.
 d:=replace(d,prefix,'SELECT m.id,m.company_id,m.iva FROM private.commessa_costi_metadati(p_order_id) m');
 execute d;
 revoke all on function private.office_quadro_uscite_raw(uuid) from public,anon,authenticated,service_role;
 grant execute on function private.office_quadro_uscite_raw(uuid) to authenticated;
 for r in select p.proname,n.nspname,p.prosecdef,pg_get_functiondef(p.oid) definition
  from private.fattura_rpc_implementazioni('public.commessa_quadro_pagamenti(uuid)'::regprocedure) x
  join pg_proc p on p.oid=x.funzione join pg_namespace n on n.oid=p.pronamespace loop
  target:=case when r.prosecdef then 'commessa_uscite_legacy' else 'commessa_uscite_rls' end;
  d:=r.definition;
  prefix:=format('FUNCTION %I.%I(p_order_id uuid)',r.nspname,r.proname);
  if position(prefix in d)=0 or position('data:=private.office_quadro_pagamenti_raw(p_order_id);' in d)=0 then
   raise exception 'Implementazione quadro non riconosciuta: %',r.proname;
  end if;
  d:=replace(d,prefix,format('FUNCTION private.%I(p_order_id uuid)',target));
  d:=replace(d,'data:=private.office_quadro_pagamenti_raw(p_order_id);','data:=private.office_quadro_uscite_raw(p_order_id);');
  execute d;
  execute format('revoke all on function private.%I(uuid) from public,anon,authenticated,service_role',target);
  if not r.prosecdef then execute format('grant execute on function private.%I(uuid) to authenticated',target);end if;
  branches:=branches+1;
 end loop;
 if branches<>2 then raise exception 'Servono entrambi i rami del quadro: %',branches;end if;
end $costi$;

create function private.commessa_uscite_legacy_protetta(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.commercial_rpc_assert_legacy(null::uuid,array[p_order_id]);
 return private.commessa_uscite_legacy(p_order_id);
end $$;
revoke all on function private.commessa_uscite_legacy_protetta(uuid) from public,anon,authenticated,service_role;
grant execute on function private.commessa_uscite_legacy_protetta(uuid) to authenticated;

create function private.commessa_uscite_protette(p_order_id uuid)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 if private.commercial_rpc_restricted(null::uuid,array[p_order_id]) then
  if coalesce(current_setting('role',true),'')<>'authenticated' or current_user<>'authenticated' then
   raise exception 'Authenticated resource-aware reader required' using errcode='42501';
  end if;
  return private.commessa_uscite_rls(p_order_id);
 end if;
 return private.commessa_uscite_legacy_protetta(p_order_id);
end $$;
revoke all on function private.commessa_uscite_protette(uuid) from public,anon,authenticated,service_role;
grant execute on function private.commessa_uscite_protette(uuid) to authenticated;

create function public.commesse_costi_da_pagare(p_company uuid,p_ids uuid[])
returns table(order_id uuid,quadro jsonb) language plpgsql stable set search_path='' as $$
declare id uuid;
begin
 if auth.uid() is null or public.utente_bloccato() or public.user_can_access_company(p_company) is not true
   or public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is not true
   or public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is not true then
  raise exception 'Costi commesse non disponibili' using errcode='42501';
 end if;
 if cardinality(coalesce(p_ids,'{}'::uuid[]))>100 then raise exception 'Lotto costi troppo grande' using errcode='22023';end if;
 for id in select distinct x from unnest(coalesce(p_ids,'{}'::uuid[])) x where x is not null loop
  if private.commessa_costi_lettura_ammessa(p_company,id) is not true then
   raise exception 'Commessa non disponibile' using errcode='42501';
  end if;
  order_id:=id;quadro:=private.commessa_uscite_protette(id);
  if quadro is null then raise exception 'Costi commessa non disponibili' using errcode='42501';end if;
  return next;
 end loop;
end $$;
revoke all on function public.commesse_costi_da_pagare(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.commesse_costi_da_pagare(uuid,uuid[]) to authenticated;
commit;
