-- Impostazioni → Listino e prezzi: sei azioni.
--
-- Fonte nativa: can_view/can_edit_settings_pricing, che resta il tetto.
--   Le voci del listino (articoli_native, articoli_native_documenti, article_families, article_family_axes, article_family_axis_values, article_family_documents, article_templates, listino_categorie, listino_macrocategorie, listino_griglia, listino_schede_linea, tariffe_aziendali, tariffa_costi_varianti, order_variation_templates, order_variation_template_files, listino_prezzi):
--     inserimento → .2 creare voce
--     attivo/attiva/is_active/deleted_at cambiato, cancellazione → .5 archiviare voce
--     ogni altra modifica → .3 modificare voce
--   preventivo_impostazioni (le regole dei prezzi): ogni scrittura → .3
--   I modelli (quote_templates, modelli_libreria_azienda, computo_modelli): ogni scrittura → .6
--   .4 importare: l'importazione scrive le stesse righe di «creare»; il «nega»
--      lo applica l'interfaccia, il database ferma comunque chi non può creare.
--   .1 consultare negata ferma tutte le scritture. Le letture non cambiano: il
--      listino lo leggono preventivi, commesse e rapportini; la pagina la nasconde
--      l'interfaccia.
-- listino_macrocategoria_fields non ha l'azienda: resta col permesso nativo.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_listino_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_listino_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_listino_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_pricing.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_pricing.%' AND grant_check IS NOT NULL)<>6 THEN
  RAISE EXCEPTION 'Listino: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 6 azioni.
CREATE FUNCTION private.authorization_listino_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,6)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_pricing.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_listino_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_listino_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_pricing.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_pricing.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_listino_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_listino_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_listino_denied(private.authorization_listino_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sul listino non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_listino_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_listino_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 archivio constant text[]:=ARRAY['attivo','attiva','is_active','deleted_at'];
 cambiate text[];
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME IN('quote_templates','modelli_libreria_azienda','computo_modelli') THEN
  IF TG_OP<>'INSERT' THEN PERFORM private.authorization_listino_assert(OLD.company_id,6);END IF;
  IF TG_OP<>'DELETE' THEN PERFORM private.authorization_listino_assert(NEW.company_id,6);END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_TABLE_NAME='preventivo_impostazioni' THEN
  IF TG_OP<>'INSERT' THEN PERFORM private.authorization_listino_assert(OLD.company_id,3);END IF;
  IF TG_OP<>'DELETE' THEN PERFORM private.authorization_listino_assert(NEW.company_id,3);END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_OP='INSERT' THEN PERFORM private.authorization_listino_assert(NEW.company_id,2);RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_listino_assert(OLD.company_id,5);RETURN OLD;END IF;
 IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  PERFORM private.authorization_listino_assert(OLD.company_id,3);END IF;
 cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k
  WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k AND k NOT IN('updated_at','updated_by'));
 IF cambiate&&archivio THEN PERFORM private.authorization_listino_assert(azienda,5);END IF;
 IF EXISTS(SELECT 1 FROM unnest(cambiate)k WHERE k<>ALL(archivio)) THEN PERFORM private.authorization_listino_assert(azienda,3);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_listino_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_listino ON public.articoli_native;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.articoli_native
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.articoli_native_documenti;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.articoli_native_documenti
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.article_families;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.article_families
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.article_family_axes;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.article_family_axes
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.article_family_axis_values;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.article_family_axis_values
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.article_family_documents;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.article_family_documents
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.article_templates;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.article_templates
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.listino_categorie;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.listino_categorie
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.listino_macrocategorie;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.listino_macrocategorie
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.listino_griglia;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.listino_griglia
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.listino_schede_linea;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.listino_schede_linea
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.tariffe_aziendali;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.tariffe_aziendali
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.tariffa_costi_varianti;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.tariffa_costi_varianti
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.order_variation_templates;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.order_variation_templates
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.order_variation_template_files;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.order_variation_template_files
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.listino_prezzi;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.listino_prezzi
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.preventivo_impostazioni;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.preventivo_impostazioni
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.quote_templates;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.quote_templates
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.modelli_libreria_azienda;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.modelli_libreria_azienda
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
DROP TRIGGER IF EXISTS zz_authorization_listino ON public.computo_modelli;
CREATE TRIGGER zz_authorization_listino BEFORE INSERT OR UPDATE OR DELETE ON public.computo_modelli
 FOR EACH ROW EXECUTE FUNCTION private.authorization_listino_guard();
COMMIT;
