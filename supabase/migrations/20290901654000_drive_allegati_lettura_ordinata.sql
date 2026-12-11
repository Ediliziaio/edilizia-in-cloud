begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
create index if not exists order_attachments_drive_recenti on public.order_attachments(created_at desc,id);
create or replace function public.drive_allegati_commesse(p_company_id uuid,p_offset integer default 0,p_limit integer default 80)
returns table(id uuid,order_id uuid,file_name text,file_type text,file_size bigint,file_url text,created_at timestamptz,uploaded_by uuid,access_scope text,order_code text)
language plpgsql stable security invoker set search_path='' set plan_cache_mode='force_custom_plan'
as $function$
-- Plan against the actual authorized order set, not a generic ten-element estimate.
-- Both reads retain the caller's RLS; no permissions or customer rows are changed.
declare visible_ids uuid[];
begin
 select array_agg(v.id) into visible_ids from public.orders_visibili v where v.company_id=p_company_id and v.deleted_at is null;
 if coalesce(cardinality(visible_ids),0)=0 then return;end if;
 return query
 select a.id,a.order_id,a.file_name,a.file_type,a.file_size::bigint,a.file_url,a.created_at,a.uploaded_by,a.access_scope,o.order_code
 from public.order_attachments a
 join lateral (select v.order_code from public.orders_visibili v where v.id=a.order_id and v.company_id=p_company_id and v.deleted_at is null offset 0) o on true
 where a.order_id=any(visible_ids)
 order by a.created_at desc,a.id
 limit least(greatest(coalesce(p_limit,80),1),1000) offset greatest(coalesce(p_offset,0),0);
end
$function$;
revoke all on function public.drive_allegati_commesse(uuid,integer,integer) from public,anon;
grant execute on function public.drive_allegati_commesse(uuid,integer,integer) to authenticated,service_role;
commit;
