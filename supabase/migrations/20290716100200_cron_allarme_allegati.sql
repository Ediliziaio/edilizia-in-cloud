-- Il cron dell'allarme allegati (30/11/2026).
--
-- Due volte al giorno, come l'allarme dei backup: gli invii di documenti sono pochi e un
-- controllo ogni ora sarebbe rumore, mentre mezza giornata di ritardo su un guasto del
-- genere è accettabile — l'importante è che qualcuno lo dica, invece dei clienti.
--
-- Il segreto si legge dal Vault: `cron.job.command` è una tabella leggibile e un dump se
-- lo porterebbe via. La funzione `ops-canarino` rifiuta con 400 i modi che non conosce,
-- quindi questo job si accende DOPO la pubblicazione del modo «allegati», non insieme.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

select cron.unschedule('allegati-allarme-mattina') where exists (select 1 from cron.job where jobname = 'allegati-allarme-mattina');
select cron.unschedule('allegati-allarme-sera')    where exists (select 1 from cron.job where jobname = 'allegati-allarme-sera');

select cron.schedule('allegati-allarme-mattina', '10 7 * * *', $cron$
  select net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/ops-canarino',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret' limit 1)
    ),
    body := '{"modo":"allegati"}'::jsonb,
    timeout_milliseconds := 15000
  );
$cron$);

select cron.schedule('allegati-allarme-sera', '10 19 * * *', $cron$
  select net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/ops-canarino',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret' limit 1)
    ),
    body := '{"modo":"allegati"}'::jsonb,
    timeout_milliseconds := 15000
  );
$cron$);
