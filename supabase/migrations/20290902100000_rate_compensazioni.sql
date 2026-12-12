set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Rileggere la copertura finale dopo la sincronizzazione contabile della spesa.
create or replace function private.rate_da_compensazione()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prima jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  dopo jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  costo uuid;
begin
  for costo in
    with eventi as (select prima e union all select dopo),
    posizioni as (
      select (e->>'company_id')::uuid azienda, (e->>'costo_id')::uuid spesa
      from eventi where tg_table_name = 'compensazioni_anticipi_fornitori'
      union
      select a.company_id, a.costo_id from eventi
      join private.compensazioni_anticipi_fornitori a
        on a.scrittura_id = (e->>'storno_di')::uuid and a.company_id = (e->>'company_id')::uuid
      where tg_table_name = 'contabilita_scritture'
    )
    select c.id from posizioni p join public.company_costs c
      on c.id = p.spesa and c.company_id = p.azienda order by c.id
  loop
    perform private.rate_costo_chiudi_coperte(costo);
  end loop;
  return null;
end $$;
revoke all on function private.rate_da_compensazione() from public, anon, authenticated, service_role;

drop trigger if exists zz_rate_compensazione on private.compensazioni_anticipi_fornitori;
create constraint trigger zz_rate_compensazione
after insert or delete or update of costo_id,company_id,data,importo,scrittura_id
on private.compensazioni_anticipi_fornitori
deferrable initially deferred for each row execute function private.rate_da_compensazione();

drop trigger if exists zz_rate_storno_compensazione on public.contabilita_scritture;
create constraint trigger zz_rate_storno_compensazione
after insert on public.contabilita_scritture
deferrable initially deferred for each row when (new.storno_di is not null)
execute function private.rate_da_compensazione();
