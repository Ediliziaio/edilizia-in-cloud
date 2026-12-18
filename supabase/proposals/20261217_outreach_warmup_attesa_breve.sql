-- PROPOSTA, non applicata. Da applicare SOLO DOPO che la nuova outreach-warmup
-- (serveConMetricheRapida) è online: con la versione vecchia, 15 secondi
-- interromperebbero ogni giro a metà (vedi CLAUDE.md, «Prima la funzione, poi l'attesa»).
--
-- Perché: un giro di warm-up dura 50-90 secondi e il cron lo aspettava fino a 120,
-- tenendo ferma la coda pg_net di tutti i cron per un minuto, dieci volte al giorno.
-- Quando superava i 120 secondi il giro spariva dal registro: 8 giri persi dal 1°
-- al 17 dicembre 2026 (03/12, 10/12 ×2, 16/12 ×4, 17/12).
--
-- Prova prima di applicare: chiamare la funzione con User-Agent pg_net e vedere
-- un 202 entro 5 secondi, poi il giro in outreach_runs.
--
-- Idempotente: se l'attesa è già 15000 non cambia niente.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT jobid, command FROM cron.job WHERE jobname = 'outreach-warmup' LOOP
    IF r.command ~ 'timeout_milliseconds\s*:=\s*15000' THEN
      RAISE NOTICE 'outreach-warmup: attesa già a 15 secondi';
    ELSE
      PERFORM cron.alter_job(
        job_id := r.jobid,
        command := regexp_replace(r.command, 'timeout_milliseconds\s*:=\s*\d+', 'timeout_milliseconds := 15000')
      );
      RAISE NOTICE 'outreach-warmup: attesa portata a 15 secondi';
    END IF;
  END LOOP;
END $$;
