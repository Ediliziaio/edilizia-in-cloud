-- Comunicazioni conferibili: email operativa, caselle, email dai documenti, email marketing,
-- SMS e WhatsApp (31 azioni). Il «nega» per questi domini c'è già: contesti, regole e trigger
-- delle migrazioni 20290912150000-189200 (email), 20290913230000-232000 (SMS) e
-- 20290913240000-243000 (WhatsApp), più i controlli delle edge function in _shared/authorization*.ts.
-- Mancava solo il grant_check, senza il quale authorization_can_receive_action risponde false e
-- nessuna regola personale si può salvare. Qui si collegano le idoneità già scritte per quei
-- domini, senza toccare regole, trigger, ACL o dispatcher. binding_ready resta false.
-- Come nei lotti precedenti: ambito azienda, non delegabili. Le capacità di delega
-- (authorization_email_*_capacity, authorization_sms_N_capacity, authorization_whatsapp_N_capacity)
-- restano pronte ma non collegate: la delega si accende solo con la fase 4.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_email_personal_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'email\_operativa.%' OR action_id LIKE 'email\_caselle.%';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_email_document_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'email\_documenti.%';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can\_view\_marketing\_email.%';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can\_view\_sms\_marketing.%' OR action_id LIKE 'can\_view\_marketing\_whatsapp.%';

DO $verifica$
DECLARE n int;
BEGIN
 SELECT count(*) INTO n FROM private.authorization_actions
  WHERE (action_id ~ '^(email_operativa|email_caselle|email_documenti|can_view_marketing_email|can_view_sms_marketing|can_view_marketing_whatsapp)\.')
   AND grant_check IS NOT NULL AND scope_options=ARRAY['company'] AND NOT delegable;
 IF n<>31 THEN RAISE EXCEPTION 'Comunicazioni: attese 31 azioni conferibili, trovate %',n USING ERRCODE='55000';END IF;
END $verifica$;
COMMIT;
