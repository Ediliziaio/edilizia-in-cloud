-- DOPO il deploy di `esporta-tutto`: ogni 10 minuti riprende un archivio fermo e toglie quelli
-- scaduti. Chiama la funzione solo se c'è qualcosa da fare.
select cron.schedule('esporta-tutto-giro', '*/10 * * * *', $c$
  select net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/esporta-tutto',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret')),
    body := '{"azione":"giro"}'::jsonb,
    timeout_milliseconds := 15000)
  where exists (select 1 from public.esportazioni_azienda
                 where (stato = 'in_corso' and (presa_fino is null or presa_fino < now()))
                    or (stato = 'pronta' and scade_il < now())
                    or (stato in ('scaduta', 'annullata', 'errore') and not file_tolti));
$c$);
