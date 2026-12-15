set local lock_timeout='3s';
set local statement_timeout='30s';
-- Accesso per gruppi di commesse, con cursore per id.
create index if not exists order_attachments_drive_order_id_cursor on public.order_attachments(order_id,id);
-- Operazioni reversibili solo sui file nativi. Restano le policy di aggiornamento esistenti.
alter table public.media_library_files add column if not exists trashed_at timestamptz;
grant update(name,trashed_at) on public.media_library_files to authenticated;


set local lock_timeout='3s';
-- Le autorizzazioni restano affidate alle policy esistenti.
create or replace function public.drive_storico_gruppo(p_company_id uuid,p_orders uuid[],
  p_until timestamptz,p_after_order uuid default null,p_after_id uuid default null)
returns table(id uuid,order_id uuid,file_name text,file_type text,file_size bigint,
  file_url text,created_at timestamptz,uploaded_by uuid,access_scope text,order_code text)
language plpgsql stable security invoker set search_path='' set jit=off
as $$
declare candidati uuid[];
begin
  if cardinality(p_orders)>64 or (p_after_id is null)<>(p_after_order is null) or p_until is null then
    raise exception 'Gruppo o cursore non valido' using errcode='22023';
  end if;
  select array_agg(v.id) into candidati from public.orders_visibili v
    where v.company_id=p_company_id and v.deleted_at is null and v.id=any(p_orders);
  if candidati is null then return; end if;
  return query
    select a.id,a.order_id,a.file_name::text,a.file_type::text,a.file_size::bigint,
      a.file_url::text,a.created_at,a.uploaded_by,a.access_scope::text,v.order_code::text
    from public.order_attachments a join public.orders_visibili v on v.id=a.order_id
    where a.order_id=any(candidati) and v.company_id=p_company_id and v.deleted_at is null
      and a.created_at<=p_until and (p_after_id is null or (a.order_id,a.id)>(p_after_order,p_after_id))
    order by a.order_id,a.id limit 500;
end $$;
revoke all on function public.drive_storico_gruppo(uuid,uuid[],timestamptz,uuid,uuid) from public,anon;
grant execute on function public.drive_storico_gruppo(uuid,uuid[],timestamptz,uuid,uuid) to authenticated;


-- DRIVE VECTORS

set local lock_timeout='3s';
create table public.drive_order_vectors (
  order_id uuid primary key references public.orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  source_hash text not null,
  embedding public.vector(1536) not null
);
create index drive_order_vectors_company on public.drive_order_vectors(company_id);
alter table public.drive_order_vectors enable row level security;
revoke all on public.drive_order_vectors from public,anon,authenticated;
grant select on public.drive_order_vectors to authenticated;
grant select,insert,update,delete on public.drive_order_vectors to service_role;
create policy drive_vectors_visible on public.drive_order_vectors for select to authenticated using (
  exists (select 1 from public.orders_visibili v where v.id=drive_order_vectors.order_id
    and v.company_id=drive_order_vectors.company_id and v.deleted_at is null)
);

-- Invalida nella stessa transazione, anche quando la commessa cambia azienda.
create function private.drive_vector_invalidate() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.drive_order_vectors where order_id=old.id;
  return new;
end $$;
revoke all on function private.drive_vector_invalidate() from public,anon,authenticated;
create trigger drive_vector_reset after update of order_code,description,work_description,deleted_at,company_id
on public.orders for each row when (
  (old.order_code,old.description,old.work_description,old.deleted_at,old.company_id)
  is distinct from (new.order_code,new.description,new.work_description,new.deleted_at,new.company_id)
) execute function private.drive_vector_invalidate();

create function public.drive_match_orders(p_company_id uuid,p_query_embedding public.vector,p_top_k int,p_min_similarity numeric)
returns table(entity_type text,entity_id uuid,similarity float8)
language sql stable security invoker set search_path='' as $$
  select 'order'::text,d.order_id,1-(d.embedding operator(public.<=>) p_query_embedding)
  from public.drive_order_vectors d
  where d.company_id=p_company_id and 1-(d.embedding operator(public.<=>) p_query_embedding)>=p_min_similarity
  order by 3 desc,2 limit least(50,greatest(1,p_top_k))
$$;
revoke all on function public.drive_match_orders(uuid,public.vector,int,numeric) from public,anon;
grant execute on function public.drive_match_orders(uuid,public.vector,int,numeric) to authenticated;
-- La coda è l'insieme delle commesse ancora prive di indice. Nessun offset
-- e nessuna rielaborazione delle pagine già completate.
create function public.drive_source(o public.orders) returns text language sql immutable set search_path='' as $$
  select left(trim(coalesce(o.order_code,'')||' '||coalesce(o.description,'')||' '||coalesce(o.work_description,'')),2000)
$$;
revoke all on function public.drive_source(public.orders) from public,anon,authenticated;
grant execute on function public.drive_source(public.orders) to service_role;
create function public.drive_vector_pending(p_company_id uuid) returns table(id uuid,content text,source_hash text)
language sql stable security invoker set search_path='' as $$
  select o.id,public.drive_source(o),md5(public.drive_source(o))
  from public.orders o where o.company_id=p_company_id and o.deleted_at is null
    and public.drive_source(o)<>'' and not exists(select from public.drive_order_vectors d where d.order_id=o.id)
  order by o.id limit 33
$$;
create function public.drive_vector_save(p_company_id uuid,p_rows jsonb) returns int
language plpgsql security invoker set search_path='' as $$
declare n int;
begin
  with valid as materialized (
    select o.id,r.source_hash,r.embedding from public.orders o
    join jsonb_to_recordset(p_rows) r(id uuid,source_hash text,embedding jsonb) on r.id=o.id
    where o.company_id=p_company_id and o.deleted_at is null and md5(public.drive_source(o))=r.source_hash
    order by o.id for share of o
  )
  insert into public.drive_order_vectors(order_id,company_id,source_hash,embedding)
  select id,p_company_id,source_hash,embedding::text::public.vector from valid on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.drive_vector_pending(uuid),public.drive_vector_save(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.drive_vector_pending(uuid),public.drive_vector_save(uuid,jsonb) to service_role;
