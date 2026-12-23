-- Accensione del controllo guasti, ogni 15 minuti.
-- DA APPLICARE SOLO DOPO il deploy di ops-canarino con il modo «guasti»
-- (e dopo 20291231100000). Una versione vecchia risponde 400 e non spedisce,
-- ma il cron fallirebbe a ogni giro. Rilanciabile.

select cron.unschedule(jobid) from cron.job where jobname = 'ops-guasti-controllo';

select cron.schedule(
  'ops-guasti-controllo',
  '4-59/15 * * * *',
  $$
  select net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/ops-canarino',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret' limit 1)
    ),
    body := '{"modo":"guasti"}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);
