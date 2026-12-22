-- Google Drive e GPS: i giri automatici. Si applica DOPO la pubblicazione delle funzioni `google-drive` e `gps-mezzi`:
-- prima chiamerebbero due indirizzi che non esistono.
do $$
declare f record;
begin
  for f in select * from (values
    ('google-drive-copia', '*/5 * * * *', 'google-drive?action=giro', '{}'),
    ('gps-mezzi-soste', '17 * * * *', 'gps-mezzi', '{"azione":"giro"}')) x(nome, quando, dove, corpo) loop
    perform cron.unschedule(jobid) from cron.job where jobname = f.nome;
    perform cron.schedule(f.nome, f.quando, format($job$
      select net.http_post(
        url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/%s',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret',
          (select decrypted_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret')),
        body := %L::jsonb,
        timeout_milliseconds := 15000)
    $job$, f.dove, f.corpo));
  end loop;
end $$;
