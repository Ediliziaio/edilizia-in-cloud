-- Source constructors retain their original invoker business bodies and RLS.
-- Only the nested invoice constructor is bound to the existing finite create2.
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
DO $sources$
DECLARE spec record;target regprocedure;targets regprocedure[];body text;definition text;acl aclitem[];owner oid;mode boolean;copy_sql text;created boolean;
 -- 20291231210000 aggiorna solo la funzione pubblica. La copia privata
 -- deve controllare scadenza e canone anche nell'installazione cronologica.
 contract_anchor constant text := $anchor$raise exception 'Il periodo precede l’inizio del contratto'; end if;$anchor$;
 contract_check constant text := $expiry$
 if p_dal > v_contratto.data_scadenza then raise exception 'Il contratto è scaduto il %: rinnovalo prima di fatturare questo periodo', to_char(v_contratto.data_scadenza, 'DD/MM/YYYY'); end if;
 perform private.manutenzione_libera_canone(p_contratto, p_dal, p_al);$expiry$;
 checked_body text;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_fattura_da_ddt(uuid,uuid,jsonb)','463305357a514c6a96cbe5bbd0703ef1','authorization_billing_ddt_native','p_company_id',''),
  ('public.documento_fattura_da_ddt_multipli(uuid,uuid[],jsonb)','33ef947d34189b002b34227bcdbef265','authorization_billing_ddts_native','p_company_id',''),
  ('public.assistenza_crea_fattura(uuid,jsonb)','13ff56c01e8d4afefbb4928f468e4d98','authorization_billing_ticket_native','v_ticket.company_id',
   '  select * into v_ticket from public.tickets where id = p_ticket for update;'),
  ('public.manutenzione_crea_fattura_canone(uuid,date,date,jsonb)','cf438bc1c71ca3fdc0ccd57952719d2d','authorization_billing_contract_native','v_contratto.company_id',
   ' select * into v_contratto from public.contratti_manutenzione where id=p_contratto for update;')
 )x(signature,fingerprint,new_name,company_expr,source_anchor) LOOP
  created:=false;
  IF spec.new_name='authorization_billing_ddt_native' THEN
   SELECT array_agg(funzione) INTO targets FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure);
  ELSE targets:=ARRAY[spec.signature::regprocedure];END IF;
  FOREACH target IN ARRAY targets LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   checked_body:=body;
   IF spec.new_name='authorization_billing_contract_native' AND md5(body)='d938eccab4d97491a3a1aa99d8d6d218' THEN
    checked_body:=replace(body,contract_anchor||contract_check,contract_anchor);
   END IF;
   IF md5(checked_body) IS DISTINCT FROM spec.fingerprint OR strpos(body,'public.documento_crea(')=0 THEN
    RAISE EXCEPTION 'Fiscal source constructor drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=pg_get_functiondef(target);
   IF spec.source_anchor<>'' THEN
    IF strpos(body,spec.source_anchor)=0 THEN RAISE EXCEPTION 'Fiscal source anchor drift' USING ERRCODE='55000';END IF;
    -- Un PERFORM rimette FOUND a true: fuori da IF FOUND spegnerebbe il «non trovato» che segue.
    definition:=replace(definition,spec.source_anchor,spec.source_anchor||E'\n IF FOUND THEN PERFORM public.authorization_billing_write_check('||spec.company_expr||',''can_view_billing.2''); END IF;');
   ELSE
    IF cardinality(string_to_array(body,'begin'))<>2 THEN RAISE EXCEPTION 'Fiscal source entry changed' USING ERRCODE='55000';END IF;
    definition:=replace(definition,'begin','begin'||E'\n PERFORM public.authorization_billing_write_check('||spec.company_expr||',''can_view_billing.2'');');
   END IF;
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal source privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode OR target=spec.signature::regprocedure THEN
    copy_sql:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    IF mode THEN copy_sql:=regexp_replace(copy_sql,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');END IF;
    copy_sql:=replace(copy_sql,'public.documento_crea(','public.authorization_billing_create(');
    copy_sql:=replace(copy_sql,'public.puo_gestire_documento_fiscale(','private.authorization_billing_create_manage(');
    IF spec.new_name='authorization_billing_contract_native' THEN
     IF strpos(copy_sql,contract_anchor||contract_check)=0 THEN
      copy_sql:=replace(copy_sql,contract_anchor,contract_anchor||contract_check);
     END IF;
     IF cardinality(string_to_array(copy_sql,contract_anchor||contract_check))<>2 THEN
      RAISE EXCEPTION 'Fiscal contract period check missing' USING ERRCODE='55000';END IF;
     IF strpos(body,'public.has_permission(auth.uid(),''can_view_billing'') is not true')=0 THEN RAISE EXCEPTION 'Fiscal contract permission drift' USING ERRCODE='55000';END IF;
     copy_sql:=replace(copy_sql,'public.has_permission(auth.uid(),''can_view_billing'') is not true',
      'private.authorization_billing_create_manage(v_contratto.company_id,''fattura'') is not true');
    END IF;
    EXECUTE copy_sql;
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(target));
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO eic_billing_create_executor',spec.new_name,pg_get_function_identity_arguments(target));
    created:=true;
   END IF;
  END LOOP;
  IF NOT created THEN RAISE EXCEPTION 'Fiscal source invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $sources$;
CREATE POLICY authorization_billing_source_order_link ON public.fattura_ordine FOR INSERT TO eic_billing_create_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.2'->>'granted')::boolean,false)
  AND EXISTS(SELECT 1 FROM public.documenti_fiscali d WHERE d.id=fattura_id AND d.company_id=fattura_ordine.company_id AND d.stato='bozza' AND d.deleted_at IS NULL)
  AND EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=ordine_id AND o.company_id=fattura_ordine.company_id));
CREATE FUNCTION public.authorization_billing_create_source(c uuid,kind text,source uuid,ids uuid[] DEFAULT NULL,data jsonb DEFAULT '{}'::jsonb,options jsonb DEFAULT '{}'::jsonb,period_start date DEFAULT NULL,period_end date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE selected_source uuid;source_company uuid;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.2');
 IF auth.uid() IS NULL OR c IS NULL THEN RAISE EXCEPTION 'Fiscal source unavailable' USING ERRCODE='42501';END IF;
 IF kind IN('ddt','ddts') THEN
  IF NOT public.puo_gestire_documento_fiscale(c,'ddt') THEN RAISE EXCEPTION 'Native DDT management required' USING ERRCODE='42501';END IF;
  IF kind='ddt' THEN ids:=ARRAY[source];END IF;
  IF cardinality(ids) NOT BETWEEN 1 AND 100 OR ids IS NULL THEN RAISE EXCEPTION 'Select valid DDT sources' USING ERRCODE='22023';END IF;
  FOREACH selected_source IN ARRAY ids LOOP
   PERFORM 1 FROM public.documenti_fiscali d WHERE d.id=selected_source AND d.company_id=c AND d.tipo='ddt' AND d.deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'DDT source unavailable' USING ERRCODE='42501';END IF;
  END LOOP;
  IF kind='ddt' THEN RETURN private.authorization_billing_ddt_native(c,source,data);END IF;
  RETURN private.authorization_billing_ddts_native(c,ids,options);
 ELSIF kind='ticket' THEN
  SELECT company_id INTO source_company FROM public.tickets WHERE tickets.id=source FOR UPDATE;
  IF source_company IS DISTINCT FROM c THEN RAISE EXCEPTION 'Ticket source unavailable' USING ERRCODE='42501';END IF;
  RETURN private.authorization_billing_ticket_native(source,data);
 ELSIF kind='contract' THEN
  SELECT company_id INTO source_company FROM public.contratti_manutenzione WHERE contratti_manutenzione.id=source FOR UPDATE;
  IF source_company IS DISTINCT FROM c THEN RAISE EXCEPTION 'Contract source unavailable' USING ERRCODE='42501';END IF;
  RETURN private.authorization_billing_contract_native(source,period_start,period_end,data);
 END IF;
 RAISE EXCEPTION 'Unknown fiscal source' USING ERRCODE='22023';
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_create_executor;
ALTER FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) OWNER TO eic_billing_create_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_create_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) TO authenticated;
COMMIT;
