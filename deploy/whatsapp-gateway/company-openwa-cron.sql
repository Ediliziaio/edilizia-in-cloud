-- RELEASE STEP ONLY, after schema + all three functions have been deployed.
-- Not executed by the development task. Run with psql -v supabase_url=... .
-- Uses the existing Vault secret, never embeds it in cron.job's command.
\set ON_ERROR_STOP on
SELECT cron.schedule(
  'company-openwa-reconcile',
  '* * * * *',
  format($job$
    SELECT net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets
                         WHERE name='silvio_internal_cron_secret' LIMIT 1)),
      body := '{}'::jsonb,
      timeout_milliseconds := 100000
    );
  $job$, rtrim(:'supabase_url','/') || '/functions/v1/company-openwa-reconcile')
);
-- Periodic gateway readiness and explicitly configured retention policy.
SELECT cron.schedule('company-openwa-maintenance','*/5 * * * *',
 format($job$ SELECT net.http_post(url:=%L,headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='silvio_internal_cron_secret' LIMIT 1)),body:='{}'::jsonb,timeout_milliseconds:=100000); $job$,rtrim(:'supabase_url','/')||'/functions/v1/company-openwa-maintenance'));
