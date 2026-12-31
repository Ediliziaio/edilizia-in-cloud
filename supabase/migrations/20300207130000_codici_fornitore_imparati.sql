-- Magazzino, fase 1: il codice del fornitore si impara dalla conferma della bolla.
-- Prima chi abbinava a mano una riga a un articolo doveva rifarlo a ogni bolla: il
-- collegamento esisteva (20300201191000) ma si scriveva solo dalla scheda dell'articolo.
--
-- Si aggancia a ddt_consegne e non a ddt_conferma_consegna, che ha due corpi gemelli
-- (commercial_raw_* e commercial_rls_*): così vale per ogni strada che registra una consegna.
-- Non tocca giacenze, movimenti né costi.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter table public.warehouse_supplier_codes
  add column if not exists origine text not null default 'manuale',
  add column if not exists attivo boolean not null default true,
  add column if not exists created_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'warehouse_supplier_codes_origine_check'
                   and conrelid = 'public.warehouse_supplier_codes'::regclass) then
    alter table public.warehouse_supplier_codes add constraint warehouse_supplier_codes_origine_check
      check (origine in ('manuale', 'bolla'));
  end if;
end $$;
comment on column public.warehouse_supplier_codes.origine is 'manuale = scritto nella scheda articolo; bolla = imparato da una consegna confermata';
comment on column public.warehouse_supplier_codes.attivo is 'false = non riconosce più le bolle e non viene reimparato; resta come storia';

-- Dal browser si cambia solo lo stato, non l'articolo né il codice.
grant update (attivo) on public.warehouse_supplier_codes to authenticated;
drop policy if exists codici_sospensione on public.warehouse_supplier_codes;
create policy codici_sospensione on public.warehouse_supplier_codes for update to authenticated
  using (public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', company_id) or public.e_super_admin_dentro(company_id))
  with check (public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', company_id) or public.e_super_admin_dentro(company_id));

create or replace view public.ddt_codici_fornitore with (security_invoker = true) as
select r.id, r.company_id, r.ddt_ricezione_id, d.supplier_id, r.codice_articolo, c.stock_id
from public.ddt_righe r
join public.ddt_ricezione d on d.id = r.ddt_ricezione_id and d.company_id = r.company_id
join public.warehouse_supplier_codes c on c.company_id = d.company_id
  and c.supplier_id = d.supplier_id and lower(c.code) = lower(btrim(r.codice_articolo))
where d.supplier_id is not null and nullif(btrim(r.codice_articolo), '') is not null and c.attivo;

create or replace function private.impara_codice_fornitore() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Solo merce entrata in magazzino: resi, servizi e consegne in cantiere non insegnano.
  if new.tipo <> 'ingresso' or new.destinazione <> 'magazzino' or new.stock_item_id is null then return null; end if;
  begin
    insert into public.warehouse_supplier_codes (company_id, stock_id, supplier_id, code, origine)
    select new.company_id, new.stock_item_id, d.supplier_id, btrim(r.codice_articolo), 'bolla'
      from public.ddt_righe r
      join public.ddt_ricezione d on d.id = r.ddt_ricezione_id and d.company_id = r.company_id
      join public.suppliers f on f.id = d.supplier_id and f.company_id = new.company_id
      join public.warehouse_stock s on s.id = new.stock_item_id and s.company_id = new.company_id
     where r.id = new.riga_id and r.company_id = new.company_id
       and length(btrim(r.codice_articolo)) between 1 and 100 and btrim(r.codice_articolo) ~ '[^[:space:]]'
    -- Codice già di un altro articolo, o sospeso: resta com'è. Decide una persona dalla scheda.
    on conflict do nothing;
  exception when others then
    -- Il codice è un aiuto: non deve mai impedire di registrare la merce arrivata.
    raise warning 'Codice fornitore non imparato per la consegna %: %', new.id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function private.impara_codice_fornitore() from public, anon, authenticated;
drop trigger if exists zz_impara_codice_fornitore on public.ddt_consegne;
create trigger zz_impara_codice_fornitore after insert on public.ddt_consegne
  for each row execute function private.impara_codice_fornitore();

-- Recupero dalle consegne già confermate: solo i codici che portano a un articolo solo.
-- Il controllo dei permessi pretende un utente, che in una migrazione non c'è.
alter table public.warehouse_supplier_codes disable trigger verifica_modifica_codici_fornitore;
insert into public.warehouse_supplier_codes (company_id, stock_id, supplier_id, code, origine)
select c.company_id, (array_agg(c.stock_item_id))[1], d.supplier_id, min(btrim(r.codice_articolo)), 'bolla'
  from public.ddt_consegne c
  join public.ddt_righe r on r.id = c.riga_id and r.company_id = c.company_id
  join public.ddt_ricezione d on d.id = r.ddt_ricezione_id and d.company_id = c.company_id
  join public.suppliers f on f.id = d.supplier_id and f.company_id = c.company_id
  join public.warehouse_stock s on s.id = c.stock_item_id and s.company_id = c.company_id
 where c.tipo = 'ingresso' and c.destinazione = 'magazzino'
   and length(btrim(r.codice_articolo)) between 1 and 100 and btrim(r.codice_articolo) ~ '[^[:space:]]'
 group by c.company_id, d.supplier_id, lower(btrim(r.codice_articolo))
having count(distinct c.stock_item_id) = 1
on conflict do nothing;
alter table public.warehouse_supplier_codes enable trigger verifica_modifica_codici_fornitore;
