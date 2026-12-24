-- Un giro bancario che non parte si ritenta, e non resta «in coda» per sempre.
--
-- Il 18/12/2026 alle 7 e il 22/12 alle 18 la piattaforma ha risposto 503 a una delle due chiamate dopo
-- 4,5 secondi, prima che `bank-distyra` partisse. Il giro restava `queued`: nessuno lo ritentava, nessuno
-- lo chiudeva e nessuno lo sapeva.
--
-- Ai minuti 3, 8 e 13 si richiama la funzione con lo stesso run_id. Non può partire due volte: la funzione
-- prende in carico solo un giro ancora `queued`, con un UPDATE. E una chiamata mai partita non ha consumato
-- letture della banca (quattro al giorno). I giri FALLITI non si ritentano: quelli le letture le hanno usate.
-- Al minuto 33 ciò che è ancora aperto si chiude come fallito, e lo si vede sulla banca e in ops_banche_salute.
set local lock_timeout = '3s';

create or replace function public.bank_sync_riprendi(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_secret text; n integer := 0;
begin
  with chiusi as (
    update public.bank_sync_runs
       set status = 'failed', finished_at = p_now,
           error_message = case when status = 'queued'
             then 'Il servizio bancario non è partito, nemmeno dopo tre nuovi tentativi. Si riprova al prossimo giro.'
             else 'Aggiornamento interrotto prima della fine. Si riprova al prossimo giro.' end
     where (status = 'queued' and slot < p_now - interval '30 minutes')
        or (status = 'running' and started_at < p_now - interval '30 minutes')
    returning connection_id, slot, error_message
  )
  -- Solo se nel frattempo la banca non si è aggiornata in un altro modo. Il prossimo giro riuscito lo toglie.
  update public.bank_connections c set error_message = x.error_message
    from (select distinct on (connection_id) * from chiusi order by connection_id, slot desc) x
   where c.id = x.connection_id and c.status = 'linked' and (c.last_sync_at is null or c.last_sync_at < x.slot);

  if not exists (select 1 from public.bank_sync_runs
                  where status = 'queued' and slot between p_now - interval '20 minutes' and p_now - interval '2 minutes') then
    return 0;
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_secret is null then raise exception 'Segreto del servizio non configurato'; end if;
  for r in
    select id, company_id, connection_id from public.bank_sync_runs
     where status = 'queued' and slot between p_now - interval '20 minutes' and p_now - interval '2 minutes'
     order by slot, id
  loop
    perform net.http_post(url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/bank-distyra',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
      body := jsonb_build_object('action', 'sync-scheduled', 'company_id', r.company_id,
                                 'connection_id', r.connection_id, 'run_id', r.id),
      timeout_milliseconds := 15000);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bank_sync_riprendi(timestamptz) from public, anon, authenticated;
grant execute on function public.bank_sync_riprendi(timestamptz) to service_role;

-- Stesse ore di bank-distyra-twice-daily: fuori da un giro la funzione non trova niente e finisce lì.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bank-distyra-ripresa', '3,8,13,33 5,6,16,17 * * *', 'SELECT public.bank_sync_riprendi();');
  end if;
end $$;
