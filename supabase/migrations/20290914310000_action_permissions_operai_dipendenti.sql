-- Operai (can_view_operai, 3 azioni) e Schede dei dipendenti (can_view_employees, 3).
--
-- Consultazioni (operai .1 e .2, dipendenti .1 .2 .3): le applica l'interfaccia,
-- come per i cruscotti (20290914300000). Le stesse letture servono a commesse,
-- calendario e rapportini: una regola restrittiva le svuoterebbe tutte.
--
-- Operai .3 «Gestire dati operativi del lavoratore», tetto nativo can_edit_operai:
--   · squadre_componenti (chi sta in quale squadra) e le squadre interne di
--     external_teams (kind='interna'; le ditte esterne sono dei subappaltatori);
--   · manodopera_salva_operaio, che è SECURITY DEFINER: il trigger con
--     current_user='authenticated' non lo vedrebbe. La funzione originale passa
--     in private con un altro nome e al suo posto resta un involucro con la
--     stessa firma, che controlla la regola e poi la chiama. Nessun privilegio
--     in più: chi poteva chiamarla prima può chiamarla adesso, salvo il «nega».
-- Le squadre messe su una commessa (squadre_commesse) e le note di cantiere sono
-- lavoro della commessa, non dati del lavoratore: restano a Commesse.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_operai_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_operai_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_operai_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_operai','can_view_employees');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('can_view_operai','can_view_employees')
  AND grant_check IS NOT NULL)<>6 THEN
  RAISE EXCEPTION 'Operai e dipendenti: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Vero se per chi chiama, nell'azienda, è negata l'azione o la consultazione .1.
-- L'amministratore non ha regole che lo fermino.
CREATE FUNCTION private.authorization_operai_denied(_actor uuid,_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT coalesce((SELECT bool_or(coalesce(s.action_permissions->'actions'->('can_view_operai.'||a)->>'decision','')='deny')
  FROM public.staff_permissions s CROSS JOIN unnest(ARRAY[1,_action])a
  WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
  AND NOT private.authorization_target_is_administrator(s.company_id,_actor)),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_operai_denied(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_operai_assert(_company uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_operai_denied(private.authorization_request_actor(),_company,3) THEN
  RAISE EXCEPTION 'Non ti è consentito modificare i dati operativi degli operai.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_operai_assert(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_operai_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 -- external_teams: solo le squadre interne (prima o dopo la modifica).
 IF TG_TABLE_NAME='external_teams' THEN
  IF TG_OP='INSERT' AND NEW.kind IS DISTINCT FROM 'interna' OR TG_OP='DELETE' AND OLD.kind IS DISTINCT FROM 'interna' THEN
   RETURN coalesce(NEW,OLD);END IF;
  IF TG_OP='UPDATE' THEN
   IF NEW.kind IS DISTINCT FROM 'interna' AND OLD.kind IS DISTINCT FROM 'interna' THEN RETURN NEW;END IF;
  END IF;
 END IF;
 PERFORM private.authorization_operai_assert(coalesce(NEW.company_id,OLD.company_id));
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  PERFORM private.authorization_operai_assert(OLD.company_id);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_operai_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_operai ON public.squadre_componenti;
CREATE TRIGGER zz_authorization_operai BEFORE INSERT OR UPDATE OR DELETE ON public.squadre_componenti
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_operai_guard();
DROP TRIGGER IF EXISTS zz_authorization_operai ON public.external_teams;
CREATE TRIGGER zz_authorization_operai BEFORE INSERT OR UPDATE OR DELETE ON public.external_teams
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_operai_guard();

-- manodopera_salva_operaio: l'originale in private, l'involucro al suo posto.
DO $sposta$
BEGIN
 IF to_regprocedure('private.manodopera_salva_operaio_base(uuid,uuid,jsonb)') IS NULL THEN
  ALTER FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) RENAME TO manodopera_salva_operaio_base;
  ALTER FUNCTION public.manodopera_salva_operaio_base(uuid,uuid,jsonb) SET SCHEMA private;
 END IF;
END $sposta$;
REVOKE ALL ON FUNCTION private.manodopera_salva_operaio_base(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.manodopera_salva_operaio(p_company_id uuid,p_profilo_id uuid,p_dati jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_operai_assert(p_company_id);
 RETURN private.manodopera_salva_operaio_base(p_company_id,p_profilo_id,p_dati);
END $fn$;
REVOKE ALL ON FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) TO authenticated,service_role;
COMMENT ON FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) IS
 'Involucro (20290914310000): controlla «Operai → Gestire dati operativi» e chiama private.manodopera_salva_operaio_base. Una CREATE OR REPLACE di questa funzione col corpo vecchio toglie il controllo.';
COMMIT;
