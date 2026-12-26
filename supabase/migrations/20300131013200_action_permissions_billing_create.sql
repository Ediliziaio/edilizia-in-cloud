-- Finite native draft/credit-note construction. Only reviewed invoker bodies
-- receive a bound executor; existing dispatcher/factory and ACLs stay intact.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
-- Rami nativi di una RPC della fabbrica, letti come private.fattura_rpc_implementazioni (main) ma
-- nella forma successiva a 20290823151000_ristretti_ufficio_passaggi_interni: per le funzioni senza
-- dati di vendita l'ingresso manda anche i ristretti al corpo ufficiale (commercial_raw_rpc_N), che
-- main ha aperto ad authenticated. La funzione di main pretende ancora il ramo ristretto
-- nell'ingresso e il corpo chiuso, e rifiuta queste funzioni («Confine RPC inatteso»).
-- Qui: l'ingresso deve chiamare il ramo ristretto OPPURE il corpo ufficiale, con lo stesso
-- suffisso della guardia; il corpo ufficiale non è mai di anon, e può essere di
-- authenticated/service_role solo quando l'ingresso lo usa direttamente. Restituisce sempre i due
-- rami, come main: le copie invoker (*_native) partono dal ramo ristretto. Tutto il resto identico.
-- Prima si chiede a main: la forma nuova si controlla solo se main la rifiuta (55000).
-- Solo proprietario, nessun GRANT; identica in ogni migrazione che la usa (CREATE OR REPLACE).
CREATE OR REPLACE FUNCTION private.authorization_rpc_implementazioni(p_funzione regprocedure)
RETURNS TABLE(funzione regprocedure, ristretta boolean, guardia regprocedure)
LANGUAGE plpgsql SET search_path=''
AS $function$
declare
 originale record; oggetto record; implementazione text; definizione_originale text;
 definizione text; definizione_guardia text; suffissi text[]; suffisso text; firma text;
 guard_oid oid; raw_oid oid; rls_oid oid; usa_ristretto boolean; usa_ufficiale boolean;
 rami regprocedure[]; ristrette boolean[]; guardie regprocedure[]; da_main boolean:=true;
begin
 begin
  select array_agg(x.funzione),array_agg((to_jsonb(x)->>'ristretta')::boolean),array_agg((to_jsonb(x)->>'guardia')::regprocedure)
  into rami,ristrette,guardie
  from private.fattura_rpc_implementazioni(p_funzione) x;
 exception when sqlstate '55000' then da_main:=false;
 end;
 if da_main then
  return query select * from unnest(rami,ristrette,guardie);
  return;
 end if;
 select p.*,n.nspname,pg_get_userbyid(p.proowner) proprietario
 into originale from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.oid=p_funzione;
 if not found or originale.nspname<>'public' or originale.prokind<>'f'
    or originale.proname !~ '^[a-z_][a-z_0-9]*$'
    or originale.proprietario in ('anon','authenticated','service_role') then
  raise exception 'Ingresso RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 if to_regclass('private.commercial_rpc_versions') is not null then
  execute $q$select implementation,original_definition
    from private.commercial_rpc_versions
    where to_regprocedure(case when signature like 'public.%'
      then signature else 'public.'||signature end)=$1$q$
    into implementazione,definizione_originale using p_funzione;
 end if;
 if implementazione is null then
  if originale.prosecdef is not true then
   raise exception 'RPC non registrata e non diretta: %',p_funzione using errcode='55000';
  end if;
  return query select p_funzione,false,null::regprocedure;
  return;
 end if;
 if implementazione<>'conditional_invoker' or originale.prosecdef
    or position(format('FUNCTION public.%I(',originale.proname) in definizione_originale)=0 then
  raise exception 'Registro RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 definizione:=pg_get_functiondef(p_funzione);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'public\.commercial_guard_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 then
  raise exception 'Delega RPC ambigua: %',p_funzione using errcode='55000';
 end if;
 suffisso:=suffissi[1];
 -- Smistamento dei ristretti: ramo ristretto (forma storica) o corpo ufficiale (20290823151000).
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'private\.commercial_(?:rls|raw)_rpc_([0-9]+)\(','g') m;
 usa_ristretto:=position('private'||'.commercial_rls_rpc_'||suffisso||'(' in definizione)>0;
 usa_ufficiale:=position('private'||'.commercial_raw_rpc_'||suffisso||'(' in definizione)>0;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or usa_ristretto=usa_ufficiale
    or position('private.commercial_rpc_restricted(' in definizione)=0
    or position('current_user<>''authenticated''' in definizione)=0 then
  raise exception 'Confine RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 firma:=oidvectortypes(originale.proargtypes);
 guard_oid:=to_regprocedure(format('%I.%I(%s)','public','commercial_guard_rpc_'||suffisso,firma));
 raw_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_raw_rpc_'||suffisso,firma));
 rls_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_rls_rpc_'||suffisso,firma));
 if guard_oid is null or raw_oid is null or rls_oid is null then
  raise exception 'Implementazione RPC mancante: %',p_funzione using errcode='55000';
 end if;
 definizione_guardia:=pg_get_functiondef(guard_oid);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione_guardia,'private\.commercial_raw_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or position('private.commercial_rpc_assert_legacy(' in definizione_guardia)=0 then
  raise exception 'Guardia RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 for oggetto in select p.* from pg_proc p where p.oid in (guard_oid,raw_oid,rls_oid) loop
  if oggetto.proowner<>originale.proowner or oggetto.proargtypes<>originale.proargtypes
     or oggetto.prorettype<>originale.prorettype or oggetto.proretset<>originale.proretset
     or oggetto.proargmodes is distinct from originale.proargmodes
     or oggetto.proallargtypes is distinct from originale.proallargtypes
     or oggetto.proargnames is distinct from originale.proargnames
     or oggetto.prosecdef<>(oggetto.oid<>rls_oid) then
   raise exception 'Firma o privilegi RPC incompatibili: %',oggetto.oid::regprocedure using errcode='55000';
  end if;
 end loop;
 if has_function_privilege('anon',raw_oid,'EXECUTE')
    or (usa_ristretto and (has_function_privilege('authenticated',raw_oid,'EXECUTE')
     or has_function_privilege('service_role',raw_oid,'EXECUTE'))) then
  raise exception 'Implementazione privata RPC esposta: %',raw_oid::regprocedure using errcode='55000';
 end if;
 return query select raw_oid::regprocedure,false,guard_oid::regprocedure
 union all select rls_oid::regprocedure,true,guard_oid::regprocedure;
end
$function$;
DO $revoca$
DECLARE r text;
BEGIN
 REVOKE ALL ON FUNCTION private.authorization_rpc_implementazioni(regprocedure) FROM PUBLIC;
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN('anon','authenticated','service_role') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION private.authorization_rpc_implementazioni(regprocedure) FROM %I',r);
 END LOOP;
END $revoca$;
CREATE ROLE eic_billing_create_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_billing_create_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_billing_create_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_create_executor;
CREATE FUNCTION public.authorization_billing_write_check(_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;native boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_billing.1','can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8']) THEN RAISE EXCEPTION 'Unknown fiscal action' USING ERRCODE='22023';END IF;
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}')) r
  WHERE s.user_id=actor AND s.company_id=_company AND r.key LIKE 'can_view_billing.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN true;END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=_company FOR SHARE;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 native:=coalesce(public.has_permission_for_company(actor,'can_view_billing',_company),false);
 IF NOT private.authorization_billing_allowed(snapshot,_company,'can_view_billing.1',native OR public.user_can_read_accountant_company(_company))
  OR(_action<>'can_view_billing.1' AND(public.utente_sola_lettura(_company) OR NOT private.authorization_billing_allowed(snapshot,_company,_action,native OR public.user_can_write_accountant_company(_company)))) THEN
  RAISE EXCEPTION 'Fiscal operation denied' USING ERRCODE='42501';END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_write_check(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_write_check(uuid,text) TO authenticated,service_role;
CREATE FUNCTION private.authorization_billing_create_manage(_company uuid,_tipo text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE native boolean:=public.puo_gestire_documento_fiscale(_company,_tipo);snapshot jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RETURN false;END IF;
 IF _tipo='ddt' THEN RETURN native;END IF;
 snapshot:=private.authorization_build_snapshot(auth.uid(),_company);
 RETURN private.authorization_billing_allowed(snapshot,_company,CASE WHEN _tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END,native);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_create_manage(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_create_manage(uuid,text) TO eic_billing_create_executor;
DO $natives$
DECLARE spec record;target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;old text;replacement text;clone text;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
 ('public.documento_crea(uuid,jsonb)','0a2bbe4cd518603e0b4556daa8ae0869',
 $old$if not public.puo_gestire_documento_fiscale(p_company_id, v_tipo) then$old$,
 $new$if (v_tipo<>'ddt' AND not public.authorization_billing_write_check(p_company_id,CASE WHEN v_tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END)) OR not public.puo_gestire_documento_fiscale(p_company_id, v_tipo) then$new$,
 'authorization_billing_create_native'),
 ('public.documento_duplica_bozza(uuid,uuid,uuid,jsonb)','69e9e49195f3baf6115295d726f5271b',
 $old$if not found or public.puo_gestire_documento_fiscale(p_company_id, v_tipo) is not true then$old$,
 $new$if not found or (v_tipo<>'ddt' AND not public.authorization_billing_write_check(p_company_id,CASE WHEN v_tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END)) or public.puo_gestire_documento_fiscale(p_company_id, v_tipo) is not true then$new$,
 'authorization_billing_duplicate_native')
 ) s(signature,hash,old_gate,new_gate,new_name) LOOP
  FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF md5(body)<>spec.hash OR strpos(body,spec.old_gate)=0 THEN RAISE EXCEPTION 'Fiscal draft native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(target),spec.old_gate,spec.new_gate);EXECUTE definition;
   IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal draft native privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode THEN
    definition:=pg_get_functiondef(target);
    clone:='private.'||spec.new_name;
    SELECT replace(definition,'CREATE OR REPLACE FUNCTION '||n.nspname||'.'||p.proname||'(', 'CREATE FUNCTION '||clone||'(') INTO definition
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid=target;
    definition:=replace(definition,'public.puo_gestire_documento_fiscale(', 'private.authorization_billing_create_manage(');
    definition:=replace(definition,'public.documento_crea(', 'private.authorization_billing_create_native(');
    EXECUTE definition;
    IF spec.new_name='authorization_billing_create_native' THEN
     REVOKE ALL ON FUNCTION private.authorization_billing_create_native(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_create_native(uuid,jsonb) TO eic_billing_create_executor;
    ELSE
     REVOKE ALL ON FUNCTION private.authorization_billing_duplicate_native(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_duplicate_native(uuid,uuid,uuid,jsonb) TO eic_billing_create_executor;
    END IF;
   END IF;
  END LOOP;
 END LOOP;
END $natives$;
GRANT SELECT,INSERT ON private.documento_copie_richieste TO eic_billing_create_executor;
CREATE POLICY authorization_billing_copy_receipt ON private.documento_copie_richieste TO eic_billing_create_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND autore_id=(SELECT auth.uid()))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND autore_id=(SELECT auth.uid()));
CREATE POLICY authorization_billing_insert ON public.documenti_fiscali AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(CASE WHEN tipo='ddt' THEN true ELSE coalesce(((SELECT public.authorization_billing_context())->company_id::text->CASE WHEN tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END->>'allowed')::boolean,true) END);
CREATE POLICY authorization_billing_create ON public.documenti_fiscali FOR INSERT TO eic_billing_create_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND stato='bozza' AND coalesce(
  ((SELECT public.authorization_billing_context())->company_id::text->CASE WHEN tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'create'));
-- Native empty-draft recovery locks the row, without granting edit3.
CREATE POLICY authorization_billing_create_lock ON public.documenti_fiscali FOR UPDATE TO eic_billing_create_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND stato='bozza' AND coalesce(
  ((SELECT public.authorization_billing_context())->company_id::text->CASE WHEN tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND stato='bozza' AND coalesce(
  ((SELECT public.authorization_billing_context())->company_id::text->CASE WHEN tipo='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END->>'granted')::boolean,false));
-- The native constructor numbers non-fiscal drafts through its unchanged
-- invoker counter. Only this finite executor receives the necessary policy.
CREATE POLICY authorization_billing_profile_create ON public.anagrafica_azienda FOR INSERT TO eic_billing_create_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND EXISTS(SELECT 1 FROM jsonb_each((SELECT public.authorization_billing_context())->company_id::text) r
  WHERE r.key IN('can_view_billing.2','can_view_billing.7') AND(r.value->>'granted')::boolean IS TRUE));
CREATE POLICY authorization_billing_profile_counter ON public.anagrafica_azienda FOR UPDATE TO eic_billing_create_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND EXISTS(SELECT 1 FROM jsonb_each((SELECT public.authorization_billing_context())->company_id::text) r
  WHERE r.key IN('can_view_billing.2','can_view_billing.7') AND(r.value->>'granted')::boolean IS TRUE))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND EXISTS(SELECT 1 FROM jsonb_each((SELECT public.authorization_billing_context())->company_id::text) r
  WHERE r.key IN('can_view_billing.2','can_view_billing.7') AND(r.value->>'granted')::boolean IS TRUE));
CREATE FUNCTION private.authorization_billing_profile_create(_company uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE c record;piva text;cf text;cap text;province text;sdi text;
BEGIN
 IF EXISTS(SELECT 1 FROM public.anagrafica_azienda WHERE company_id=_company) THEN RETURN;END IF;
 SELECT name,vat_number,fiscal_code,legal_address,legal_city,legal_province,legal_postal_code,pec,sdi_code INTO c FROM public.companies WHERE id=_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal company unavailable' USING ERRCODE='42501';END IF;
 piva:=regexp_replace(coalesce(c.vat_number,''),'\D','','g');cf:=upper(btrim(coalesce(c.fiscal_code,'')));
 cap:=regexp_replace(coalesce(c.legal_postal_code,''),'\D','','g');province:=upper(btrim(coalesce(c.legal_province,'')));sdi:=upper(btrim(coalesce(c.sdi_code,'')));
 INSERT INTO public.anagrafica_azienda(company_id,ragione_sociale,partita_iva,codice_fiscale,regime_fiscale,forma_giuridica,indirizzo_via,indirizzo_cap,indirizzo_comune,indirizzo_provincia,indirizzo_nazione,codice_sdi,pec)
 VALUES(_company,coalesce(nullif(btrim(c.name),''),'Da configurare'),CASE WHEN length(piva)=11 THEN piva ELSE '00000000000' END,
  CASE WHEN length(cf) IN(11,16) THEN cf WHEN length(piva)=11 THEN piva ELSE '00000000000' END,'RF01','SRL',coalesce(nullif(btrim(c.legal_address),''),'Da configurare'),
  CASE WHEN length(cap)=5 THEN cap ELSE '00000' END,coalesce(nullif(btrim(c.legal_city),''),'Da configurare'),CASE WHEN length(province)=2 THEN province ELSE 'XX' END,'IT',CASE WHEN length(sdi)=7 THEN sdi END,nullif(btrim(c.pec),''))
 ON CONFLICT(company_id) DO NOTHING;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_profile_create(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_profile_create(uuid) TO eic_billing_create_executor;
CREATE FUNCTION public.authorization_billing_create(_company uuid,_data jsonb,_origin uuid DEFAULT NULL,_request uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE kind text;result jsonb;source uuid;field text;
BEGIN
 IF auth.uid() IS NULL OR jsonb_typeof(_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid fiscal draft' USING ERRCODE='22023';END IF;
 kind:=_data->>'tipo';
 IF _origin IS NOT NULL THEN
  SELECT tipo INTO kind FROM public.documenti_fiscali WHERE id=_origin AND company_id=_company AND deleted_at IS NULL;
  IF NOT FOUND OR _request IS NULL THEN RAISE EXCEPTION 'Fiscal draft source unavailable' USING ERRCODE='42501';END IF;
 END IF;
 IF kind='ddt' THEN RAISE EXCEPTION 'Use the native warehouse document command' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_billing_write_check(_company,CASE WHEN kind='nota_credito' THEN 'can_view_billing.7' ELSE 'can_view_billing.2' END);
 IF nullif(_data->>'importo_pagato','')::numeric IS DISTINCT FROM NULL AND coalesce((_data->>'importo_pagato')::numeric,0)<>0 OR nullif(_data->>'pagato_at','') IS NOT NULL THEN RAISE EXCEPTION 'Draft cannot create a receipt' USING ERRCODE='42501';END IF;
 FOR field IN SELECT key FROM jsonb_each(_data) WHERE key LIKE 'sdi_%' LOOP
  IF _data->field NOT IN('null'::jsonb,'""'::jsonb,'false'::jsonb,'[]'::jsonb) THEN RAISE EXCEPTION 'Draft cannot create a transmission' USING ERRCODE='42501';END IF;
 END LOOP;
 IF nullif(_data->>'ordine_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=(_data->>'ordine_id')::uuid AND o.company_id=_company) THEN RAISE EXCEPTION 'Fiscal order source unavailable' USING ERRCODE='42501';END IF;
 IF nullif(_data->>'documento_correlato_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.documenti_fiscali d WHERE d.id=(_data->>'documento_correlato_id')::uuid AND d.company_id=_company AND d.deleted_at IS NULL) THEN RAISE EXCEPTION 'Fiscal reference unavailable' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_billing_profile_create(_company);
 IF _origin IS NULL THEN result:=private.authorization_billing_create_native(_company,_data);
 ELSE result:=private.authorization_billing_duplicate_native(_company,_origin,_request,_data);END IF;
 RETURN result;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_create_executor;
ALTER FUNCTION public.authorization_billing_create(uuid,jsonb,uuid,uuid) OWNER TO eic_billing_create_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_create_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_create(uuid,jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_create(uuid,jsonb,uuid,uuid) TO authenticated;
COMMIT;
