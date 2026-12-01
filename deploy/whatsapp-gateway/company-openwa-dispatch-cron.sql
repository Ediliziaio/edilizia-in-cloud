-- Apply only after reviewed schema/functions are deployed. Not executed here.
\set ON_ERROR_STOP on
SELECT cron.schedule('company-openwa-dispatch','* * * * *',format($job$
 SELECT net.http_post(
  url:=%L,
  headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='silvio_internal_cron_secret' LIMIT 1)),
  body:='{}'::jsonb,timeout_milliseconds:=100000
 );
$job$,rtrim(:'supabase_url','/')||'/functions/v1/company-openwa-dispatch'));
