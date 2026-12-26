-- PN selectors keep the source tables' RLS, supplier access and payroll
-- redaction. A PN consultation grant grants no invoice, bank or salary access.
BEGIN;
SET LOCAL lock_timeout = '3s';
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
-- The native credit aggregate is owner-only. A finite, non-bypass executor
-- first reads the document through ordinary caller RLS; native completeness
-- then refuses any credit note whose tenant or commercial sources are hidden.
-- Neither original dependency receives a new grant or a changed body.
CREATE ROLE eic_ledger_source_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_ledger_source_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_ledger_source_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_source_executor;
DO $credit_dependencies$
DECLARE spec record;body text;definition text;acl aclitem[];owner oid;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.documento_stornato_totale(uuid)'::regprocedure,'b76e343ae5d43d19eadc10c0bbb114b1','authorization_ledger_credit_native'),
  ('private.fattura_nc_native_verifica(uuid,uuid)'::regprocedure,'f599ec8e385a0d7b889109f5c90be114','authorization_ledger_credit_sources_native')
 ) x(rpc,fingerprint,new_name) LOOP
  SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=spec.rpc AND prosecdef;
  IF md5(body) IS DISTINCT FROM spec.fingerprint
   OR has_function_privilege('authenticated',spec.rpc,'EXECUTE')
   OR has_function_privilege('anon',spec.rpc,'EXECUTE') THEN
   RAISE EXCEPTION 'Ledger credit dependency drift: % (%)',spec.rpc,md5(body) USING ERRCODE='55000';END IF;
  definition:=regexp_replace(pg_get_functiondef(spec.rpc),'^CREATE OR REPLACE FUNCTION [^(]+',
   'CREATE OR REPLACE FUNCTION private.'||spec.new_name);
  EXECUTE definition;
  EXECUTE format('ALTER FUNCTION private.%I(%s) OWNER TO %I',spec.new_name,pg_get_function_identity_arguments(spec.rpc),pg_get_userbyid(owner));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(spec.rpc));
  EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO eic_ledger_source_executor',spec.new_name,pg_get_function_identity_arguments(spec.rpc));
  IF (SELECT proacl FROM pg_proc WHERE oid=spec.rpc) IS DISTINCT FROM acl
   OR (SELECT proowner FROM pg_proc WHERE oid=spec.rpc)<>owner
   OR (SELECT prosrc FROM pg_proc WHERE oid=spec.rpc) IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Ledger native credit dependency changed' USING ERRCODE='55000';END IF;
 END LOOP;
END $credit_dependencies$;
CREATE FUNCTION public.authorization_ledger_document_credit(p_company uuid,p_documento uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb:=public.authorization_ledger_context();
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato()
  OR NOT public.authorization_ledger_overlay(context,p_company,'can_view_prima_nota.1')
  OR NOT (coalesce((context->p_company::text->'can_view_prima_nota.1'->>'granted')::boolean,false)
   OR public.user_can_write_accountant_company(p_company)
   OR public.has_role(auth.uid(),'super_admin'::public.app_role)
   OR (p_company=public.get_my_company_id() AND(public.e_amministratore_di(p_company)
    OR public.has_permission(auth.uid(),'can_view_prima_nota')))) THEN
  RAISE EXCEPTION 'Non hai il permesso di consultare questa sezione.' USING ERRCODE='42501';END IF;
 -- This function's owner inherits authenticated and cannot bypass RLS.
 -- A forged UUID must pass the same source SELECT as the invoker selector.
 PERFORM 1 FROM public.documenti_fiscali WHERE id=p_documento AND company_id=p_company AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documento non disponibile con i permessi correnti' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_ledger_credit_sources_native(p_company,p_documento);
 RETURN private.authorization_ledger_credit_native(p_documento);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_source_executor;
ALTER FUNCTION public.authorization_ledger_document_credit(uuid,uuid) OWNER TO eic_ledger_source_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_source_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_document_credit(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_document_credit(uuid,uuid) TO authenticated;
DO $readers$
DECLARE spec record;branch record;body text;definition text;acl aclitem[];mode boolean;owner oid;copied boolean;
 old text:=$old$OR NOT (
       public.user_can_write_accountant_company(p_company)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (p_company = public.get_my_company_id() AND (public.e_amministratore_di(p_company)
        OR public.has_permission(auth.uid(), 'can_view_prima_nota'))))$old$;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.prima_nota_documenti_aperti(uuid,text)'::regprocedure,ARRAY['183386399059f4472cbb9ba6715129c1','7f5b5fb19a88f931cb50d3d85e273f7e'],'authorization_ledger_open_documents'),
  -- Seconda impronta ottenuta applicando il solo ordinamento mensilità di 20291228110000.
  ('public.prima_nota_dipendenti(uuid,integer,integer)'::regprocedure,ARRAY['5ddbfdbcec31d454eba47671bfd447b8','34e5fe9420622f1598e03dfe98422f43'],'authorization_ledger_employees')
 ) x(rpc,fingerprints,new_name) LOOP
  copied:=false;
  -- Prima si verificano TUTTI i rami, poi si riscrivono: il ramo ristretto si confronta col corpo
  -- ufficiale, che il giro sotto cambia (riscritto per primo, il ristretto non coinciderebbe più).
  IF EXISTS(SELECT 1 FROM private.authorization_rpc_implementazioni(spec.rpc) b
   WHERE NOT private.authorization_native_branch_reviewed(b.funzione,spec.rpc,spec.fingerprints)) THEN
   RAISE EXCEPTION 'Ledger selector source drift: %',spec.rpc USING ERRCODE='55000';END IF;
  FOR branch IN SELECT * FROM private.authorization_rpc_implementazioni(spec.rpc) LOOP
   SELECT prosrc,proacl,prosecdef,proowner INTO body,acl,mode,owner FROM pg_proc WHERE oid=branch.funzione;
   -- The second document fingerprint retains its two canonical comments.
   IF body IS NULL OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Ledger selector source drift: % (%)',branch.funzione,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(branch.funzione),old,
    'OR NOT public.authorization_ledger_overlay(public.authorization_ledger_context(),p_company,''can_view_prima_nota.1'') '||
    CASE WHEN mode THEN old ELSE replace(old,'OR NOT (',
      'OR NOT (coalesce((public.authorization_ledger_context()->p_company::text->''can_view_prima_nota.1''->>''granted'')::boolean,false) OR ') END);
   IF NOT mode AND spec.new_name='authorization_ledger_open_documents' THEN
    -- The owner-only calculator is deliberately not executable by invokers.
    -- Use its existing authorized source API, which filters visible IDs.
    IF strpos(definition,'private.fatture_ricevute_calcola_saldi(p_company, NULL, NULL)')=0 THEN
     RAISE EXCEPTION 'Ledger supplier balance source changed' USING ERRCODE='55000';END IF;
    definition:=replace(definition,'private.fatture_ricevute_calcola_saldi(p_company, NULL, NULL)',
     'public.fatture_ricevute_saldi(p_company, NULL)');
    -- 20290823151000 scrive private.documento_stornato_totale( nel ramo ristretto: stessi due punti.
    IF (SELECT count(*) FROM regexp_matches(definition,'(public|private)\.documento_stornato_totale\(d\.id\)','g'))<>2 THEN
     RAISE EXCEPTION 'Ledger native credit call sites changed' USING ERRCODE='55000';END IF;
    definition:=regexp_replace(definition,'(public|private)\.documento_stornato_totale\(d\.id\)',
     'public.authorization_ledger_document_credit(p_company,d.id)','g');
   END IF;
   EXECUTE definition;
   IF (SELECT proacl FROM pg_proc WHERE oid=branch.funzione) IS DISTINCT FROM acl
    OR (SELECT proowner FROM pg_proc WHERE oid=branch.funzione)<>owner
    OR (SELECT prosecdef FROM pg_proc WHERE oid=branch.funzione)<>mode THEN
    RAISE EXCEPTION 'Ledger selector privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode THEN
    -- Same native SELECT and its dependent RLS; no privileged proxy.
    definition:=regexp_replace(pg_get_functiondef(branch.funzione),'^CREATE OR REPLACE FUNCTION [^(]+',
      'CREATE OR REPLACE FUNCTION public.'||spec.new_name);
    EXECUTE definition;
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(branch.funzione));
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated',spec.new_name,pg_get_function_identity_arguments(branch.funzione));
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Ledger selector invoker missing: %',spec.rpc USING ERRCODE='55000';END IF;
 END LOOP;
END $readers$;
COMMIT;
