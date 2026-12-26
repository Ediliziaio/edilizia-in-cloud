-- Only PN's bounded group command receives a finite bank closure. Original
-- dispatchers, RLS, native source gates and their ACLs remain unchanged.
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
DO $owner_callbacks$
DECLARE spec record;target regprocedure;body text;definition text;owner oid;acl aclitem[];
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('private.bank_operativa_access(uuid,boolean)','3206659fc161cbc440d734cfa543d38b','authorization_ledger_bank_access_native'),
  ('private.bank_reverse_difference(uuid)','b622ee368a482dddc06cbf78b43574b6','authorization_ledger_bank_difference_native')
 ) x(signature,fingerprint,new_name) LOOP
  target:=spec.signature::regprocedure;
  SELECT prosrc,proowner,proacl INTO body,owner,acl FROM pg_proc WHERE oid=target AND prosecdef;
  -- 20290823151000 (main) concede di proposito EXECUTE ad authenticated sugli aiuti dello
  -- schema private, che PostgREST non espone: i rami invoker li chiamano. Qui non si allarga
  -- niente: l'originale resta com'è, la copia nasce chiusa (solo l'esecutore finito).
  IF md5(body) IS DISTINCT FROM spec.fingerprint OR has_function_privilege('anon',target,'EXECUTE')
   OR (SELECT pronamespace<>'private'::regnamespace FROM pg_proc WHERE oid=target) THEN
   RAISE EXCEPTION 'Ledger bank owner callback drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
  definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);EXECUTE definition;
  EXECUTE format('ALTER FUNCTION private.%I(%s) OWNER TO %I',spec.new_name,pg_get_function_identity_arguments(target),pg_get_userbyid(owner));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(target));
  EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO eic_ledger_reversal_executor',spec.new_name,pg_get_function_identity_arguments(target));
  IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosrc FROM pg_proc WHERE oid=target) IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Ledger bank original owner callback changed' USING ERRCODE='55000';END IF;
 END LOOP;
END $owner_callbacks$;
DO $invoker_callbacks$
DECLARE spec record;branch record;body text;definition text;copied boolean;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.bank_scollega_pagamento(uuid)','8af36b1966867faffd9520cc867b8601','authorization_ledger_bank_payment_native'),
  ('public.scollega_riga_ripartita(uuid)','3942c40a28c29355598413714646fab0','authorization_ledger_bank_split_native')
 ) x(signature,fingerprint,new_name) LOOP
  copied:=false;
  FOR branch IN SELECT * FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc INTO body FROM pg_proc WHERE oid=branch.funzione AND NOT prosecdef;
   IF body IS NULL THEN CONTINUE;END IF;
   IF md5(body) IS DISTINCT FROM spec.fingerprint THEN RAISE EXCEPTION 'Ledger bank invoker drift: % (%)',branch.funzione,md5(body) USING ERRCODE='55000';END IF;
   definition:=regexp_replace(pg_get_functiondef(branch.funzione),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
   definition:=replace(definition,'private.bank_operativa_access(','private.authorization_ledger_bank_access_native(');
   definition:=replace(definition,'private.bank_reverse_difference(','private.authorization_ledger_bank_difference_native(');
   definition:=replace(definition,'public.bank_scollega_pagamento(','private.authorization_ledger_bank_payment_native(');
   EXECUTE definition;
   EXECUTE format('REVOKE ALL ON FUNCTION private.%I(uuid) FROM PUBLIC,anon,authenticated,service_role',spec.new_name);
   EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(uuid) TO eic_ledger_reversal_executor',spec.new_name);
   copied:=true;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Ledger bank invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $invoker_callbacks$;
DO $group_callback$
DECLARE target regprocedure:='private.authorization_ledger_reverse_group_native(uuid,text)'::regprocedure;body text;definition text;acl aclitem[];owner oid;
 anchor text:='PERFORM public.scollega_riga_ripartita(rec.id);';
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 -- Exact bodies produced by1710 from the two independently pinned native
 -- histories. No unknown caller or global dispatcher is rewritten.
 IF md5(body) NOT IN('5c6c4f99146b672a05753ed2f0f690d0','55dcdecadb06482f7a033c35ff036902') OR cardinality(string_to_array(body,anchor))<>2 THEN
  RAISE EXCEPTION 'Ledger bounded group callback drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=replace(pg_get_functiondef(target),anchor,'PERFORM private.authorization_ledger_bank_split_native(rec.id);');EXECUTE definition;
 IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger group callback privileges changed' USING ERRCODE='55000';END IF;
END $group_callback$;
-- Capture the complete bank set as opaque IDs; the finite executor must then
-- see and lock every reconciliation through its ordinary authenticated RLS.
CREATE FUNCTION private.authorization_ledger_group_bank_links(c uuid,g uuid)
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF EXISTS(SELECT 1 FROM public.bank_reconciliations r JOIN public.prima_nota_entries e
  ON e.gruppo_id=g AND e.bank_transaction_id=r.transaction_id AND(r.prima_nota_id=e.id OR(e.movimento_id IS NOT NULL AND r.movimento_id=e.movimento_id))
  WHERE r.unmatched_at IS NULL AND(r.company_id IS DISTINCT FROM c OR e.company_id IS DISTINCT FROM c)) THEN
  RAISE EXCEPTION 'Bank source tenant differs' USING ERRCODE='42501';END IF;
 RETURN ARRAY(SELECT DISTINCT r.id FROM public.bank_reconciliations r JOIN public.prima_nota_entries e
  ON e.gruppo_id=g AND e.company_id=c AND e.bank_transaction_id=r.transaction_id AND(r.prima_nota_id=e.id OR(e.movimento_id IS NOT NULL AND r.movimento_id=e.movimento_id))
  WHERE r.company_id=c AND r.unmatched_at IS NULL ORDER BY r.id);
END $fn$;
CREATE FUNCTION private.authorization_ledger_group_bank_done(c uuid,ids uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT NOT EXISTS(SELECT 1 FROM unnest(ids) wanted(id) LEFT JOIN public.bank_reconciliations r ON r.id=wanted.id AND r.company_id=c WHERE r.id IS NULL OR r.unmatched_at IS NULL);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_group_bank_links(uuid,uuid),private.authorization_ledger_group_bank_done(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_ledger_group_bank_links(uuid,uuid),private.authorization_ledger_group_bank_done(uuid,uuid[]) TO eic_ledger_reversal_executor;
DO $finite_bank_set$
DECLARE target regprocedure:='public.authorization_ledger_reverse_group(uuid,text)'::regprocedure;definition text;body text;acl aclitem[];owner oid;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND prosecdef;
 IF md5(body) IS DISTINCT FROM '0cd481e8a1fa34278ff42ec00d114141' OR pg_get_userbyid(owner)<>'eic_ledger_reversal_executor' THEN
  RAISE EXCEPTION 'Ledger bank wrapper source drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=pg_get_functiondef(target);
 definition:=replace(definition,'DECLARE company uuid;expected integer;reversed integer;','DECLARE company uuid;expected integer;reversed integer;bank_ids uuid[];bank_id uuid;');
 definition:=replace(definition,' reversed:=private.authorization_ledger_reverse_group_native(p_gruppo,p_motivo);',
  ' bank_ids:=private.authorization_ledger_group_bank_links(company,p_gruppo); FOR bank_id IN SELECT unnest(bank_ids) LOOP PERFORM 1 FROM public.bank_reconciliations WHERE id=bank_id AND company_id=company AND unmatched_at IS NULL FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION ''Bank source unavailable'' USING ERRCODE=''42501''; END IF; END LOOP; '||
  'reversed:=private.authorization_ledger_reverse_group_native(p_gruppo,p_motivo); '||
  'IF private.authorization_ledger_group_bank_done(company,bank_ids) IS NOT TRUE THEN RAISE EXCEPTION ''Bank callback incomplete'' USING ERRCODE=''42501'';END IF;');
 IF strpos(definition,'bank_ids:=')=0 THEN RAISE EXCEPTION 'Ledger bank wrapper call site missing' USING ERRCODE='55000';END IF;
 EXECUTE definition;
 IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner THEN
  RAISE EXCEPTION 'Ledger bank wrapper privileges changed' USING ERRCODE='55000';END IF;
END $finite_bank_set$;
COMMIT;
