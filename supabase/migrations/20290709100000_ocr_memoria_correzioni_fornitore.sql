-- Correzioni OCR esplicitamente confermate. Niente quantità, prezzi, date o dati fiscali.
create table public.ocr_correzioni_fornitore (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  campo text not null check (campo in ('codice_articolo', 'descrizione', 'unita_misura')),
  originale text not null check (length(btrim(originale)) between 1 and 500),
  chiave text generated always as (lower(regexp_replace(btrim(originale), '[[:space:]]+', ' ', 'g'))) stored,
  corretto text not null check (length(btrim(corretto)) between 1 and 500),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique(company_id, supplier_id, campo, chiave),
  check (campo = 'descrizione' or (length(originale) <= 120 and length(corretto) <= 120))
);
alter table public.ocr_correzioni_fornitore enable row level security;
revoke all on public.ocr_correzioni_fornitore from public, anon;
grant select, insert, update, delete on public.ocr_correzioni_fornitore to authenticated;
grant all on public.ocr_correzioni_fornitore to service_role;

-- Invoker: anche gli accessi diretti alla tabella passano dalle stesse regole.
create policy ocr_correzioni_legge on public.ocr_correzioni_fornitore for select to authenticated
using (
  (select auth.uid()) is not null and not (select public.utente_bloccato())
  and not (select public.utente_e_cliente_esterno())
  and public.user_can_access_company(company_id)
  and (company_id = any(public.aziende_con_permesso('can_manage_purchasing'))
       or public.puo_registrare_costi(company_id) or public.e_super_admin_dentro(company_id))
  and exists(select 1 from public.suppliers s where s.id = supplier_id and s.company_id = ocr_correzioni_fornitore.company_id)
);
create policy ocr_correzioni_scrive on public.ocr_correzioni_fornitore for all to authenticated
using (
  (select auth.uid()) is not null and not (select public.utente_bloccato())
  and not (select public.utente_e_cliente_esterno())
  and public.user_can_access_company(company_id) and not public.utente_sola_lettura(company_id)
  and (company_id = any(public.aziende_con_permesso('can_manage_purchasing'))
       or public.puo_registrare_costi(company_id) or public.e_super_admin_dentro(company_id))
  and exists(select 1 from public.suppliers s where s.id = supplier_id and s.company_id = ocr_correzioni_fornitore.company_id)
)
with check (
  (select auth.uid()) is not null and not (select public.utente_bloccato())
  and not (select public.utente_e_cliente_esterno())
  and public.user_can_access_company(company_id) and not public.utente_sola_lettura(company_id)
  and (company_id = any(public.aziende_con_permesso('can_manage_purchasing'))
       or public.puo_registrare_costi(company_id) or public.e_super_admin_dentro(company_id))
  and created_by = (select auth.uid())
  and exists(select 1 from public.suppliers s where s.id = supplier_id and s.company_id = ocr_correzioni_fornitore.company_id)
);

create function public.ocr_correzioni_elenca(p_company uuid, p_supplier uuid, p_da integer default 0)
returns setof public.ocr_correzioni_fornitore language sql stable security invoker set search_path = '' as $$
  select * from public.ocr_correzioni_fornitore
  where company_id = p_company and supplier_id = p_supplier
  order by campo, chiave, id limit 250 offset greatest(0,p_da)
$$;
create function public.ocr_correzione_salva(p_company uuid, p_supplier uuid, p_campo text, p_originale text, p_corretto text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare risultato uuid;
begin
  if auth.uid() is null then raise exception 'Accedi per ricordare una correzione' using errcode='42501'; end if;
  if p_campo not in ('codice_articolo','descrizione','unita_misura') then
    raise exception 'Questo dato deve essere letto dal documento, non dalla memoria' using errcode='22023';
  end if;
  insert into public.ocr_correzioni_fornitore(company_id,supplier_id,campo,originale,corretto,created_by)
  values(p_company,p_supplier,p_campo,btrim(p_originale),btrim(p_corretto),auth.uid())
  on conflict(company_id,supplier_id,campo,chiave) do update
    set originale=excluded.originale,corretto=excluded.corretto,created_by=excluded.created_by,created_at=now()
  returning id into risultato;
  return risultato;
end $$;
create function public.ocr_correzione_togli(p_company uuid, p_supplier uuid, p_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare righe integer;
begin
  delete from public.ocr_correzioni_fornitore where id=p_id and company_id=p_company and supplier_id=p_supplier;
  get diagnostics righe = row_count;
  return righe > 0;
end $$;
revoke all on function public.ocr_correzioni_elenca(uuid,uuid,integer) from public,anon;
revoke all on function public.ocr_correzione_salva(uuid,uuid,text,text,text) from public,anon;
revoke all on function public.ocr_correzione_togli(uuid,uuid,uuid) from public,anon;
grant execute on function public.ocr_correzioni_elenca(uuid,uuid,integer) to authenticated;
grant execute on function public.ocr_correzione_salva(uuid,uuid,text,text,text) to authenticated;
grant execute on function public.ocr_correzione_togli(uuid,uuid,uuid) to authenticated;
