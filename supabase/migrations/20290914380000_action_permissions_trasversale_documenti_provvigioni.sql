-- Azioni trasversali dove un «nega» cambia qualcosa per chi non è amministratore:
-- documenti collegati (trasversale.6.1-.7), provvigioni (trasversale.9.1-.3), consumi e
-- crediti (trasversale.10.3). 11 azioni.
--
-- Stesso impianto dei lotti precedenti: conferibili (ambito azienda, non delegabili), il «nega»
-- si applica con trigger BEFORE zz_authorization_* separati; regole di riga, permessi nativi,
-- ACL e dispatcher restano come sono. Chi agisce è authorization_request_actor; servizi e cron
-- senza utente e amministratori non si fermano (authorization_azione_negata).
--
--  * entity_attachments (il collegamento documento ↔ risorsa di ogni modulo):
--      inserimento, o la risorsa collegata che cambia → .3 caricare;
--      file cambiato (percorso, bucket, nome, tipo, dimensione) → .4 sostituire;
--      deleted_at valorizzato o cancellazione → .5 eliminare.
--    La .1 negata (consultare) ferma tutte le scritture del dominio (cascata).
--    .1, .2 (scaricare), .6 (condividere) e .7 (PDF) li applica l'interfaccia: le letture non
--    si toccano qui (niente regole restrittive), e invio e PDF passano dai documenti del modulo.
--  * commission_rules: ogni scrittura → trasversale.9.3. .1 e .2 (consultare le provvigioni)
--    li applica l'interfaccia, come i consumi (10.3).
-- Non coperti di proposito, e lasciati senza grant_check (lotto F): account e ruoli (3.x, 4.x),
-- configurazione degli accessi commerciali (8.x), piano, abbonamento e ricariche (10.1, 10.2,
-- 10.4) sono già solo dell'amministratore, che il «nega» non ferma; i processi di sistema
-- (7.x) non hanno una persona che agisce. Il file su storage (bucket documenti-smart) resta
-- governato dalle sue regole.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_trasversale_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_trasversale_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_trasversale_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'trasversale.6.%' OR action_id LIKE 'trasversale.9.%' OR action_id='trasversale.10.3';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions
  WHERE grant_check='private.authorization_trasversale_eligible(uuid,uuid,text)'::regprocedure)<>11 THEN
  RAISE EXCEPTION 'Trasversale: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE OR REPLACE FUNCTION private.authorization_documenti_collegati_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE io uuid;cambiate text[];azioni int[]:='{}';a int;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN azioni:=ARRAY[3];
 ELSIF TG_OP='DELETE' THEN azioni:=ARRAY[5];
 ELSE
  cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
  IF cambiate && ARRAY['company_id','entity_table','entity_id'] THEN azioni:=azioni||3;END IF;
  IF cambiate && ARRAY['storage_bucket','storage_path','file_name','mime_type','file_size'] THEN azioni:=azioni||4;END IF;
  IF 'deleted_at'=ANY(cambiate) THEN azioni:=azioni||5;END IF;
 END IF;
 FOREACH a IN ARRAY azioni LOOP
  PERFORM private.authorization_azione_assert((to_jsonb(coalesce(NEW,OLD))->>'company_id')::uuid,'trasversale.6',a,true,
   'Questa operazione sui documenti collegati non ti è consentita.');
  IF TG_OP='UPDATE' AND OLD.company_id IS DISTINCT FROM NEW.company_id THEN
   PERFORM private.authorization_azione_assert(OLD.company_id,'trasversale.6',a,true,
    'Questa operazione sui documenti collegati non ti è consentita.');END IF;
 END LOOP;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_documenti_collegati_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.authorization_regole_provvigioni_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE io uuid;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_azione_assert((to_jsonb(coalesce(NEW,OLD))->>'company_id')::uuid,'trasversale.9',3,false,
  'La gestione delle regole provvigionali non ti è consentita.');
 IF TG_OP='UPDATE' AND OLD.company_id IS DISTINCT FROM NEW.company_id THEN
  PERFORM private.authorization_azione_assert(OLD.company_id,'trasversale.9',3,false,
   'La gestione delle regole provvigionali non ti è consentita.');END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_regole_provvigioni_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM(VALUES('entity_attachments','authorization_documenti_collegati_guard'),
  ('commission_rules','authorization_regole_provvigioni_guard'))v(tabella,funzione) LOOP
  IF to_regclass('public.'||r.tabella) IS NULL THEN RAISE EXCEPTION 'Tabella trasversale assente: %',r.tabella;END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_trasversale ON public.%I',r.tabella);
  EXECUTE format('CREATE TRIGGER zz_authorization_trasversale BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW EXECUTE FUNCTION private.%I()',r.tabella,r.funzione);
 END LOOP;
END $trg$;
COMMIT;
