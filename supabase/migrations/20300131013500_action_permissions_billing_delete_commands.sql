-- Draft removal8 and issued-but-never-delivered annulment3 are separate.
-- Fiscal state, evidence and full-series counter rules retain their native SQL.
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
CREATE ROLE eic_billing_delete_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_billing_delete_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_billing_delete_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_delete_executor;
CREATE FUNCTION private.authorization_billing_remove_manage(c uuid,t text,s text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF t='ddt' THEN RETURN public.puo_gestire_documento_fiscale(c,t);END IF;
 RETURN private.authorization_billing_allowed(private.authorization_build_snapshot(auth.uid(),c),c,
  CASE WHEN s='bozza' THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END,public.puo_gestire_documento_fiscale(c,t));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_remove_manage(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_remove_manage(uuid,text,text) TO eic_billing_delete_executor,eic_billing_edit_executor;
DO $never_delivered$
DECLARE ingresso regprocedure;entrata record;guardia record;inv record;oggetto record;nativo record;
 registro_count integer:=0;registro_impl text;registro_originale text;suffissi text[];suffisso text;
 diretta boolean;definition text;
BEGIN
 ingresso:=to_regprocedure('public.documento_fattura_mai_uscita(public.documenti_fiscali)');
 if ingresso is null then raise exception 'Guardia fatture emesse mancante'using errcode='55000';end if;
 select*into strict entrata from pg_proc where oid=ingresso;
 -- Il registro live serializza il tipo composito senza schema. Non risolvere
 -- quelle stringhe con search_path vuoto: riconosci solo le quattro grafie
 -- equivalenti di QUESTA firma, poi verifica l'intero confine del factory.
 if to_regclass('private.commercial_rpc_versions')is not null then
  select count(*),min(implementation),min(original_definition)
  into registro_count,registro_impl,registro_originale from private.commercial_rpc_versions
  where signature=any(array[
   'documento_fattura_mai_uscita(documenti_fiscali)',
   'public.documento_fattura_mai_uscita(documenti_fiscali)',
   'documento_fattura_mai_uscita(public.documenti_fiscali)',
   'public.documento_fattura_mai_uscita(public.documenti_fiscali)']);
 end if;
 diretta:=registro_count=0 and entrata.prosecdef;
 if diretta then
  select p.*,format('%I.%I',n.nspname,p.proname)nome into strict nativo
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=ingresso;
 else
  if registro_count<>1 or registro_impl is distinct from 'conditional_invoker' or entrata.prosecdef
   or coalesce(position('FUNCTION public.documento_fattura_mai_uscita(' in registro_originale),0)=0
   or position('private.commercial_rpc_restricted(' in entrata.prosrc)=0
   or position('current_user<>''authenticated''' in entrata.prosrc)=0 then
   raise exception 'Registro verifica fiscale inatteso'using errcode='55000';end if;
  select array_agg(distinct m[1])into suffissi
  from regexp_matches(entrata.prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 then raise exception 'Delega fiscale ambigua'using errcode='55000';end if;
  suffisso:=suffissi[1];
  select array_agg(distinct m[1])into suffissi
  -- Ramo ristretto o, dopo 20290823151000, corpo ufficiale: stesso suffisso della guardia.
  from regexp_matches(entrata.prosrc,'private[.]commercial_(?:rls|raw)_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 or suffissi[1]<>suffisso then
   raise exception 'Ramo fiscale incompatibile'using errcode='55000';end if;
  select*into strict guardia from pg_proc where oid=to_regprocedure(format('public.commercial_guard_rpc_%s(public.documenti_fiscali)',suffisso));
  select*into strict inv from pg_proc where oid=to_regprocedure(format('private.commercial_rls_rpc_%s(public.documenti_fiscali)',suffisso));
  select p.*,format('%I.%I',n.nspname,p.proname)nome into strict nativo
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.oid=to_regprocedure(format('private.commercial_raw_rpc_%s(public.documenti_fiscali)',suffisso));
  if not guardia.prosecdef or inv.prosecdef or inv.prosrc<>nativo.prosrc
   or position('private.commercial_rpc_assert_legacy(' in guardia.prosrc)=0 then
   raise exception 'Confine fiscale non riconosciuto'using errcode='55000';end if;
  select array_agg(distinct m[1])into suffissi
  from regexp_matches(guardia.prosrc,'private[.]commercial_raw_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 or suffissi[1]<>suffisso then
   raise exception 'Guardia fiscale incompatibile'using errcode='55000';end if;
  for oggetto in select*from pg_proc where oid in(guardia.oid,inv.oid,nativo.oid)loop
   if row(oggetto.proowner,oggetto.proargtypes,oggetto.proallargtypes,oggetto.proargmodes,oggetto.proargnames,oggetto.prorettype,oggetto.proretset)
    is distinct from row(entrata.proowner,entrata.proargtypes,entrata.proallargtypes,entrata.proargmodes,entrata.proargnames,entrata.prorettype,entrata.proretset)then
    raise exception 'Firma fiscale incompatibile'using errcode='55000';end if;
  end loop;
  -- Dopo 20290823151000 (main) l'ingresso può mandare anche i ristretti al corpo ufficiale, che
  -- main apre ad authenticated/service_role: ammesso solo in quel caso. Mai PUBLIC né anon.
  if exists(select 1 from aclexplode(coalesce(nativo.proacl,acldefault('f',nativo.proowner)))a
    where a.privilege_type='EXECUTE'and a.grantee<>nativo.proowner
     and not(position(format('private.commercial_raw_rpc_%s(',suffisso)in entrata.prosrc)>0
      and a.grantee in(select oid from pg_roles where rolname in('authenticated','service_role'))))then
   raise exception 'Predicato fiscale privato esposto'using errcode='55000';end if;
 end if;
 if not nativo.prosecdef or md5(nativo.prosrc)<>'e7d5793224f32c4f1ca6a923f89a531a'then
  raise exception 'Regola fiscale nativa non riconosciuta'using errcode='55000';end if;
 -- This finite composite discovery is the same checked boundary as180000.
 -- The generic helper resolves registry strings with an empty search_path;
 -- a historical unqualified composite spelling can hide this registered RPC.
 definition:=regexp_replace(pg_get_functiondef(nativo.oid),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_never_delivered_native');
 EXECUTE definition;
 REVOKE ALL ON FUNCTION private.authorization_billing_never_delivered_native(public.documenti_fiscali) FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION private.authorization_billing_never_delivered_native(public.documenti_fiscali) TO eic_billing_delete_executor,eic_billing_edit_executor;
END $never_delivered$;
DO $commands$
DECLARE target regprocedure;body text;definition text;copy_definition text;acl aclitem[];owner oid;mode boolean;copied boolean;spec record;
 counter_sql text;links_sql text;start_at integer;end_at integer;
 old text:='public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo)';
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_elimina_bozza(uuid)','9ed3378d3f2c6092f76d850f6b5c6743','authorization_billing_remove_native'),
  ('public.documento_ripristina(uuid)','22905c640ab4940b9f3712fb91d09a85','authorization_billing_restore_native')
 ) x(signature,fingerprint,new_name) LOOP
  copied:=false;
  FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF md5(body) IS DISTINCT FROM spec.fingerprint OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Fiscal removal/restore native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(target),old,
    '(CASE WHEN v_doc.tipo=''ddt'' THEN true ELSE public.authorization_billing_write_check(v_doc.company_id,'||
    CASE WHEN spec.new_name='authorization_billing_remove_native' THEN 'CASE WHEN v_doc.stato=''bozza'' THEN ''can_view_billing.8'' ELSE ''can_view_billing.3'' END' ELSE '''can_view_billing.3''' END||
    ') END AND '||old||')');
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal removal/restore original privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode OR target=spec.signature::regprocedure THEN
    definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    -- A direct historical definer is copied into the same restricted invoker
    -- used by the wrapped path; original owner/mode/ACL remain unchanged.
    IF mode THEN definition:=regexp_replace(definition,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');END IF;
    IF spec.new_name='authorization_billing_remove_native' THEN
     -- Copy only the exact numeric counter block and evidence-existence test.
     -- They see the complete source graph without returning any invoice DTO.
     start_at:=strpos(body,'    select * into v_ana from public.anagrafica_azienda');
     end_at:=strpos(body,E'  else\n    update public.documenti_fiscali');
     IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Fiscal native counter block missing' USING ERRCODE='55000';END IF;
     counter_sql:=substr(body,start_at,end_at-start_at);
     EXECUTE 'CREATE FUNCTION private.authorization_billing_release_number_native(v_doc public.documenti_fiscali) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='''' AS $counter$ DECLARE '
      ||'c_serie_ft constant text[]:=array[''fattura'',''fattura_pa'',''nota_debito'',''autofattura'',''fattura_riepilogativa'',''reverse_charge_interno'',''integrazione_servizi_estero'',''integrazione_beni_ue'',''integrazione_beni_extra_ue'']; '
      ||'v_ana public.anagrafica_azienda%rowtype;v_serie text[];v_massimo integer;v_liberato boolean:=false; BEGIN '
      ||counter_sql||' RETURN v_liberato;END $counter$';
     REVOKE ALL ON FUNCTION private.authorization_billing_release_number_native(public.documenti_fiscali) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_release_number_native(public.documenti_fiscali) TO eic_billing_delete_executor,eic_billing_edit_executor;
     definition:=replace(definition,counter_sql,'    v_liberato:=private.authorization_billing_release_number_native(v_doc);'||E'\n');
     start_at:=strpos(body,'    if exists (select 1 from public.movimenti_cassa_native');
     end_at:=strpos(body,E' then\n      raise exception');
     IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Fiscal native financial evidence block missing' USING ERRCODE='55000';END IF;
     links_sql:=substr(body,start_at+7,end_at-start_at-7);
     EXECUTE 'CREATE FUNCTION private.authorization_billing_annul_links_native(_document uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='''' AS $links$ SELECT '
      ||replace(links_sql,'v_doc.id','_document')||' $links$';
     REVOKE ALL ON FUNCTION private.authorization_billing_annul_links_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_annul_links_native(uuid) TO eic_billing_delete_executor,eic_billing_edit_executor;
     definition:=replace(definition,substr(body,start_at,end_at-start_at),'    if private.authorization_billing_annul_links_native(v_doc.id)');
     definition:=replace(definition,'public.documento_fattura_mai_uscita(v_doc)','private.authorization_billing_never_delivered_native(v_doc)');
     definition:=replace(definition,old,'private.authorization_billing_remove_manage(v_doc.company_id,v_doc.tipo,v_doc.stato)');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_remove_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_remove_native(uuid) TO eic_billing_delete_executor,eic_billing_edit_executor;
    ELSE
     definition:=replace(definition,old,'private.authorization_billing_edit_manage(v_doc.company_id,v_doc.tipo)');
     EXECUTE definition;
     REVOKE ALL ON FUNCTION private.authorization_billing_restore_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
     GRANT EXECUTE ON FUNCTION private.authorization_billing_restore_native(uuid) TO eic_billing_edit_executor;
    END IF;
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Fiscal removal/restore invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $commands$;
CREATE POLICY authorization_billing_positive_delete ON public.documenti_fiscali FOR UPDATE TO eic_billing_delete_executor
 USING(tipo<>'ddt' AND(stato='bozza' OR(stato='annullata' AND deleted_at IS NOT NULL)) AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.8'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'))
 WITH CHECK(tipo<>'ddt' AND stato='annullata' AND deleted_at IS NOT NULL AND company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.8'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'));
CREATE FUNCTION public.authorization_billing_delete_draft(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.8');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 IF doc.stato='annullata' AND doc.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('id',d,'already_deleted',true);END IF;
 IF doc.stato<>'bozza' OR doc.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Only drafts can be deleted with this action' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_remove_native(d);
END $fn$;
CREATE FUNCTION public.authorization_billing_annul_issued(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc public.documenti_fiscali%rowtype;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 SELECT * INTO doc FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND OR doc.tipo='ddt' OR doc.stato='bozza' THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_remove_native(d);
END $fn$;
CREATE FUNCTION public.authorization_billing_restore(c uuid,d uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 PERFORM 1 FROM public.documenti_fiscali row WHERE id=d AND company_id=c AND tipo<>'ddt' AND public.commercial_ancestor_access(c,to_jsonb(row),'view') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_billing_restore_native(d);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_delete_executor,eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_delete_draft(uuid,uuid) OWNER TO eic_billing_delete_executor;
ALTER FUNCTION public.authorization_billing_annul_issued(uuid,uuid) OWNER TO eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_restore(uuid,uuid) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_delete_executor,eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_delete_draft(uuid,uuid),public.authorization_billing_annul_issued(uuid,uuid),public.authorization_billing_restore(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_delete_draft(uuid,uuid),public.authorization_billing_annul_issued(uuid,uuid),public.authorization_billing_restore(uuid,uuid) TO authenticated;
CREATE POLICY authorization_billing_delete ON public.documenti_fiscali AS RESTRICTIVE FOR DELETE TO authenticated
 USING(tipo='ddt' OR public.authorization_billing_write_check(company_id,'can_view_billing.8'));
-- Classify the real state transition, including old RPCs and raw REST. Native
-- financial callbacks that change only paid balances keep their own authority.
CREATE FUNCTION private.authorization_billing_state_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN
  IF auth.uid() IS NOT NULL AND OLD.tipo<>'ddt' AND(public.authorization_billing_context()?OLD.company_id::text) THEN
   PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.8');
  END IF;
  RETURN OLD;
 END IF;
 IF auth.uid() IS NULL OR(OLD.tipo='ddt' AND NEW.tipo='ddt') OR NOT(public.authorization_billing_context()?OLD.company_id::text) THEN RETURN NEW;END IF;
 IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,CASE WHEN OLD.stato='bozza' THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END);
 ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.3');
 ELSIF OLD.stato='bozza' AND NEW.stato='emessa' THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.4');
 ELSIF NEW.stato='in_invio' AND OLD.stato IS DISTINCT FROM NEW.stato THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.5');
 ELSIF OLD.stato='in_invio' AND NEW.stato=ANY(ARRAY['emessa','rifiutata']) THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.6');
 ELSIF NEW.stato='annullata' AND OLD.stato IS DISTINCT FROM NEW.stato THEN
  PERFORM public.authorization_billing_write_check(OLD.company_id,CASE WHEN OLD.stato='bozza' AND OLD.tipo<>ALL(ARRAY['proforma','preventivo']) THEN 'can_view_billing.8' ELSE 'can_view_billing.3' END);
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_state_row() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_billing_state BEFORE UPDATE OR DELETE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION private.authorization_billing_state_row();
DO $content_guard$
DECLARE target regprocedure:='private.authorization_billing_content_row()'::regprocedure;definition text;
 old text:='IF content_changed AND current_user<>''eic_billing_emit_executor'' THEN';
BEGIN
 definition:=pg_get_functiondef(target);
 IF strpos(definition,old)=0 THEN RAISE EXCEPTION 'Fiscal content guard drift' USING ERRCODE='55000';END IF;
 definition:=replace(definition,old,'IF content_changed AND current_user<>''eic_billing_emit_executor'' AND NOT(current_user=''eic_billing_delete_executor'' AND OLD.stato=''bozza'' AND NEW.stato=''annullata'' AND NEW.deleted_at IS NOT NULL) THEN');
 EXECUTE definition;
END $content_guard$;
COMMIT;
