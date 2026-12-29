set local lock_timeout='3s';
set local statement_timeout='30s';
-- Un codice esterno identifica un solo articolo per fornitore e azienda.
-- La FK semplice permette alla fusione di trasferire i codici con i movimenti.
create table if not exists public.warehouse_supplier_codes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  stock_id uuid not null references public.warehouse_stock(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  code text not null check (length(code) between 1 and 100 and code = btrim(code) and code ~ '[^[:space:]]')
);
create unique index if not exists warehouse_supplier_codes_lookup
  on public.warehouse_supplier_codes(company_id,supplier_id,lower(code));
create index if not exists warehouse_supplier_codes_stock on public.warehouse_supplier_codes(stock_id);
alter table public.warehouse_supplier_codes enable row level security;
revoke all on public.warehouse_supplier_codes from public, anon, authenticated;
grant select,insert,delete on public.warehouse_supplier_codes to authenticated;
drop policy if exists codici_lettura on public.warehouse_supplier_codes;
create policy codici_lettura on public.warehouse_supplier_codes for select to authenticated using (
  exists (select 1 from public.warehouse_stock s where s.id=warehouse_supplier_codes.stock_id and s.company_id=warehouse_supplier_codes.company_id)
  and (public.has_permission_for_company(auth.uid(),'can_view_warehouse',company_id)
    or public.has_permission_for_company(auth.uid(),'can_edit_warehouse',company_id)
    or public.e_super_admin_dentro(company_id))
);
drop policy if exists codici_aggiunta on public.warehouse_supplier_codes;
create policy codici_aggiunta on public.warehouse_supplier_codes for insert to authenticated with check (
  (public.has_permission_for_company(auth.uid(),'can_edit_warehouse',company_id) or public.e_super_admin_dentro(company_id))
  and exists (select 1 from public.warehouse_stock s where s.id=warehouse_supplier_codes.stock_id and s.company_id=warehouse_supplier_codes.company_id)
  and exists (select 1 from public.suppliers f where f.id=warehouse_supplier_codes.supplier_id and f.company_id=warehouse_supplier_codes.company_id)
);
drop policy if exists codici_rimozione on public.warehouse_supplier_codes;
create policy codici_rimozione on public.warehouse_supplier_codes for delete to authenticated using (
  public.has_permission_for_company(auth.uid(),'can_edit_warehouse',company_id) or public.e_super_admin_dentro(company_id)
);

-- Collegare e scollegare sono modifiche della scheda, anche durante una fusione.
create or replace function private.verifica_modifica_codici_fornitore() returns trigger
language plpgsql security definer set search_path='' as $$
declare azienda uuid := coalesce(new.company_id,old.company_id);
begin
  if pg_trigger_depth() > 1 then return coalesce(new,old); end if;
  perform private.authorization_magazzino_assert(azienda,'can_view_warehouse.6');
  perform private.authorization_articoli_assert(azienda,2);
  return coalesce(new,old);
end $$;
revoke all on function private.verifica_modifica_codici_fornitore() from public,anon,authenticated;
drop trigger if exists verifica_modifica_codici_fornitore on public.warehouse_supplier_codes;
create trigger verifica_modifica_codici_fornitore before insert or update or delete
  on public.warehouse_supplier_codes for each row execute function private.verifica_modifica_codici_fornitore();

-- Un codice interno diverso si può conservare come codice fornitore solo
-- dopo associazione esplicita. La riga resta bloccata fino a fine fusione.
do $patch$
declare
  f regprocedure := 'public.magazzino_unisci_articoli(uuid,uuid[])'::regprocedure;
  originale text := pg_get_functiondef(f);
  prima text := $a$a.internal_code is distinct from t.internal_code)$a$;
  dopo text := $b$a.internal_code is distinct from t.internal_code
        and not exists (select 1 from public.warehouse_supplier_codes c
          where c.company_id=t.company_id and c.stock_id in (a.id,t.id)
            and c.supplier_id=a.supplier_id and c.code=btrim(a.internal_code) for update))$b$;
begin
  if position(dopo in originale)>0 then return; end if;
  if array_length(string_to_array(originale,prima),1) is distinct from 2 then
    raise exception 'Verificare la versione della fusione articoli';
  end if;
  execute replace(originale,prima,dopo);
end $patch$;
