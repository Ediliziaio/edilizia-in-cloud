-- Bolle: niente doppioni anche senza fornitore (07/12/2026, docs/piano-magazzino-bolla-fattura.md,
-- lotto L0, difetto B10).
--
-- Il trigger trg_ddt_zz_duplicato_normalizzato rifiuta la stessa bolla dello stesso fornitore nello
-- stesso anno, col numero normalizzato («DDT n. 12/A» = «12a») e sotto il lucchetto della bolla.
-- Una bolla SENZA fornitore passava sempre: caricata due volte, entrava due volte.
-- Senza fornitore non si sa di chi è il numero, quindi la regola è più stretta: stesso numero
-- normalizzato e stessa data, fra le bolle senza fornitore della stessa azienda. Due fornitori
-- diversi con lo stesso numero lo stesso giorno restano possibili, perché hanno il fornitore.
-- Anteprima del 07/12/2026: 2 bolle senza fornitore, 0 conflitti.
--
-- La funzione esisteva solo nel database: qui entra nel repository con la definizione intera.
-- data_ricezione è la data del documento (282 agganci fattura→bolla su 282 con la stessa data).
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.ddt_impedisci_duplicato_normalizzato()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare numero text;
begin
  numero := public.bolla_numero_norma(new.numero_ddt);
  if numero = '' or new.data_ricezione is null then return new; end if;

  if tg_op = 'UPDATE' and new.company_id is not distinct from old.company_id
     and new.supplier_id is not distinct from old.supplier_id
     and public.bolla_numero_norma(old.numero_ddt) = numero
     and (case when new.supplier_id is null
               then old.data_ricezione is not distinct from new.data_ricezione
               else extract(year from old.data_ricezione) = extract(year from new.data_ricezione) end)
  then return new; end if;

  perform public.bolla_lucchetto(new.company_id, numero);

  if new.supplier_id is null then
    if exists (select 1 from public.ddt_ricezione d where d.company_id = new.company_id
        and d.supplier_id is null and d.id is distinct from new.id
        and d.data_ricezione = new.data_ricezione
        and public.bolla_numero_norma(d.numero_ddt) = numero) then
      raise exception using errcode = '23505',
        message = 'DDT già registrato con questo numero e questa data, senza fornitore: indica il fornitore o apri quella già caricata.';
    end if;
    return new;
  end if;

  if exists (select 1 from public.ddt_ricezione d where d.company_id = new.company_id
      and d.supplier_id = new.supplier_id and d.id is distinct from new.id
      and extract(year from d.data_ricezione) = extract(year from new.data_ricezione)
      and public.bolla_numero_norma(d.numero_ddt) = numero) then
    raise exception using errcode = '23505', message = 'DDT già registrato per questo fornitore e anno.';
  end if;
  return new;
end $function$;

revoke all on function public.ddt_impedisci_duplicato_normalizzato() from public, anon, authenticated;

drop trigger if exists trg_ddt_zz_duplicato_normalizzato on public.ddt_ricezione;
create trigger trg_ddt_zz_duplicato_normalizzato
  before insert or update of company_id, supplier_id, numero_ddt, data_ricezione on public.ddt_ricezione
  for each row execute function public.ddt_impedisci_duplicato_normalizzato();
