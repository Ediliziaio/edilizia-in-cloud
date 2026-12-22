-- Giro giornaliero dei segnali economici (05:20 UTC). Va lanciato come service_role:
-- lo scadenzario (scadenze_saldi_operativi) rifiuta con 42501 chi non è un utente autorizzato
-- o il service role. Emette solo eventi, e solo per le aziende con automazioni pubblicate.
select cron.unschedule(jobid) from cron.job where jobname = 'automazioni-economia-giro';
select cron.schedule('automazioni-economia-giro', '20 5 * * *',
  $c$ set statement_timeout = '120s'; set role service_role; select public.automazioni_economia_giro(50); $c$);
