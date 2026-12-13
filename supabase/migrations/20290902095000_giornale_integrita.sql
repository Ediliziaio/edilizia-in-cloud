-- La quadratura esistente scatta sulle righe. Verifica anche una testata
-- rimasta senza righe e la rimozione dell'ultima riga durante una revisione.
create or replace function private.giornale_verifica_testata()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  chiave uuid;
  s public.contabilita_scritture;
begin
  if tg_table_name='contabilita_scritture' then chiave:=new.id;
  else chiave:=old.scrittura_id;
  end if;
  select * into s from public.contabilita_scritture where id=chiave;
  if not found then return null; end if;
  if s.storno_di is not null and (s.storno_di=s.id or not exists (
    select 1 from public.contabilita_scritture x where x.id=s.storno_di and x.company_id=s.company_id
  )) then raise exception 'Storno senza origine valida per la scrittura %',chiave using errcode='23514'; end if;
  if not exists (
    select 1 from public.contabilita_righe r where r.scrittura_id=chiave
    having count(*)>=2 and sum(r.dare)=sum(r.avere)
  ) then raise exception 'Scrittura % vuota o non quadrata',chiave using errcode='23514'; end if;
  return null;
end $$;

create or replace function private.giornale_verifica_riga()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists (select 1 from public.contabilita_scritture s join public.contabilita_conti c
    on c.company_id=s.company_id and c.id=new.conto_id
    where s.id=new.scrittura_id and s.company_id=new.company_id)
  then raise exception 'Conto o scrittura non coerente con la riga' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function private.giornale_verifica_testata(), private.giornale_verifica_riga() from public,anon,authenticated,service_role;

drop trigger if exists giornale_testata_completa on public.contabilita_scritture;
create constraint trigger giornale_testata_completa after insert or update of storno_di,company_id on public.contabilita_scritture
deferrable initially deferred for each row execute function private.giornale_verifica_testata();
drop trigger if exists giornale_righe_residue on public.contabilita_righe;
create constraint trigger giornale_righe_residue after delete or update of scrittura_id on public.contabilita_righe
deferrable initially deferred for each row execute function private.giornale_verifica_testata();
drop trigger if exists giornale_riga_coerente on public.contabilita_righe;
create trigger giornale_riga_coerente before insert or update of scrittura_id,company_id,conto_id on public.contabilita_righe
for each row execute function private.giornale_verifica_riga();
