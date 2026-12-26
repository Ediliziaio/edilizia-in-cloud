-- HR sites are independent from account creation and the company-site book.
-- This candidate is not applied. Readiness is enabled only with the complete
-- server/UI contract; existing rows and legacy flags are never rewritten.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

INSERT INTO private.authorization_actions(action_id,resource,label,area,legacy_view,legacy_edit,mutation,read_only_blocked)
VALUES
 ('trasversale.2.5','Sedi HR e GPS','Creare sede operativa','Persone e organizzazione','canViewPersone','canEditPersone',true,true),
 ('trasversale.2.6','Sedi HR e GPS','Modificare anagrafica sede operativa','Persone e organizzazione','canViewPersone','canEditPersone',true,true),
 ('trasversale.2.7','Sedi HR e GPS','Eliminare sede operativa nei limiti previsti','Persone e organizzazione','canViewPersone','canEditPersone',true,true)
ON CONFLICT(action_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_sedi_grant_eligible(_company,_actor,_scope);
$function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_write_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_hr_sites_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company),false);
$function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_write_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- Only the caller's metadata, initialized once by a SELECT initplan. The
-- inherited fast path does not build the permissions/HR hierarchy snapshot.
CREATE OR REPLACE FUNCTION public.authorization_hr_sites_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;eligible jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND EXISTS(SELECT 1 FROM jsonb_object_keys(s.action_permissions->'actions') k WHERE k LIKE 'trasversale.2.%')) THEN
  RETURN '{"companies":{},"actions":{}}'::jsonb;
 END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 SELECT coalesce(jsonb_object_agg(c.key,private.authorization_hr_sites_eligible(c.key::uuid,actor,'company')),'{}'::jsonb)
 INTO eligible FROM jsonb_each(snapshot->'companies') c;
 RETURN snapshot||jsonb_build_object('hr_sites_eligible',eligible);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_sites_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_sites_context() TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_hr_sites_overlay(_snapshot jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE rule jsonb:=_snapshot->'companies'->_company::text->'policy'->'actions'->_action;
BEGIN
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN true; END IF;
 RETURN public.authorization_allowed(_snapshot,_action,_company,true,
  coalesce((_snapshot->'hr_sites_eligible'->_company::text)::boolean,false),true);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_sites_overlay(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_sites_overlay(jsonb,uuid,text) TO authenticated;

DROP POLICY IF EXISTS authorization_hr_sites_select ON public.hr_sedi;
CREATE POLICY authorization_hr_sites_select ON public.hr_sedi AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_hr_sites_overlay((SELECT public.authorization_hr_sites_context()),company_id,'trasversale.2.1'));
DROP POLICY IF EXISTS authorization_hr_sites_positive_select ON public.hr_sedi;
CREATE POLICY authorization_hr_sites_positive_select ON public.hr_sedi FOR SELECT TO authenticated
 USING(public.authorization_allowed((SELECT public.authorization_hr_sites_context()),'trasversale.2.1',company_id,false,
  coalesce(((SELECT public.authorization_hr_sites_context())->'hr_sites_eligible'->company_id::text)::boolean,false),true));

-- A private, statement-scoped receipt avoids a permission query for every
-- affected HR row. It is not a caller-settable flag or an authorization grant.
CREATE OR REPLACE FUNCTION private.authorization_hr_sites_lock(_company uuid,_actor uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles p WHERE p.id=_actor FOR SHARE;
 PERFORM 1 FROM public.user_roles r WHERE r.user_id=_actor ORDER BY r.role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company FOR SHARE;
 -- These company-scoped actions do not derive authority from HR hierarchy.
 -- Locking all HR rows here would deadlock simultaneous native HR updates.
END $function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_lock(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE UNLOGGED TABLE IF NOT EXISTS private.authorization_hr_sites_frames(
 backend integer NOT NULL,transaction_id bigint NOT NULL,actor uuid,
 relation_id oid NOT NULL,depth integer NOT NULL,snapshot jsonb NOT NULL,
 PRIMARY KEY(backend,transaction_id,relation_id,depth));
ALTER TABLE private.authorization_hr_sites_frames ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_hr_sites_frames FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS private.authorization_hr_sites_imports(
 backend integer NOT NULL,transaction_id bigint NOT NULL,actor uuid NOT NULL,
 site_id uuid NOT NULL,payload jsonb NOT NULL,
 PRIMARY KEY(backend,transaction_id,site_id));
ALTER TABLE private.authorization_hr_sites_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_hr_sites_imports FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_statement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE snapshot jsonb;actor uuid:=private.authorization_request_actor();company uuid;
BEGIN
 IF TG_WHEN='AFTER' THEN
  -- Foreign-key callbacks may run their AFTER statement at another trigger
  -- depth. Pop this relation's innermost frame, preserving any outer frame.
  DELETE FROM private.authorization_hr_sites_frames closing WHERE closing.backend=pg_backend_pid()
   AND closing.transaction_id=txid_current() AND closing.relation_id=TG_RELID
   AND depth=(SELECT max(f.depth) FROM private.authorization_hr_sites_frames f WHERE f.backend=pg_backend_pid()
    AND f.transaction_id=txid_current() AND f.relation_id=TG_RELID);
  RETURN NULL;
 END IF;
 -- Lock only companies with HR-site overrides, in deterministic order. The
 -- snapshot must be built after waiting: a concurrent policy revocation may
 -- otherwise leave the row trigger holding an already superseded decision.
 FOR company IN SELECT s.company_id FROM public.staff_permissions s WHERE s.user_id=actor
  AND EXISTS(SELECT 1 FROM jsonb_object_keys(s.action_permissions->'actions') k WHERE k LIKE 'trasversale.2.%')
  ORDER BY s.company_id LOOP
  PERFORM private.authorization_hr_sites_lock(company,actor);
 END LOOP;
 snapshot:=public.authorization_hr_sites_context();
 -- An empty marker also participates in the stack. It prevents a nested
 -- callback with no overrides from popping an outer authorization frame.
 INSERT INTO private.authorization_hr_sites_frames VALUES(pg_backend_pid(),txid_current(),actor,TG_RELID,pg_trigger_depth(),snapshot);
 RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_statement() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE snapshot jsonb;frame_actor uuid;company uuid;required text[]:='{}';id text;
BEGIN
 SELECT f.snapshot,f.actor INTO snapshot,frame_actor FROM private.authorization_hr_sites_frames f
 WHERE f.backend=pg_backend_pid() AND f.transaction_id=txid_current()
  AND f.relation_id=TG_RELID ORDER BY f.depth DESC LIMIT 1;
 IF snapshot IS NULL OR frame_actor IS DISTINCT FROM private.authorization_request_actor() THEN
  RAISE EXCEPTION 'Verifica della sede non disponibile.' USING ERRCODE='42501';
 END IF;
 IF snapshot->'companies'='{}'::jsonb THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_OP='UPDATE' AND ROW(NEW.id,NEW.company_id) IS DISTINCT FROM ROW(OLD.id,OLD.company_id) THEN
  -- Company identity is not editable through any of these site permissions.
  IF snapshot->'companies' ? OLD.company_id::text OR snapshot->'companies' ? NEW.company_id::text THEN
   RAISE EXCEPTION 'Non puoi spostare la sede o la persona in un’altra azienda.' USING ERRCODE='42501';
  END IF;
 END IF;
 IF TG_TABLE_NAME='hr_profili' THEN
  IF TG_OP='INSERT' AND NEW.sede_id IS NOT NULL OR TG_OP='UPDATE' AND NEW.sede_id IS DISTINCT FROM OLD.sede_id THEN
   required:=ARRAY['trasversale.2.3'];
  END IF;
 ELSE
  IF TG_OP='INSERT' THEN
   IF EXISTS(SELECT 1 FROM private.authorization_hr_sites_imports i WHERE i.backend=pg_backend_pid()
    AND i.transaction_id=txid_current() AND i.actor=auth.uid() AND i.site_id=NEW.id
    AND i.payload=to_jsonb(NEW)-'created_at') THEN required:=ARRAY['trasversale.2.4'];
   ELSE
    required:=ARRAY['trasversale.2.5'];
    IF NEW.lat IS NOT NULL OR NEW.lng IS NOT NULL OR NEW.raggio_mt IS DISTINCT FROM 200 THEN
     required:=array_append(required,'trasversale.2.2');
    END IF;
   END IF;
  ELSIF TG_OP='DELETE' THEN
   required:=ARRAY['trasversale.2.7'];
   IF EXISTS(SELECT 1 FROM public.hr_profili p WHERE p.sede_id=OLD.id) THEN
    RAISE EXCEPTION 'Non puoi eliminare una sede assegnata a profili HR.' USING ERRCODE='23503';
   END IF;
  ELSE
   IF ROW(NEW.lat,NEW.lng,NEW.raggio_mt) IS DISTINCT FROM ROW(OLD.lat,OLD.lng,OLD.raggio_mt) THEN required:=array_append(required,'trasversale.2.2'); END IF;
   IF ROW(NEW.nome,NEW.indirizzo,NEW.citta,NEW.provincia,NEW.cap,NEW.attiva) IS DISTINCT FROM
    ROW(OLD.nome,OLD.indirizzo,OLD.citta,OLD.provincia,OLD.cap,OLD.attiva) THEN required:=array_append(required,'trasversale.2.6'); END IF;
  END IF;
 END IF;
 FOREACH id IN ARRAY required LOOP
  IF NOT public.authorization_hr_sites_overlay(snapshot,company,id) THEN
   RAISE EXCEPTION 'Non sei autorizzato a questa operazione sulla sede HR.' USING ERRCODE='42501';
  END IF;
 END LOOP;
 IF TG_TABLE_NAME='hr_profili' THEN
  IF 'trasversale.2.3'=ANY(required) AND NEW.sede_id IS NOT NULL
   AND snapshot->'companies'->company::text->'policy'->'actions' ? 'trasversale.2.3'
   AND NOT EXISTS(SELECT 1 FROM public.hr_sedi s WHERE s.id=NEW.sede_id AND s.company_id=company) THEN
   RAISE EXCEPTION 'Sede HR non disponibile in questa azienda.' USING ERRCODE='42501';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_row() FROM PUBLIC,anon,authenticated;

DO $block$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['hr_sedi','hr_profili'] LOOP
  EXECUTE format('CREATE TRIGGER authorization_hr_sites_begin BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_hr_sites_statement()',tab);
  EXECUTE format('CREATE TRIGGER authorization_hr_sites_end AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_hr_sites_statement()',tab);
  EXECUTE format('CREATE TRIGGER authorization_hr_sites_row BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_hr_sites_row()',tab);
 END LOOP;
END $block$;

-- Narrow mutation boundary: it can never update a company account, employee
-- salary, permission, or any HR field other than the chosen site assignment.
CREATE OR REPLACE FUNCTION private.authorization_hr_sites_require(_snapshot jsonb,_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();legacy boolean;domain boolean;
BEGIN
 domain:=private.authorization_sedi_eligible(_company,actor,'company');
 legacy:=public.has_permission_for_company(actor,'can_edit_persone',_company);
 IF NOT domain OR public.utente_bloccato() OR coalesce((_snapshot->'companies'->_company::text->>'read_only')::boolean,false)
  OR NOT public.authorization_allowed(_snapshot,_action,_company,legacy,domain,true)
  OR (_snapshot->'companies'->_company::text->'policy'->'actions'->_action->>'decision'='allow'
   AND NOT private.authorization_can_receive_action(_company,actor,_action,
    _snapshot->'companies'->_company::text->'policy'->'actions'->_action->>'scope')) THEN
  RAISE EXCEPTION 'Non sei autorizzato a questa operazione sulla sede HR.' USING ERRCODE='42501';
 END IF;
END $function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_require(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_hr_site_command(_company uuid,_command text,_id uuid DEFAULT NULL,_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();snapshot jsonb;previous public.hr_sedi;next_row public.hr_sedi;
 required text[];action text;entry record;source public.sedi;imported integer:=0;new_id uuid;
 fields text[]:=ARRAY['nome','indirizzo','citta','provincia','cap','lat','lng','raggio_mt','attiva'];
BEGIN
 IF actor IS NULL OR _company IS NULL OR _command IS NULL OR _command NOT IN ('crea','aggiorna','elimina','importa')
  OR jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR NOT private.authorization_sedi_eligible(_company,actor,'company') THEN
  RAISE EXCEPTION 'Richiesta sede HR non valida o non autorizzata.' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_payload) k WHERE NOT k=ANY(fields))
  OR _command IN ('elimina','importa') AND _payload<>'{}'::jsonb
  OR (_command IN ('aggiorna','elimina')) IS DISTINCT FROM (_id IS NOT NULL) THEN
  RAISE EXCEPTION 'Richiesta sede HR non valida.' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('authorization-hr-sites:'||_company::text,0));
 PERFORM private.authorization_hr_sites_lock(_company,actor);
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF _command='importa' THEN
  PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.4');
  IF NOT public.authorization_allowed(snapshot,'trasversale.1.1',_company,
   public.get_my_company_id()=_company,private.authorization_sedi_eligible(_company,actor,'company'),true) THEN
   RAISE EXCEPTION 'Non puoi consultare le sedi aziendali da importare.' USING ERRCODE='42501';
  END IF;
  FOR source IN SELECT s.* FROM public.sedi s WHERE s.company_id=_company AND s.attiva ORDER BY s.id FOR SHARE LOOP
   IF NOT EXISTS(SELECT 1 FROM public.hr_sedi s WHERE s.company_id=_company AND lower(btrim(s.nome))=lower(btrim(source.nome))) THEN
    new_id:=gen_random_uuid();
    INSERT INTO private.authorization_hr_sites_imports VALUES(pg_backend_pid(),txid_current(),actor,new_id,
     jsonb_build_object('id',new_id,'company_id',_company,'nome',source.nome,'indirizzo',source.indirizzo,
      'citta',source.citta,'provincia',source.provincia,'cap',source.cap,'lat',source.lat,'lng',source.lng,'raggio_mt',200,'attiva',true));
    INSERT INTO public.hr_sedi(id,company_id,nome,indirizzo,citta,provincia,cap,lat,lng,raggio_mt,attiva)
     VALUES(new_id,_company,source.nome,source.indirizzo,source.citta,source.provincia,source.cap,source.lat,source.lng,200,true);
    DELETE FROM private.authorization_hr_sites_imports WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND site_id=new_id;
    imported:=imported+1;
   END IF;
  END LOOP;
  RETURN jsonb_build_object('ok',true,'imported',imported);
 END IF;
 IF _id IS NOT NULL THEN
  SELECT * INTO previous FROM public.hr_sedi s WHERE s.id=_id AND s.company_id=_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sede HR non disponibile.' USING ERRCODE='42501'; END IF;
 END IF;
 IF _command='elimina' THEN
  PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.7');
  IF EXISTS(SELECT 1 FROM public.hr_profili p WHERE p.sede_id=_id) THEN
   RAISE EXCEPTION 'Non puoi eliminare una sede assegnata a profili HR. Disattivala o sposta prima i profili.' USING ERRCODE='23503';
  END IF;
  DELETE FROM public.hr_sedi s WHERE s.id=_id AND s.company_id=_company;
  RETURN jsonb_build_object('ok',true,'id',_id);
 END IF;
 FOR entry IN SELECT key,value FROM jsonb_each(_payload) LOOP
  IF entry.key IN ('lat','lng','raggio_mt') THEN
   IF jsonb_typeof(entry.value) NOT IN ('number','null') THEN RAISE EXCEPTION 'Coordinate o raggio non validi.' USING ERRCODE='22023'; END IF;
  ELSIF entry.key='attiva' THEN
   IF jsonb_typeof(entry.value)<>'boolean' THEN RAISE EXCEPTION 'Stato sede non valido.' USING ERRCODE='22023'; END IF;
  ELSIF jsonb_typeof(entry.value) NOT IN ('string','null') THEN RAISE EXCEPTION 'Testo sede non valido.' USING ERRCODE='22023'; END IF;
 END LOOP;
 next_row:=jsonb_populate_record(previous,_payload);
 IF _command='crea' THEN
  next_row.id:=gen_random_uuid();next_row.company_id:=_company;
  next_row.attiva:=coalesce(next_row.attiva,true);next_row.raggio_mt:=coalesce(next_row.raggio_mt,200);
  required:=ARRAY['trasversale.2.5'];
  IF _payload ?| ARRAY['lat','lng','raggio_mt'] THEN required:=array_append(required,'trasversale.2.2'); END IF;
 ELSE
  required:='{}';
  IF _payload ?| ARRAY['lat','lng','raggio_mt'] THEN required:=array_append(required,'trasversale.2.2'); END IF;
  IF _payload ?| ARRAY['nome','indirizzo','citta','provincia','cap','attiva'] THEN required:=array_append(required,'trasversale.2.6'); END IF;
  IF required='{}' THEN required:=ARRAY['trasversale.2.6']; END IF;
 END IF;
 FOREACH action IN ARRAY required LOOP PERFORM private.authorization_hr_sites_require(snapshot,_company,action); END LOOP;
 IF nullif(btrim(next_row.nome),'') IS NULL THEN
  RAISE EXCEPTION 'Nome della sede non valido.' USING ERRCODE='22023';
 END IF;
 IF (_command='crea' OR _payload ?| ARRAY['lat','lng','raggio_mt']) AND (
  (next_row.lat IS NULL)<>(next_row.lng IS NULL) OR next_row.lat NOT BETWEEN -90 AND 90
  OR next_row.lng NOT BETWEEN -180 AND 180 OR next_row.raggio_mt IS NULL OR next_row.raggio_mt NOT BETWEEN 10 AND 5000) THEN
  RAISE EXCEPTION 'Nome, coordinate o raggio della sede non validi.' USING ERRCODE='22023';
 END IF;
 IF _command='crea' THEN
  INSERT INTO public.hr_sedi(id,company_id,nome,indirizzo,citta,provincia,cap,lat,lng,raggio_mt,attiva)
  VALUES(next_row.id,_company,next_row.nome,next_row.indirizzo,next_row.citta,next_row.provincia,next_row.cap,next_row.lat,next_row.lng,next_row.raggio_mt,next_row.attiva);
 ELSE
  UPDATE public.hr_sedi SET nome=next_row.nome,indirizzo=next_row.indirizzo,citta=next_row.citta,provincia=next_row.provincia,
   cap=next_row.cap,lat=next_row.lat,lng=next_row.lng,raggio_mt=next_row.raggio_mt,attiva=next_row.attiva WHERE id=_id AND company_id=_company;
 END IF;
 RETURN jsonb_build_object('ok',true,'id',next_row.id);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_command(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_command(uuid,text,uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_hr_site_assign(_company uuid,_site uuid,_people jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();snapshot jsonb;person public.hr_profili;entry jsonb;changed integer:=0;changed_ids uuid[]:='{}';
BEGIN
 IF actor IS NULL OR _company IS NULL OR jsonb_typeof(_people) IS DISTINCT FROM 'array'
  OR jsonb_array_length(_people) NOT BETWEEN 1 AND 1000 OR EXISTS(
   SELECT 1 FROM jsonb_array_elements(_people) e WHERE jsonb_typeof(e) IS DISTINCT FROM 'object'
    OR jsonb_typeof(e->'id') IS DISTINCT FROM 'string' OR NOT(e ? 'previous_sede_id')
    OR jsonb_typeof(e->'previous_sede_id') NOT IN ('string','null')
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(e) k WHERE k NOT IN ('id','previous_sede_id')))
  OR (SELECT count(DISTINCT e->>'id') FROM jsonb_array_elements(_people) e)<>jsonb_array_length(_people)
  OR NOT private.authorization_sedi_eligible(_company,actor,'company') THEN
  RAISE EXCEPTION 'Assegnazione sede HR non valida.' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('authorization-hr-sites:'||_company::text,0));
 PERFORM private.authorization_hr_sites_lock(_company,actor);
 snapshot:=private.authorization_build_snapshot(actor,_company);
 PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.3');
 IF _site IS NOT NULL THEN
  PERFORM 1 FROM public.hr_sedi s WHERE s.id=_site AND s.company_id=_company FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sede HR non disponibile.' USING ERRCODE='42501'; END IF;
 END IF;
 FOR entry IN SELECT e FROM jsonb_array_elements(_people) e ORDER BY (e->>'id')::uuid LOOP
  SELECT * INTO person FROM public.hr_profili p WHERE p.id=(entry->>'id')::uuid AND p.company_id=_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Persona non disponibile in questa azienda.' USING ERRCODE='42501'; END IF;
  IF person.sede_id IS DISTINCT FROM (entry->>'previous_sede_id')::uuid THEN
   RAISE EXCEPTION 'L’assegnazione è cambiata. Aggiorna l’elenco prima di riprovare.' USING ERRCODE='PT409';
  END IF;
  IF person.sede_id IS DISTINCT FROM _site THEN
   changed_ids:=array_append(changed_ids,person.id);
  END IF;
 END LOOP;
 IF cardinality(changed_ids)>0 THEN
  -- One statement initializes the permission frame once for the whole batch.
  -- Native row callbacks still execute normally for every changed person.
  UPDATE public.hr_profili SET sede_id=_site WHERE company_id=_company AND id=ANY(changed_ids);
  GET DIAGNOSTICS changed=ROW_COUNT;
 END IF;
 RETURN jsonb_build_object('ok',true,'changed',changed);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_assign(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_assign(uuid,uuid,jsonb) TO authenticated;

-- Names are needed to assign people; this does not open personnel records,
-- contacts, salary fields or account creation. Cursor pagination is bounded.
CREATE OR REPLACE FUNCTION public.authorization_hr_site_people(_company uuid,_after uuid DEFAULT NULL,_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();snapshot jsonb;rows jsonb;legacy boolean;
BEGIN
 IF actor IS NULL OR _company IS NULL OR _limit IS NULL OR _limit NOT BETWEEN 1 AND 1000
  OR NOT private.authorization_sedi_eligible(_company,actor,'company') THEN
  RAISE EXCEPTION 'Persone per sede HR non disponibili.' USING ERRCODE='42501';
 END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 legacy:=public.has_permission_for_company(actor,'can_view_persone',_company);
 IF NOT legacy THEN PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.3'); END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]'::jsonb) INTO rows FROM (
  SELECT id,nome,cognome,mansione,sede_id,attivo FROM public.hr_profili
  WHERE company_id=_company AND (_after IS NULL OR id>_after) ORDER BY id LIMIT _limit
 ) p;
 RETURN jsonb_build_object('company_id',_company,'people',rows);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_people(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_people(uuid,uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_delegation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT jsonb_build_object('domain_allowed',private.authorization_hr_sites_write_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',public.has_permission_for_company(auth.uid(),'can_edit_persone',_company));
$function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_hr_sites_read_delegation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT jsonb_build_object('domain_allowed',private.authorization_hr_sites_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',public.get_my_company_id()=_company OR public.has_permission_for_company(auth.uid(),'can_edit_persone',_company));
$function$;
REVOKE ALL ON FUNCTION private.authorization_hr_sites_read_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated;

-- Finite contract verified with the historical HR callbacks, native races,
-- operational projections and the official page. Other resources stay unready.
UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_hr_sites_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_hr_sites_read_delegation_capacity(uuid,text)'::regprocedure
 WHERE action_id='trasversale.2.1';
UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_hr_sites_write_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_hr_sites_delegation_capacity(uuid,text)'::regprocedure
 WHERE action_id IN('trasversale.2.2','trasversale.2.3','trasversale.2.4','trasversale.2.5','trasversale.2.6','trasversale.2.7');

-- Operational references are separate from consulting site configuration.
-- They never return addresses, coordinates, radius, personnel or accounts.
CREATE OR REPLACE FUNCTION private.authorization_hr_site_reference_allowed(_company uuid,_purpose text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();snapshot jsonb;action text;
BEGIN
 -- Use native read authority here, including a platform/secondary-company
 -- session already admitted by the original HR policy. New grants still pass
 -- the stricter office-membership contract in hr_sites_require below.
 IF actor IS NULL OR _company IS NULL OR coalesce(public.utente_bloccato(),true)
  OR public.utente_e_cliente_esterno() THEN RETURN false; END IF;
 IF _purpose='clock' THEN
  -- The native field clock accepts the actor's company; the native HR kiosk
  -- may additionally operate in a company authorized by its HR capability.
  RETURN public.get_my_company_id()=_company OR public.has_permission_for_company(actor,'can_edit_persone',_company);
 ELSIF _purpose='hr' THEN
  IF public.has_permission_for_company(actor,'can_edit_persone',_company)
   OR public.has_permission_for_company(actor,'can_view_persone',_company) THEN RETURN true; END IF;
  snapshot:=private.authorization_build_snapshot(actor,_company);
  FOREACH action IN ARRAY ARRAY['trasversale.2.2','trasversale.2.3','trasversale.2.6','trasversale.2.7'] LOOP
   BEGIN
    PERFORM private.authorization_hr_sites_require(snapshot,_company,action);
    RETURN true;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
 END IF;
 RETURN false;
END $function$;
REVOKE ALL ON FUNCTION private.authorization_hr_site_reference_allowed(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_hr_site_references(_company uuid,_purpose text,_after uuid DEFAULT NULL,_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE rows jsonb;
BEGIN
 IF _company IS NULL OR _purpose IS NULL OR _purpose NOT IN ('clock','hr') OR _limit IS NULL OR _limit NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'Richiesta riferimenti sede non valida.' USING ERRCODE='22023';
 END IF;
 IF NOT private.authorization_hr_site_reference_allowed(_company,_purpose) THEN
  RAISE EXCEPTION 'Riferimenti sede non disponibili.' USING ERRCODE='42501';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]'::jsonb) INTO rows FROM (
  SELECT id,nome,attiva FROM public.hr_sedi WHERE company_id=_company
   AND (_purpose='hr' OR attiva IS NOT FALSE) AND (_after IS NULL OR id>_after) ORDER BY id LIMIT _limit
 ) s;
 RETURN jsonb_build_object('company_id',_company,'purpose',_purpose,'rows',rows);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_references(uuid,text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_references(uuid,text,uuid,integer) TO authenticated;

-- An independent mutation grant can load only the fields it edits. Denying
-- full consultation never exposes the other field group through this path.
CREATE OR REPLACE FUNCTION public.authorization_hr_site_edit_context(_company uuid,_site uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE snapshot jsonb;site public.hr_sedi;details boolean:=false;gps boolean:=false;fields jsonb;
BEGIN
 IF auth.uid() IS NULL OR _company IS NULL OR _site IS NULL THEN
  RAISE EXCEPTION 'Sede non disponibile.' USING ERRCODE='42501'; END IF;
 snapshot:=private.authorization_build_snapshot(auth.uid(),_company);
 BEGIN PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.6');details:=true;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM private.authorization_hr_sites_require(snapshot,_company,'trasversale.2.2');gps:=true;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF NOT(details OR gps) THEN RAISE EXCEPTION 'Modifica sede non autorizzata.' USING ERRCODE='42501'; END IF;
 SELECT * INTO site FROM public.hr_sedi s WHERE s.id=_site AND s.company_id=_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sede non disponibile.' USING ERRCODE='42501'; END IF;
 fields:=jsonb_build_object('id',site.id,'nome',site.nome);
 IF details THEN fields:=fields||jsonb_build_object('indirizzo',site.indirizzo,'citta',site.citta,
  'provincia',site.provincia,'cap',site.cap,'attiva',coalesce(site.attiva,true));END IF;
 IF gps THEN fields:=fields||jsonb_build_object('lat',site.lat,'lng',site.lng,'raggio_mt',site.raggio_mt); END IF;
 RETURN jsonb_build_object('company_id',_company,'details',details,'gps',gps,'site',fields);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_edit_context(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_edit_context(uuid,uuid) TO authenticated;

-- A display hint for the existing clock, never a clock-write authorization.
-- Supplied coordinates are measurements, not actor/scope claims. The actual
-- clock still runs its original position, consent and persistence checks.
CREATE OR REPLACE FUNCTION public.authorization_hr_site_position(_company uuid,_lat double precision,_lng double precision)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE site record;
BEGIN
 IF _company IS NULL OR _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN
  RAISE EXCEPTION 'Posizione non valida.' USING ERRCODE='22023';
 END IF;
 IF NOT private.authorization_hr_site_reference_allowed(_company,'clock') THEN
  RAISE EXCEPTION 'Verifica sede non disponibile.' USING ERRCODE='42501';
 END IF;
 SELECT s.id,s.nome INTO site FROM public.hr_sedi s WHERE s.company_id=_company AND s.attiva IS NOT FALSE
  AND s.lat BETWEEN -90 AND 90 AND s.lng BETWEEN -180 AND 180
  AND 6371000*2*asin(sqrt(least(1::double precision,greatest(0::double precision,
   power(sin(radians(s.lat-_lat)/2),2)+cos(radians(_lat))*cos(radians(s.lat))*power(sin(radians(s.lng-_lng)/2),2)))))
   <=CASE WHEN coalesce(s.raggio_mt,0)=0 THEN 200 ELSE s.raggio_mt END
  ORDER BY s.id LIMIT 1;
 RETURN jsonb_build_object('company_id',_company,'in_sede',site.id IS NOT NULL,
  'sede',CASE WHEN site.id IS NULL THEN NULL ELSE jsonb_build_object('id',site.id,'nome',site.nome) END);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_hr_site_position(uuid,double precision,double precision) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_hr_site_position(uuid,double precision,double precision) TO authenticated;

COMMIT;
