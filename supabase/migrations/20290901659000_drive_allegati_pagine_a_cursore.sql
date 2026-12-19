begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
create or replace function public.drive_allegati_commesse_pagina(p_company_id uuid,p_prima_data timestamptz default null,p_dopo_id uuid default null,p_limit integer default 80)
returns table(id uuid,order_id uuid,file_name text,file_type text,file_size bigint,file_url text,created_at timestamptz,uploaded_by uuid,access_scope text,order_code text)
language plpgsql stable security invoker set search_path='' set enable_sort='off' set jit='off'
as $function$
-- Customize only the page query, not nested permission/storage helper plans.
-- EXECUTE uses bound parameters; no caller value is interpolated into SQL.
-- Both reads retain the caller's RLS; no permissions or customer rows are changed.
declare visible_ids uuid[];
begin
 if (p_prima_data is null)<>(p_dopo_id is null) then raise exception 'Incomplete document cursor' using errcode='22023';end if;
 select array_agg(v.id) into visible_ids from public.orders_visibili v where v.company_id=p_company_id and v.deleted_at is null;
 if coalesce(cardinality(visible_ids),0)=0 then return;end if;
 return query execute $page$
 select a.id,a.order_id,a.file_name,a.file_type,a.file_size::bigint,a.file_url,a.created_at,a.uploaded_by,a.access_scope,o.order_code
 from public.order_attachments a
 join lateral (select v.order_code from public.orders_visibili v where v.id=a.order_id and v.company_id=$2 and v.deleted_at is null offset 0) o on true
 where a.order_id=any($1)
 and ($3::timestamptz is null or (a.created_at <= $3 and (a.created_at < $3 or a.id > $4)))
 order by a.created_at desc,a.id
 limit least(greatest(coalesce($5,80),1),1000)
 $page$ using visible_ids,p_company_id,p_prima_data,p_dopo_id,p_limit;
end
$function$;
revoke all on function public.drive_allegati_commesse_pagina(uuid,timestamptz,uuid,integer) from public,anon;
grant execute on function public.drive_allegati_commesse_pagina(uuid,timestamptz,uuid,integer) to authenticated,service_role;
commit;
