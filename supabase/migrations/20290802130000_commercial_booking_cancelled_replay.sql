-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Preserve the existing booking function, grants and native idempotency contract.
-- A cancelled operation must never replay as a newly confirmed appointment.
DO $migration$
DECLARE definition text;marker text;replacement text;
BEGIN
 definition:=pg_get_functiondef('public.commercial_create_booking(uuid,text,text,date,time,jsonb,jsonb,jsonb,jsonb,text,text)'::regprocedure);
 marker:=E' IF FOUND THEN\n  IF old.request_digest<>p_digest THEN';
 replacement:=E' IF FOUND THEN\n  IF EXISTS(SELECT 1 FROM public.appointments a WHERE a.id=old.appointment_id AND a.company_id=c.company_id AND a.status IN(''annullato'',''annullata'',''cancellato'',''cancellata'',''cancelled'',''canceled'',''disdetto'',''disdetta'')) THEN\n   RAISE EXCEPTION ''Booking request refers to a cancelled appointment'' USING ERRCODE=''PT410'';\n  END IF;\n  IF old.request_digest<>p_digest THEN';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Commercial booking replay contract changed';END IF;
 EXECUTE replace(definition,marker,replacement);
END $migration$;
