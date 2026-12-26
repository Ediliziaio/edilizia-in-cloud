-- Finite emission retains native fiscal bodies and source RLS. Only the
-- server-only allocator sees the full numbering series, never invoice DTOs.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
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
CREATE ROLE eic_billing_emit_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_billing_emit_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_billing_emit_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_manage(c uuid,t text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF t='ddt' THEN RETURN public.puo_gestire_documento_fiscale(c,t);END IF;
 RETURN private.authorization_billing_allowed(private.authorization_build_snapshot(auth.uid(),c),c,'can_view_billing.4',public.puo_gestire_documento_fiscale(c,t));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_manage(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_manage(uuid,text) TO eic_billing_emit_executor;
-- Copy the exact existing owner-only series allocator. No ACL on that original
-- function or its counter helper changes; callers cannot execute this clone.
DO $allocator$
DECLARE target regprocedure:='public.documento_numero_nella_serie(uuid,text,integer,integer,uuid)'::regprocedure;body text;definition text;owner oid;acl aclitem[];
BEGIN
 SELECT prosrc,proowner,proacl INTO body,owner,acl FROM pg_proc WHERE oid=target AND prosecdef;
 IF md5(body) NOT IN('2abd5ee3268b6241e647751ad3cabf73','79520ef8b0d69ec4b327650858dd1d74') OR has_function_privilege('authenticated',target,'EXECUTE') THEN
  RAISE EXCEPTION 'Fiscal allocator drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_number_native');EXECUTE definition;
 EXECUTE format('ALTER FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) OWNER TO %I',pg_get_userbyid(owner));
 REVOKE ALL ON FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION private.authorization_billing_number_native(uuid,text,integer,integer,uuid) TO eic_billing_emit_executor,eic_billing_edit_executor;
 IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'Fiscal allocator original privileges changed' USING ERRCODE='55000';END IF;
END $allocator$;
GRANT EXECUTE ON FUNCTION private.authorization_ledger_credit_native(uuid),private.authorization_ledger_credit_sources_native(uuid,uuid) TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_credit(c uuid,d uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 PERFORM private.authorization_ledger_credit_sources_native(c,d);
 RETURN private.authorization_ledger_credit_native(d);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_credit(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_credit(uuid,uuid) TO eic_billing_emit_executor;
DO $natives$
DECLARE spec record;target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;copy_definition text;copied boolean;
 old text:='if not public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) then';
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_emetti(uuid)',ARRAY['29d728009ec2f9c94a215e3831156737','27ecca577ec8543cbc102e160ac52823'],'authorization_billing_emit_native','can_view_billing.4'),
  ('public.documento_assegna_numero(uuid,integer)',ARRAY['744f5c6f7fa6c972e8a2cb2f7bfbd379','b497ab5cb73beb3d4514123f35a5cfe6'],'authorization_billing_assign_native','can_view_billing.3')
 ) x(signature,fingerprints,new_name,action) LOOP
  copied:=false;
  -- Prima si verificano TUTTI i rami, poi si riscrivono: il ramo ristretto si confronta col corpo
  -- ufficiale, che il giro sotto cambia (riscritto per primo, il ristretto non coinciderebbe più).
  IF EXISTS(SELECT 1 FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure) b
   WHERE NOT private.authorization_native_branch_reviewed(b.funzione,spec.signature::regprocedure,spec.fingerprints)) THEN
   RAISE EXCEPTION 'Fiscal emission native drift: %',spec.signature USING ERRCODE='55000';END IF;
  FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF body IS NULL OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Fiscal emission native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(target),old,
    'if (v_doc.tipo<>''ddt'' AND NOT public.authorization_billing_write_check(v_doc.company_id,'||quote_literal(spec.action)||')) OR not public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) then');
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal emission native privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode THEN
    definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    -- Nel ramo ristretto 20290823151000 scrive private.<aiuto>(: si sostituiscono le due forme.
    definition:=regexp_replace(definition,'(public|private)\.documento_numero_nella_serie\(','private.authorization_billing_number_native(','g');
    IF spec.action='can_view_billing.4' THEN
     definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');
     definition:=regexp_replace(definition,'(public|private)\.documento_stornato_totale\(v_fattura\.id\)','private.authorization_billing_emit_credit(v_doc.company_id,v_fattura.id)','g');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_emit_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_native(uuid) TO eic_billing_emit_executor;
    ELSE
     copy_definition:=replace(definition,'authorization_billing_assign_native(','authorization_billing_emit_assign_native(');
     copy_definition:=replace(copy_definition,'can_view_billing.3','can_view_billing.4');
     copy_definition:=replace(copy_definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');EXECUTE copy_definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_emit_assign_native(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_assign_native(uuid,integer) TO eic_billing_emit_executor;
     definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_edit_manage(');EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_assign_native(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_assign_native(uuid,integer) TO eic_billing_edit_executor;
    END IF;
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Fiscal emission invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $natives$;
-- This helper returns no private invoice fields. Its predicates are the two
-- native chronology checks, applied to the complete series before emission.
CREATE FUNCTION private.authorization_billing_series_check(d uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;ana public.anagrafica_azienda%rowtype;series text[];
 fiscal constant text[]:=ARRAY['fattura','fattura_pa','nota_credito','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
BEGIN
 SELECT * INTO doc FROM public.documenti_fiscali WHERE id=d AND deleted_at IS NULL;
 IF NOT FOUND OR doc.tipo<>ALL(fiscal) THEN RETURN;END IF;
 SELECT * INTO ana FROM public.anagrafica_azienda WHERE company_id=doc.company_id;
 series:=CASE WHEN coalesce(ana.nc_serie_condivisa,false) THEN fiscal WHEN doc.tipo='nota_credito' THEN ARRAY['nota_credito'] ELSE array_remove(fiscal,'nota_credito') END;
 IF EXISTS(SELECT 1 FROM public.documenti_fiscali other WHERE other.company_id=doc.company_id AND other.tipo=ANY(series) AND other.anno=doc.anno AND other.id<>doc.id AND other.deleted_at IS NULL AND other.stato NOT IN('bozza','annullata')
  AND((other.numero_progressivo<doc.numero_progressivo AND other.data_emissione>doc.data_emissione) OR(other.numero_progressivo>doc.numero_progressivo AND other.data_emissione<doc.data_emissione))) THEN
  RAISE EXCEPTION 'La data non rispetta la cronologia della serie fiscale.' USING ERRCODE='22023';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_series_check(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_series_check(uuid) TO eic_billing_emit_executor;
CREATE FUNCTION private.authorization_billing_emit_related(c uuid,d uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce(array_agg(id ORDER BY id),'{}'::uuid[]) FROM public.documenti_fiscali WHERE company_id=c AND tipo='ddt' AND ddt_fattura_id=d;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_emit_related(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_related(uuid,uuid) TO eic_billing_emit_executor;
DO $dated$
DECLARE target regprocedure;body text;definition text;acl aclitem[];owner oid;
 old text:='or public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) is not true then';
BEGIN
 FOREACH target IN ARRAY ARRAY['public.documento_emetti_in_data(uuid,date)'::regprocedure,'public.documento_emetti_oggi(uuid)'::regprocedure] LOOP
  SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
  IF md5(body) NOT IN('fab755b9a165787bba79fe73d0b28583','3157313ed12aa436b3e2346ababbf432') OR strpos(body,old)=0 THEN
   RAISE EXCEPTION 'Dated fiscal emission drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
  definition:=replace(pg_get_functiondef(target),old,
   'or(v_doc.tipo<>''ddt'' AND NOT public.authorization_billing_write_check(v_doc.company_id,''can_view_billing.4'')) '||old);EXECUTE definition;
  IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner THEN RAISE EXCEPTION 'Dated fiscal emission privileges changed' USING ERRCODE='55000';END IF;
  IF target='public.documento_emetti_in_data(uuid,date)'::regprocedure THEN
   definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_emit_dated_native');
   definition:=replace(definition,'public.puo_gestire_documento_fiscale(','private.authorization_billing_emit_manage(');
   definition:=replace(definition,'return public.documento_emetti(p_documento_id);',
    'PERFORM private.authorization_billing_emit_assign_native(p_documento_id,NULL); PERFORM private.authorization_billing_series_check(p_documento_id); return private.authorization_billing_emit_native(p_documento_id);');EXECUTE definition;
   REVOKE ALL ON FUNCTION private.authorization_billing_emit_dated_native(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_billing_emit_dated_native(uuid,date) TO eic_billing_emit_executor;
  END IF;
 END LOOP;
END $dated$;
CREATE POLICY authorization_billing_positive_emit ON public.documenti_fiscali FOR UPDATE TO eic_billing_emit_executor
 USING(tipo<>'ddt' AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'granted')::boolean,false) AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'))
 WITH CHECK(tipo<>'ddt' AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'granted')::boolean,false) AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'));
CREATE POLICY authorization_billing_emit_counter_lock ON public.anagrafica_azienda FOR UPDATE TO eic_billing_emit_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'allowed')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.4'->>'allowed')::boolean,false));
CREATE FUNCTION public.authorization_billing_emit(c uuid,d uuid,emission_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;related uuid;ids uuid[];
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Fiscal emission denied' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.4');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND deleted_at IS NULL AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 ids:=private.authorization_billing_emit_related(c,d);
 IF cardinality(ids)>0 AND NOT public.puo_gestire_documento_fiscale(c,'ddt') THEN RAISE EXCEPTION 'DDT source management required' USING ERRCODE='42501';END IF;
 FOREACH related IN ARRAY ids LOOP
  PERFORM 1 FROM public.documenti_fiscali row WHERE id=related AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DDT source unavailable' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN private.authorization_billing_emit_dated_native(d,emission_date);
END $fn$;
CREATE FUNCTION public.authorization_billing_assign_number(c uuid,d uuid,progressive integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;version bigint;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Fiscal editing denied' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 PERFORM 1 FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND tipo<>'ddt' AND deleted_at IS NULL AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 result:=private.authorization_billing_assign_native(d,progressive);
 SELECT row.version INTO version FROM public.documenti_fiscali row WHERE id=d AND company_id=c;
 RETURN result||jsonb_build_object('version',version);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_emit_executor,eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_emit(uuid,uuid,date) OWNER TO eic_billing_emit_executor;
ALTER FUNCTION public.authorization_billing_assign_number(uuid,uuid,integer) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_emit_executor,eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_emit(uuid,uuid,date),public.authorization_billing_assign_number(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_emit(uuid,uuid,date),public.authorization_billing_assign_number(uuid,uuid,integer) TO authenticated;
COMMIT;
