-- Subappaltatori: quattro azioni di sola consultazione (scheda tecnica,
-- contratto autorizzato, SAL, verbali).
--
-- Fonti native: due, e restano loro a decidere. La scheda e i documenti si
-- vedono con can_view_subappaltatori (regola scheda_subappaltatori_leggi) o,
-- per contratti e SAL, con can_view_subappaltatori_amministrazione più
-- «vede i costi» (regole ufficio_leggi). Un «consenti» qui non aggiunge
-- niente; un «nega» toglie:
--   .2 contratto  → contratti_subappalto, subappalto_contratti_carta,
--                   subappalto_varianti_contratto
--   .3 SAL        → sal_subappaltatori
--   .4 verbali    → sal_sub_verbali
--   .1 scheda     → nessuna tabella: l'anagrafica subappaltatori serve a
--                   commesse, sicurezza e rapportini, e nasconderla
--                   romperebbe quelle pagine. La scheda si chiude
--                   nell'interfaccia; un «nega» sulla scheda toglie anche
--                   contratti, SAL e verbali (come ogni consultazione negata).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_subappaltatori_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_subappaltatori_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_subappaltatori_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_subappaltatori.1','can_view_subappaltatori.2','can_view_subappaltatori.3','can_view_subappaltatori.4']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_subappaltatori.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Subappaltatori: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Contesto per le regole di lettura: le aziende dove l'utente (non
-- amministratore) ha almeno una regola esplicita sulle quattro azioni.
CREATE FUNCTION private.authorization_subappaltatori_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry record;companies jsonb:='{}';
BEGIN
 IF _actor IS NULL THEN RETURN NULL;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions->'actions' AS policy FROM public.staff_permissions s
 WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_view_subappaltatori.1','can_view_subappaltatori.2','can_view_subappaltatori.3','can_view_subappaltatori.4'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') LOOP
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',entry.policy));
 END LOOP;
 IF companies='{}' THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('actor',_actor,'companies',companies);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_subappaltatori_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_subappaltatori_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_subappaltatori_context(private.authorization_request_actor(),NULL) $fn$;
REVOKE ALL ON FUNCTION public.authorization_subappaltatori_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_subappaltatori_read_context() TO authenticated,service_role;

-- Toglie una riga solo se l'azione (o la scheda) è negata.
CREATE FUNCTION public.authorization_subappaltatori_read_allowed(_context jsonb,_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _context IS NULL OR _company IS NULL OR _context->'companies'->_company::text IS NULL
  OR (coalesce(_context->'companies'->_company::text->'policy'->'can_view_subappaltatori.1'->>'decision','inherit')<>'deny'
   AND coalesce(_context->'companies'->_company::text->'policy'->('can_view_subappaltatori.'||_action)->>'decision','inherit')<>'deny');
$fn$;
REVOKE ALL ON FUNCTION public.authorization_subappaltatori_read_allowed(jsonb,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_subappaltatori_read_allowed(jsonb,uuid,int) TO authenticated,service_role;

DO $agganci$
DECLARE t record;
BEGIN
 FOR t IN SELECT * FROM (VALUES('contratti_subappalto',2),('subappalto_contratti_carta',2),('subappalto_varianti_contratto',2),
  ('sal_subappaltatori',3),('sal_sub_verbali',4)) v(tabella,azione) LOOP
  IF to_regclass('public.'||t.tabella) IS NULL THEN RAISE EXCEPTION 'Subappaltatori: tabella % assente',t.tabella USING ERRCODE='55000';END IF;
  EXECUTE format('DROP POLICY IF EXISTS authorization_subappaltatori_read ON public.%I',t.tabella);
  EXECUTE format('CREATE POLICY authorization_subappaltatori_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_subappaltatori_read_context()) IS NULL
    OR public.authorization_subappaltatori_read_allowed((SELECT public.authorization_subappaltatori_read_context()),company_id,%s))',t.tabella,t.azione);
 END LOOP;
END $agganci$;
COMMIT;
