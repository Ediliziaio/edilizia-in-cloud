-- Reputazione: quattro azioni su recensioni e richieste di recensione.
--
-- Fonte nativa: public.reputation_company_allowed(company_id) e le regole
-- commerciali delle recensioni, che restano il tetto. Qui un «consenti» non
-- aggiunge niente, un «nega» toglie; «consultare» negata toglie tutto.
--   reputation_reviews: stato «risposta»/«pubblicata» o data di risposta → .3 pubblicare risposta
--                       ogni altra scrittura (bozza della risposta)      → .2 preparare risposta
--   reputation_campaigns, _automation_settings, _public_links           → .4 gestire richieste
--   reputation_events (diario della pagina): scrive chi può consultare  → .1
--   lettura di tutte le cinque tabelle                                   → .1 consultare
-- La sincronizzazione delle recensioni gira col service role: nessun attore,
-- nessuna regola.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_reputazione_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_reputazione_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_reputazione_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_reputazione.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_reputazione.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Reputazione: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle quattro azioni.
CREATE FUNCTION private.authorization_reputazione_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,4)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_reputazione.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_reputazione_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_reputazione_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_reputazione.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_reputazione.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_reputazione_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_reputazione_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_reputazione_denied(private.authorization_reputazione_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sulla reputazione non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_reputazione_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

-- Una sola guardia, l'azione dipende dalla tabella e da cosa cambia.
CREATE FUNCTION private.authorization_reputazione_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azione int;n jsonb;o jsonb;
 pubblica constant text[]:=ARRAY['status','replied_at','updated_at'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 n:=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END;o:=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
 IF TG_TABLE_NAME='reputation_reviews' THEN
  azione:=2;
  IF TG_OP='UPDATE' THEN
   IF (n->>'status' IS DISTINCT FROM o->>'status' AND n->>'status' IN ('risposta','pubblicata'))
    OR n->'replied_at' IS DISTINCT FROM o->'replied_at' THEN
    PERFORM private.authorization_reputazione_assert((n->>'company_id')::uuid,3);
    -- Solo la pubblicazione: niente altro cambia.
    IF (n-pubblica)=(o-pubblica) THEN RETURN NEW;END IF;
   END IF;
  END IF;
 ELSIF TG_TABLE_NAME='reputation_events' THEN azione:=1;
 ELSE azione:=4;
 END IF;
 PERFORM private.authorization_reputazione_assert(coalesce(n->>'company_id',o->>'company_id')::uuid,azione);
 IF n IS NOT NULL AND o IS NOT NULL AND n->>'company_id' IS DISTINCT FROM o->>'company_id' THEN
  PERFORM private.authorization_reputazione_assert((o->>'company_id')::uuid,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_reputazione_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Per le regole di lettura: vero salvo «consultare» negata.
CREATE FUNCTION public.authorization_reputazione_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_reputazione_denied(private.authorization_reputazione_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_reputazione_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_reputazione_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_reputazione_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_reputazione_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_reputazione_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_reputazione_has_rules() TO authenticated,service_role;

DO $tabelle$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['reputation_reviews','reputation_campaigns','reputation_automation_settings','reputation_public_links','reputation_events'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_reputazione ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_reputazione BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_reputazione_guard()',t);
  EXECUTE format('DROP POLICY IF EXISTS authorization_reputazione_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_reputazione_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING(NOT (SELECT public.authorization_reputazione_has_rules()) OR public.authorization_reputazione_read_allowed(company_id))',t);
 END LOOP;
END $tabelle$;
COMMIT;
