-- Only PN's bounded group command receives a finite bank closure. Original
-- dispatchers, RLS, native source gates and their ACLs remain unchanged.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $owner_callbacks$
DECLARE spec record;target regprocedure;body text;definition text;owner oid;acl aclitem[];
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('private.bank_operativa_access(uuid,boolean)','3206659fc161cbc440d734cfa543d38b','authorization_ledger_bank_access_native'),
  ('private.bank_reverse_difference(uuid)','b622ee368a482dddc06cbf78b43574b6','authorization_ledger_bank_difference_native')
 ) x(signature,fingerprint,new_name) LOOP
  target:=spec.signature::regprocedure;
  SELECT prosrc,proowner,proacl INTO body,owner,acl FROM pg_proc WHERE oid=target AND prosecdef;
  IF md5(body) IS DISTINCT FROM spec.fingerprint OR has_function_privilege('authenticated',target,'EXECUTE') OR has_function_privilege('anon',target,'EXECUTE') THEN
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
  FOR branch IN SELECT * FROM private.fattura_rpc_implementazioni(spec.signature::regprocedure) LOOP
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
