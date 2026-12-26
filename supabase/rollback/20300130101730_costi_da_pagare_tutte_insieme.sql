-- Ritorno di 20300130101730_costi_da_pagare_tutte_insieme: i costi da pagare tornano a leggersi una commessa per volta.
-- La definizione è quella di 20290807102500, parola per parola: l'impronta in fondo lo verifica.
-- L'indice company_costs_ripartiti_idx resta: lo usa anche private.office_quadro_uscite_raw e lo toglie il ritorno di 20300130100200.
set local lock_timeout='3s';
create or replace function public.commesse_costi_da_pagare(p_company uuid,p_ids uuid[])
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
drop function if exists private.commesse_uscite_insieme_protette(uuid,uuid[]);
drop function if exists private.commesse_uscite_insieme(uuid,uuid[]);
drop function if exists private.commesse_costi_metadati(uuid,uuid[]);
do $ritorno$
begin
  if (select md5(prosrc) from pg_proc where oid='public.commesse_costi_da_pagare(uuid,uuid[])'::regprocedure)<>'922e748479b0fdf5388c072077ad5a83' then
    raise exception 'La definizione rimessa non è quella di prima';
  end if;
end $ritorno$;
