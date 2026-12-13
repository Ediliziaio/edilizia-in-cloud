-- Configurazione fornitori (Impostazioni → Fornitori): due azioni,
-- consultare e modificare. La pagina scrive gli stessi fornitori della
-- Gestione Fornitori (20290914130000), quindi il «nega» si aggiunge alla
-- stessa guardia di public.suppliers:
--   .2 modificare negata  → nessuna scrittura sui fornitori (crea, modifica, archivia)
--   .1 consultare negata  → la pagina sparisce e, come .2, niente scritture
-- La lettura dei fornitori resta governata dalla Gestione Fornitori: i
-- fornitori servono a ordini, fatture e commesse, non solo alla configurazione.
-- Un «consenti» non aggiunge niente.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_configurazione_fornitori_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_configurazione_fornitori_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_configurazione_fornitori_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_settings_suppliers.1','can_view_settings_suppliers.2']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_suppliers.%' AND grant_check IS NOT NULL)<>2 THEN
  RAISE EXCEPTION 'Configurazione fornitori: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole contano se ce n'è almeno una esplicita sulle sei azioni dei fornitori.
CREATE OR REPLACE FUNCTION private.authorization_fornitori_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_manage_suppliers.1','can_manage_suppliers.2','can_manage_suppliers.3','can_manage_suppliers.4',
  'can_view_settings_suppliers.1','can_view_settings_suppliers.2'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit');
$fn$;

-- Le scritture (.2 .3 .4) si fermano anche se la configurazione è negata.
CREATE OR REPLACE FUNCTION private.authorization_fornitori_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_manage_suppliers.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_manage_suppliers.'||_action)->>'decision','')='deny'
  OR (_action>1 AND (coalesce(_policy->'can_view_settings_suppliers.1'->>'decision','')='deny'
   OR coalesce(_policy->'can_view_settings_suppliers.2'->>'decision','')='deny'));
$fn$;
COMMIT;
