-- Reuse the existing internal scheduler URL and Vault secret reference. This
-- migration never reads a decrypted secret or calls a provider itself.
-- Native test databases without pg_cron deliberately skip infrastructure setup.
DO $$
DECLARE command text;
BEGIN
 IF to_regclass('cron.job') IS NULL OR to_regprocedure('cron.schedule(text,text,text)') IS NULL THEN
  RAISE NOTICE 'Commercial booking scheduler requires pg_cron during environment provisioning';RETURN;
 END IF;
 SELECT j.command INTO command FROM cron.job j WHERE j.jobname='process-automation-queue' AND j.active LIMIT 1;
 IF command IS NULL OR strpos(command,'/functions/v1/process-automation')=0 OR strpos(command,'silvio_internal_cron_secret')=0 OR strpos(command,'net.http_post')=0 OR strpos(command,'{"action":"process_queue"}')=0 THEN
  RAISE EXCEPTION 'Verified internal automation scheduler required before commercial booking rollout';
 END IF;
 command:=replace(command,'/functions/v1/process-automation','/functions/v1/commercial-booking-dispatch');
 command:=replace(command,'{"action":"process_queue"}','{}');
 PERFORM cron.schedule('commercial-booking-effects','* * * * *',command);
END $$;
