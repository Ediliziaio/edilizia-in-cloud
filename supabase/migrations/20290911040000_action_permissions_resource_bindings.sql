-- Autonomous locations. Inherited access is unchanged; explicit grants use
-- semantic commands, never the entire legacy settings/users permission.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_sedi_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT _scope IN ('legacy','company')
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
 AND (private.authorization_target_in_company(_company,_actor)
   OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text='super_admin'))
 AND NOT (EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text='customer')
   AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text<>'customer'));
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- A grant must be usable by the actual company-area entry role. Field-only
-- workers and firm-accountant sessions have separate layouts/permission
-- sources; a location grant must not silently promote them into the office.
CREATE OR REPLACE FUNCTION private.authorization_sedi_grant_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_sedi_eligible(_company,_actor,_scope)
 AND CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 THEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text IN ('company_admin','company_staff','salesperson','call_center'))
 ELSE EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
  WHERE p.id=_actor AND (r.role::text='super_admin' OR p.company_id=_company AND r.role::text IN ('company_admin','company_staff','salesperson','call_center'))) END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_grant_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_sedi_write_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_sedi_grant_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company),false);
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_write_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_sedi_legacy_write(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT public.has_permission_for_company(_actor,'can_edit_settings',_company)
     OR public.has_permission_for_company(_actor,'can_edit_settings_orders',_company);
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_legacy_write(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_sedi_delegation_capacity(_company uuid,_action text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT jsonb_build_object('domain_allowed',private.authorization_sedi_write_eligible(_company,auth.uid(),'company'),
   'legacy_allowed',private.authorization_sedi_legacy_write(_company,auth.uid()));
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_sedi_read_delegation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT jsonb_build_object('domain_allowed',private.authorization_sedi_grant_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',private.authorization_sedi_eligible(_company,auth.uid(),_scope));
$function$;
REVOKE ALL ON FUNCTION private.authorization_sedi_read_delegation_capacity(uuid,text) FROM PUBLIC,anon,authenticated;

-- Metadata only, computed once by initplans in the policies below. It contains
-- no other person's permissions and cannot be used to impersonate an actor.
CREATE OR REPLACE FUNCTION public.authorization_sedi_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;eligible jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ?| ARRAY['trasversale.1.1','trasversale.1.2','trasversale.1.3','trasversale.1.4','trasversale.1.5','trasversale.1.6']) THEN
  RETURN '{"companies":{},"actions":{}}'::jsonb;
 END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 SELECT coalesce(jsonb_object_agg(c.key,private.authorization_sedi_eligible(c.key::uuid,actor,'company')),'{}'::jsonb)
 INTO eligible FROM jsonb_each(snapshot->'companies') c;
 RETURN snapshot||jsonb_build_object('sedi_eligible',eligible);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_sedi_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_sedi_context() TO authenticated,service_role;

-- Restrictive policies only narrow existing direct writes. A new positive
-- mutation grant never bypasses the semantic RPC, plan checks or primary-site
-- normalization. Internal booking-capacity updates retain their own trigger.
CREATE OR REPLACE FUNCTION public.authorization_sedi_overlay(_snapshot jsonb,_company uuid,_operation text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE ids text[];id text;rule jsonb;domain boolean;
BEGIN
 ids:=CASE _operation
 WHEN 'select' THEN ARRAY['trasversale.1.1']
 WHEN 'insert' THEN ARRAY['trasversale.1.2','trasversale.1.3','trasversale.1.4','trasversale.1.5']
 WHEN 'update' THEN ARRAY['trasversale.1.3','trasversale.1.4','trasversale.1.5']
 WHEN 'delete' THEN ARRAY['trasversale.1.6'] ELSE '{}'::text[] END;
 IF cardinality(ids)=0 THEN RETURN false; END IF;
 FOREACH id IN ARRAY ids LOOP
  rule:=_snapshot->'companies'->_company::text->'policy'->'actions'->id;
  -- No override: preserve every existing policy alternative, including
  -- internal/accountant contexts not granted new operational capabilities.
  IF rule IS NULL OR rule->>'decision'='inherit' THEN CONTINUE; END IF;
  domain:=coalesce((_snapshot->'sedi_eligible'->_company::text)::boolean,false);
  IF NOT public.authorization_allowed(_snapshot,id,_company,true,domain,true) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $function$;
REVOKE ALL ON FUNCTION public.authorization_sedi_overlay(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_sedi_overlay(jsonb,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_sedi_read_overlay(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_request_actor() IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=private.authorization_request_actor() AND NOT coalesce(p.is_blocked,false))
 AND public.authorization_sedi_overlay(public.authorization_sedi_context(),_company,'select');
$function$;
REVOKE ALL ON FUNCTION public.authorization_sedi_read_overlay(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_sedi_read_overlay(uuid) TO authenticated,service_role;

DROP POLICY IF EXISTS authorization_sedi_select ON public.sedi;
CREATE POLICY authorization_sedi_select ON public.sedi AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_sedi_overlay((SELECT public.authorization_sedi_context()),company_id,'select'));
DROP POLICY IF EXISTS authorization_sedi_insert ON public.sedi;
CREATE POLICY authorization_sedi_insert ON public.sedi AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_sedi_overlay((SELECT public.authorization_sedi_context()),company_id,'insert'));
DROP POLICY IF EXISTS authorization_sedi_update ON public.sedi;
CREATE POLICY authorization_sedi_update ON public.sedi AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.authorization_sedi_overlay((SELECT public.authorization_sedi_context()),company_id,'update'))
 WITH CHECK(public.authorization_sedi_overlay((SELECT public.authorization_sedi_context()),company_id,'update'));
DROP POLICY IF EXISTS authorization_sedi_delete ON public.sedi;
CREATE POLICY authorization_sedi_delete ON public.sedi AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.authorization_sedi_overlay((SELECT public.authorization_sedi_context()),company_id,'delete'));
DROP POLICY IF EXISTS authorization_sedi_explicit_read ON public.sedi;
CREATE POLICY authorization_sedi_explicit_read ON public.sedi FOR SELECT TO authenticated USING(
 public.authorization_allowed((SELECT public.authorization_sedi_context()),'trasversale.1.1',company_id,false,
 coalesce(((SELECT public.authorization_sedi_context())->'sedi_eligible'->company_id::text)::boolean,false),true));

CREATE OR REPLACE FUNCTION private.authorization_manage_sede(_company uuid,_id uuid,_command text,_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;legacy boolean;domain boolean;
 old_row public.sedi;next_row public.sedi;result_row public.sedi;data jsonb;key text;v jsonb;
 fields text[]:=ARRAY['nome','tipo','indirizzo','citta','cap','provincia','regione','nazione','telefono','email',
 'responsabile_sede','orari_apertura','note_interne','lat','lng','colore','attiva','principale'];
 required text[];a text;active_count bigint;free_plan boolean;first_site boolean;primary_id uuid;linked text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Non autorizzato: identità non verificata.' USING ERRCODE='42501'; END IF;
 IF _company IS NULL OR _command NOT IN ('crea','aggiorna','disattiva','elimina')
  OR jsonb_typeof(_payload) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'Richiesta sede non valida.' USING ERRCODE='22023';
 END IF;
 IF NOT private.authorization_sedi_eligible(_company,actor,'company') THEN
  RAISE EXCEPTION 'Non autorizzato: accesso alla sede.' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('authorization-sedi:'||_company::text,0));
 PERFORM private.authorization_lock_authority(_company,actor,actor);
 domain:=private.authorization_sedi_eligible(_company,actor,'company');
 IF NOT domain THEN RAISE EXCEPTION 'Non autorizzato: accesso alla sede.' USING ERRCODE='42501'; END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 legacy:=private.authorization_sedi_legacy_write(_company,actor);
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_payload) k WHERE NOT k=ANY(fields)) THEN
  RAISE EXCEPTION 'Campo della sede non valido.' USING ERRCODE='22023';
 END IF;
 data:=_payload;
 FOR key,v IN SELECT e.key,e.value FROM jsonb_each(data) e LOOP
  IF key IN ('attiva','principale') THEN
   IF jsonb_typeof(v) IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Valore sì/no della sede non valido.' USING ERRCODE='22023'; END IF;
  ELSIF key IN ('lat','lng') THEN
   IF jsonb_typeof(v) NOT IN ('number','null') THEN RAISE EXCEPTION 'Coordinate sede non valide.' USING ERRCODE='22023'; END IF;
  ELSE
   IF jsonb_typeof(v) NOT IN ('string','null') THEN RAISE EXCEPTION 'Testo sede non valido.' USING ERRCODE='22023'; END IF;
   IF key='nome' THEN data:=jsonb_set(data,ARRAY[key],coalesce(to_jsonb(regexp_replace(btrim(v#>>'{}'),'\s+',' ','g')),'null'::jsonb));
   ELSE data:=jsonb_set(data,ARRAY[key],coalesce(to_jsonb(nullif(btrim(v#>>'{}'),'')),'null'::jsonb)); END IF;
  END IF;
 END LOOP;
 IF _command='crea' THEN
  IF _id IS NOT NULL THEN RAISE EXCEPTION 'Identificativo non valido per una nuova sede.' USING ERRCODE='22023'; END IF;
  next_row:=jsonb_populate_record(NULL::public.sedi,jsonb_build_object('attiva',true,'principale',false,'colore','#1E3A5F','nazione','Italia')||data);
  required:=ARRAY['trasversale.1.2'];
 ELSE
  SELECT * INTO old_row FROM public.sedi WHERE id=_id AND company_id=_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sede non disponibile.' USING ERRCODE='PT404'; END IF;
  next_row:=jsonb_populate_record(old_row,data);
  required:=CASE _command WHEN 'elimina' THEN ARRAY['trasversale.1.6'] WHEN 'disattiva' THEN ARRAY['trasversale.1.4'] ELSE '{}'::text[] END;
  IF _command IN ('elimina','disattiva') AND data<>'{}'::jsonb THEN RAISE EXCEPTION 'Campi non previsti per questa operazione.' USING ERRCODE='22023'; END IF;
  IF _command='aggiorna' THEN
   IF EXISTS(SELECT 1 FROM jsonb_each(data) e WHERE e.key NOT IN ('attiva','principale') AND e.value IS DISTINCT FROM to_jsonb(old_row)->e.key) THEN required:=required||ARRAY['trasversale.1.3']; END IF;
   IF next_row.attiva IS DISTINCT FROM old_row.attiva THEN required:=required||ARRAY['trasversale.1.4']; END IF;
   IF next_row.principale IS DISTINCT FROM old_row.principale THEN required:=required||ARRAY['trasversale.1.5']; END IF;
   IF data->'principale'='true'::jsonb AND NOT coalesce(old_row.attiva,false) THEN required:=required||ARRAY['trasversale.1.4']; END IF;
  END IF;
 END IF;
 IF cardinality(required)=0 THEN
  -- A no-op is still an edit command, not a way to retrieve a hidden row.
  required:=ARRAY['trasversale.1.3'];
 END IF;
 IF _command='crea' AND NOT next_row.attiva THEN required:=required||ARRAY['trasversale.1.4']; END IF;
 IF _command='crea' AND next_row.principale THEN required:=required||ARRAY['trasversale.1.5']; END IF;
 FOREACH a IN ARRAY required LOOP
  IF snapshot->'companies'->_company::text->'policy'->'actions'->a->>'decision'='allow'
   AND NOT private.authorization_can_receive_action(_company,actor,a,
    snapshot->'companies'->_company::text->'policy'->'actions'->a->>'scope') THEN
   RAISE EXCEPTION 'Non autorizzato: tipo di accesso non compatibile con questa operazione.' USING ERRCODE='42501';
  END IF;
  IF NOT public.authorization_allowed(snapshot,a,_company,legacy,domain,true) THEN
   RAISE EXCEPTION 'Non autorizzato: operazione sulla sede.' USING ERRCODE='42501';
  END IF;
 END LOOP;
 IF _command IN ('crea','aggiorna') THEN
  IF next_row.nome IS NULL OR length(next_row.nome)<2 THEN RAISE EXCEPTION 'Nome sede richiesto' USING ERRCODE='22023'; END IF;
  IF next_row.tipo IS NULL OR next_row.tipo NOT IN ('showroom','magazzino','ufficio','altro') THEN RAISE EXCEPTION 'Tipo sede non valido' USING ERRCODE='22023'; END IF;
  IF next_row.cap IS NOT NULL AND next_row.cap !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'CAP non valido' USING ERRCODE='22023'; END IF;
  IF next_row.provincia IS NOT NULL AND length(next_row.provincia)<>2 THEN RAISE EXCEPTION 'Provincia non valida' USING ERRCODE='22023'; END IF;
  IF next_row.email IS NOT NULL AND next_row.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' THEN RAISE EXCEPTION 'Email sede non valida' USING ERRCODE='22023'; END IF;
  IF next_row.telefono IS NOT NULL AND next_row.telefono !~ '^[+()0-9[:space:].-]{6,30}$' THEN RAISE EXCEPTION 'Telefono sede non valido' USING ERRCODE='22023'; END IF;
  IF next_row.lat NOT BETWEEN -90 AND 90 OR next_row.lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Coordinate sede non valide' USING ERRCODE='22023'; END IF;
  IF next_row.colore IS NOT NULL AND next_row.colore !~ '^#[0-9A-Fa-f]{6}$' THEN RAISE EXCEPTION 'Colore sede non valido' USING ERRCODE='22023'; END IF;
  next_row.provincia:=upper(next_row.provincia);next_row.email:=lower(next_row.email);
  IF EXISTS(SELECT 1 FROM public.sedi s WHERE s.company_id=_company AND s.id IS DISTINCT FROM _id
    AND lower(regexp_replace(btrim(s.nome),'\s+',' ','g'))=lower(next_row.nome)) THEN
   RAISE EXCEPTION 'Esiste già una sede con questo nome' USING ERRCODE='23505';
  END IF;
 END IF;
 IF _command='crea' THEN
  SELECT count(*) INTO active_count FROM public.sedi s WHERE s.company_id=_company AND s.attiva;
  -- Preserve the existing edge's subscription interpretation; changing plan
  -- entitlements or limiting reactivation is a separate business change.
  SELECT count(*)<>1 OR coalesce(bool_or(s.plan_id IS NULL OR s.plan_id::text='free'),true) INTO free_plan
  FROM public.company_subscriptions s WHERE s.company_id=_company AND s.status='active';
  IF free_plan AND active_count>=1 THEN RAISE EXCEPTION 'LIMITE_PIANO' USING ERRCODE='PT403'; END IF;
  first_site:=active_count=0;next_row.principale:=first_site OR next_row.principale;
  IF next_row.principale THEN UPDATE public.sedi SET principale=false WHERE company_id=_company; END IF;
  INSERT INTO public.sedi(company_id,nome,tipo,indirizzo,citta,cap,provincia,colore,attiva,principale,regione,nazione,telefono,email,responsabile_sede,orari_apertura,note_interne,lat,lng)
  VALUES(_company,next_row.nome,next_row.tipo,next_row.indirizzo,next_row.citta,next_row.cap,next_row.provincia,next_row.colore,next_row.attiva,next_row.principale,next_row.regione,next_row.nazione,next_row.telefono,next_row.email,next_row.responsabile_sede,next_row.orari_apertura,next_row.note_interne,next_row.lat,next_row.lng) RETURNING * INTO result_row;
 ELSIF _command='aggiorna' THEN
  IF data->'principale'='true'::jsonb THEN
   -- Selecting an inactive primary site also requires the activation action.
   next_row.attiva:=true;
   UPDATE public.sedi SET principale=false WHERE company_id=_company AND id<>_id;
  END IF;
  IF NOT next_row.attiva THEN next_row.principale:=false; END IF;
  UPDATE public.sedi SET nome=next_row.nome,tipo=next_row.tipo,indirizzo=next_row.indirizzo,citta=next_row.citta,cap=next_row.cap,provincia=next_row.provincia,colore=next_row.colore,attiva=next_row.attiva,principale=next_row.principale,regione=next_row.regione,nazione=next_row.nazione,telefono=next_row.telefono,email=next_row.email,responsabile_sede=next_row.responsabile_sede,orari_apertura=next_row.orari_apertura,note_interne=next_row.note_interne,lat=next_row.lat,lng=next_row.lng
  WHERE id=_id AND company_id=_company RETURNING * INTO result_row;
 ELSIF _command='disattiva' THEN
  UPDATE public.sedi SET attiva=false,principale=false WHERE id=_id AND company_id=_company RETURNING * INTO result_row;
 ELSE
  FOREACH linked IN ARRAY ARRAY['quotes','orders','marketing_contacts','company_costs','invoices'] LOOP
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE company_id=$1 AND sede_id=$2)',linked) INTO first_site USING _company,_id;
   IF first_site THEN RAISE EXCEPTION 'Sede collegata a documenti: disattivala invece di eliminarla' USING ERRCODE='23503'; END IF;
  END LOOP;
  DELETE FROM public.sedi WHERE id=_id AND company_id=_company;
 END IF;
 -- Normalize only the invariant affected by the command, in the same tx.
 SELECT s.id INTO primary_id FROM public.sedi s WHERE s.company_id=_company AND s.attiva AND s.principale ORDER BY s.created_at,s.id LIMIT 1;
 IF primary_id IS NULL THEN SELECT s.id INTO primary_id FROM public.sedi s WHERE s.company_id=_company AND s.attiva ORDER BY s.created_at,s.id LIMIT 1; END IF;
 IF primary_id IS NOT NULL THEN UPDATE public.sedi SET principale=(id=primary_id) WHERE company_id=_company AND attiva AND principale IS DISTINCT FROM (id=primary_id); END IF;
 IF _command='elimina' THEN RETURN jsonb_build_object('ok',true); END IF;
 -- Writes do not grant read access to private notes or the rest of the row.
 IF public.authorization_allowed(snapshot,'trasversale.1.1',_company,true,domain,true) THEN
  SELECT * INTO result_row FROM public.sedi s WHERE s.company_id=_company AND s.id=coalesce(_id,result_row.id);
  RETURN jsonb_build_object('ok',true,'sede',to_jsonb(result_row));
 END IF;
 RETURN jsonb_build_object('ok',true,'sede',jsonb_build_object('id',coalesce(_id,result_row.id)));
END $function$;
REVOKE ALL ON FUNCTION private.authorization_manage_sede(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_manage_sede(_company uuid,_id uuid,_command text,_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Non autorizzato' USING ERRCODE='42501'; END IF;
 RETURN private.authorization_manage_sede(_company,_id,_command,_payload);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_manage_sede(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_manage_sede(uuid,uuid,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_service_manage_sede(_company uuid,_id uuid,_command text,_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $function$ SELECT private.authorization_manage_sede(_company,_id,_command,_payload); $function$;
REVOKE ALL ON FUNCTION public.authorization_service_manage_sede(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_service_manage_sede(uuid,uuid,text,jsonb) TO service_role;

UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_sedi_read_delegation_capacity(uuid,text)'::regprocedure
 WHERE action_id='trasversale.1.1';
UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_sedi_write_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_sedi_delegation_capacity(uuid,text)'::regprocedure
 WHERE action_id IN ('trasversale.1.2','trasversale.1.3','trasversale.1.4','trasversale.1.5','trasversale.1.6');
COMMIT;
