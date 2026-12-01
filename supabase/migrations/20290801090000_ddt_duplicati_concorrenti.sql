-- Protegge anche inserimenti contemporanei con formati equivalenti del numero.
-- L'anno consente numerazioni riavviate; i documenti senza fornitore restano da verificare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
do $$ begin
  if to_regclass('public.ddt_ricezione') is null
    or to_regprocedure('public.bolla_numero_norma(text)') is null
    or to_regprocedure('public.bolla_lucchetto(uuid,text)') is null then
    raise exception 'Dipendenze DDT mancanti: migrazione interrotta';
  end if;
end $$;
-- Le bolle storiche non vengono modificate; numerazione ripetuta in anni diversi è ammessa.
create or replace function public.ddt_impedisci_duplicato_normalizzato()
returns trigger language plpgsql security definer set search_path = '' as $$
declare numero text;
begin
  numero := public.bolla_numero_norma(new.numero_ddt);
  if numero = '' or new.supplier_id is null or new.data_ricezione is null then return new; end if;
  if tg_op = 'UPDATE' and new.company_id is not distinct from old.company_id
     and new.supplier_id is not distinct from old.supplier_id
     and public.bolla_numero_norma(old.numero_ddt) = numero
     and extract(year from old.data_ricezione) = extract(year from new.data_ricezione) then return new; end if;
  perform public.bolla_lucchetto(new.company_id, numero);
  if exists (select 1 from public.ddt_ricezione d where d.company_id = new.company_id
      and d.supplier_id = new.supplier_id and d.id is distinct from new.id
      and extract(year from d.data_ricezione) = extract(year from new.data_ricezione)
      and public.bolla_numero_norma(d.numero_ddt) = numero) then
    raise exception using errcode = '23505', message = 'DDT già registrato per questo fornitore e anno.';
  end if;
  return new;
end $$;
revoke all on function public.ddt_impedisci_duplicato_normalizzato() from public, anon, authenticated;
drop trigger if exists trg_ddt_zz_duplicato_normalizzato on public.ddt_ricezione;
create trigger trg_ddt_zz_duplicato_normalizzato before insert or update of company_id, supplier_id, numero_ddt, data_ricezione on public.ddt_ricezione
for each row execute function public.ddt_impedisci_duplicato_normalizzato();
