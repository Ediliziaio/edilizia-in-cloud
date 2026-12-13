-- Ripristino dal registro Supabase. Non riapplicare alle basi che hanno già questa versione.
create or replace function public.ops_banche_salute()
returns table(azienda text, problema text, dettaglio text)
language sql
stable
security definer
set search_path = public
as $$
  with collegamenti as (
    select bc.id, bc.company_id, c.name as azienda, bc.institution_name,
           bc.error_message, bc.last_sync_at, bc.created_at,
           coalesce(s.automatic_sync, false) as automatico
      from bank_connections bc
      join companies c on c.id = bc.company_id
      left join bank_sync_settings s on s.company_id = bc.company_id
     where bc.status = 'linked' and c.deleted_at is null
  )
  select azienda, 'collegamento bancario in errore',
         institution_name || ' — ' || error_message
    from collegamenti where error_message is not null
  union all
  select l.azienda, 'conto collegato da più di 24 ore e ancora senza un movimento',
         l.institution_name || ' — ' || count(*) || ' conto/i attivi, zero movimenti'
    from collegamenti l
    join bank_accounts a on a.connection_id = l.id and a.is_active
   where l.error_message is null and l.created_at < now() - interval '24 hours'
     and not exists (select 1 from bank_transactions t where t.account_id = a.id)
   group by l.azienda, l.institution_name
  union all
  select azienda, 'aggiornamento automatico fermo da più di 26 ore',
         institution_name || ' — ultimo aggiornamento ' ||
         coalesce(to_char(last_sync_at, 'DD/MM/YYYY HH24:MI'), 'mai')
    from collegamenti
   where automatico and (last_sync_at is null or last_sync_at < now() - interval '26 hours');
$$;

revoke all on function public.ops_banche_salute() from public, anon, authenticated;
