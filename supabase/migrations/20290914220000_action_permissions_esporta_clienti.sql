-- Esporta clienti: quattro azioni, una per ciò che esce.
--
-- Fonte nativa: can_export_clients, che resta il tetto (lo ricontrolla
-- registra_esportazione_crm). Ogni file del CRM passa da quella funzione prima di
-- partire, e lei scrive «crm_exported» in user_audit_log: un trigger su quella
-- riga applica il «nega», senza toccare la funzione.
--   clienti                                                   → .1
--   contatti, contatti_sms, destinatari_campagna, lead_migliori → .2
--   opportunita, opportunita_ferme                            → .3
--   preventivi                                                → .4
--   archivio_azienda è di Impostazioni → Sicurezza: non passa di qui.
-- Le azioni valgono ognuna da sé: nessuna è una consultazione.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_esporta_clienti_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_esporta_clienti_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_esporta_clienti_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_export_clients.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_export_clients.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Esporta clienti: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 4 azioni.
CREATE FUNCTION private.authorization_esporta_clienti_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,4)g
  WHERE coalesce(s.action_permissions->'actions'->('can_export_clients.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_esporta_clienti_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata.
CREATE FUNCTION private.authorization_esporta_clienti_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT coalesce(_policy->('can_export_clients.'||_action)->>'decision','')='deny'; $fn$;
REVOKE ALL ON FUNCTION private.authorization_esporta_clienti_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_esporta_clienti_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_esporta_clienti_denied(private.authorization_esporta_clienti_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa esportazione non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_esporta_clienti_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_esporta_clienti_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azione constant int:=CASE NEW.details->>'oggetto'
 WHEN 'clienti' THEN 1
 WHEN 'contatti' THEN 2 WHEN 'contatti_sms' THEN 2 WHEN 'destinatari_campagna' THEN 2 WHEN 'lead_migliori' THEN 2
 WHEN 'opportunita' THEN 3 WHEN 'opportunita_ferme' THEN 3
 WHEN 'preventivi' THEN 4 END;
BEGIN
 IF azione IS NOT NULL THEN PERFORM private.authorization_esporta_clienti_assert(NEW.company_id,azione);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_esporta_clienti_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_esporta_clienti ON public.user_audit_log;
CREATE TRIGGER zz_authorization_esporta_clienti BEFORE INSERT ON public.user_audit_log
 FOR EACH ROW WHEN (NEW.action='crm_exported') EXECUTE FUNCTION private.authorization_esporta_clienti_guard();
COMMIT;
