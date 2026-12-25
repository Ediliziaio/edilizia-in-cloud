-- Finite source commands reused by Costs, received invoices and their panels.
-- Native accounting/account/SAL/receipt rules remain in their exact bodies.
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
DO $source_commands$
DECLARE s record;p pg_proc%rowtype;d text;gate text;prefix text;copy text;f regprocedure;
BEGIN
 FOR s IN SELECT *FROM(VALUES
 ('private.pagamento_costo_annulla_dedicato(uuid,timestamptz)',ARRAY['cf88d9aef6f08a6cde9dbccbf3a8baa2'],true,'4','p.company_id','authorization_payments_remove_cost_native'),
 ('private.registra_pagamenti_costi_autorizzato(uuid[],date,boolean)',ARRAY['777c449d0e9eee8873b4b75144482751'],true,'batch','azienda','authorization_payments_batch_native'),
 ('public.collega_pagamento_sal_fattura(uuid,uuid)',ARRAY['74541f3a01f2167ebcf69884d51b441d'],false,'5','c.company_id','authorization_payments_link_sal_native')
 )v(sig,hashes,definer,activity,company_expr,new_name)LOOP
  f:=s.sig::regprocedure;SELECT *INTO STRICT p FROM pg_proc WHERE oid=f;
  IF md5(p.prosrc)<>ALL(s.hashes) OR(s.definer IS NOT NULL AND p.prosecdef IS DISTINCT FROM s.definer)THEN RAISE EXCEPTION 'Payment source command drift:% (%)',f,md5(p.prosrc)USING ERRCODE='55000';END IF;
  -- Cost/SAL commands derive the actual company only after reading their
  -- native source. Fresh checks run at that exact existing gate, before noop.
  gate:=CASE WHEN s.activity='batch'THEN 'CASE WHEN p_storno THEN ''can_manage_payments.4''ELSE ''can_manage_payments.2''END'ELSE quote_literal('can_manage_payments.'||s.activity)END;
  d:=pg_get_functiondef(f);
  IF s.company_expr='p_company'THEN d:=regexp_replace(d,'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(p_company,''can_manage_payments.5'');\n','i');
  ELSIF s.activity='batch'THEN d:=replace(d,'  perform public.spesa_pagamento_autorizza(azienda);','  PERFORM public.authorization_payments_write_check(azienda,'||gate||');'||E'\n  perform public.spesa_pagamento_autorizza(azienda);');
  ELSE d:=replace(d,'perform public.spesa_pagamento_autorizza('||s.company_expr||');','PERFORM public.authorization_payments_write_check('||s.company_expr||','||gate||');perform public.spesa_pagamento_autorizza('||s.company_expr||');');END IF;
  IF d=pg_get_functiondef(f)THEN RAISE EXCEPTION 'Payment source gate missing' USING ERRCODE='55000';END IF;
  EXECUTE d;
  IF(to_jsonb((SELECT x FROM pg_proc x WHERE oid=f))-'prosrc')IS DISTINCT FROM(to_jsonb(p)-'prosrc')THEN RAISE EXCEPTION 'Payment source native metadata changed' USING ERRCODE='55000';END IF;
  IF s.new_name IS NOT NULL THEN
   copy:=regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||s.new_name);
   IF NOT s.definer THEN copy:=replace(copy,E' LANGUAGE plpgsql\n',E' LANGUAGE plpgsql\n SECURITY DEFINER\n');END IF;
   copy:=replace(copy,'private.puo_gestire_pagamenti_costi(p.company_id,false)','public.authorization_payments_effective(p.company_id,''can_manage_payments.4'')');
   copy:=replace(copy,'private.puo_gestire_pagamenti_costi(azienda,true)','public.authorization_payments_effective(azienda,'||gate||')');
   copy:=replace(copy,'public.storna_pagamenti_costo(cid,p_data)','private.authorization_payments_reverse_spend_native(cid,p_data)');
   copy:=replace(copy,'public.registra_pagamento_costo(cid,gen_random_uuid(),null,p_data)','private.authorization_payments_spend_account_native(cid,gen_random_uuid(),null,p_data,''bonifico'',null)');
   copy:=replace(copy,'public.annulla_saldo_fattura_ricevuta(','private.authorization_payments_reverse_supplier_native(');
   EXECUTE copy;f:=to_regprocedure('private.'||s.new_name||'('||oidvectortypes(p.proargtypes)||')');
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO eic_payments_executor',f);
  END IF;
 END LOOP;
END $source_commands$;
-- Bank split confirmation is a commercial-factory dispatcher whose body names
-- its own oid (prod 905c, a different hash on every replay). The dispatcher is
-- left untouched; the check goes at the top of both exact implementations
-- (raw definer and rls invoker), which carry the native body 85a1 unchanged
-- since 20290316140000 in production and in the replay.
DO $bank_split$
DECLARE target regprocedure;row_before pg_proc%rowtype;d text;n int:=0;
BEGIN
 FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni('public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)'::regprocedure)LOOP
  SELECT *INTO STRICT row_before FROM pg_proc WHERE oid=target;
  IF md5(row_before.prosrc)<>'85a18eee45cf26eaf149f62295a6f27e'THEN
   RAISE EXCEPTION 'Payment source command drift:public.bank_conferma_ripartizione(uuid,uuid,jsonb,text) (%)',md5(row_before.prosrc)USING ERRCODE='55000';END IF;
  d:=regexp_replace(pg_get_functiondef(target),'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(p_company,''can_manage_payments.5'');\n','i');
  IF d=pg_get_functiondef(target)THEN RAISE EXCEPTION 'Payment source gate missing' USING ERRCODE='55000';END IF;
  EXECUTE d;
  IF(to_jsonb((SELECT p FROM pg_proc p WHERE oid=target))-'prosrc')IS DISTINCT FROM(to_jsonb(row_before)-'prosrc')THEN RAISE EXCEPTION 'Payment source native metadata changed' USING ERRCODE='55000';END IF;
  n:=n+1;
 END LOOP;
 IF n<>2 THEN RAISE EXCEPTION 'Payment source command drift:public.bank_conferma_ripartizione(uuid,uuid,jsonb,text) (% implementations)',n USING ERRCODE='55000';END IF;
END $bank_split$;
-- Exact owner callback for received-payment reversal: native certificate,
-- rates, dates, closed periods and financial row triggers remain unchanged.
DO $supplier_reverse$
DECLARE target regprocedure;row_before pg_proc%rowtype;d text;copied boolean:=false;
BEGIN
 FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni('public.annulla_saldo_fattura_ricevuta(uuid,uuid)'::regprocedure)LOOP
  SELECT *INTO STRICT row_before FROM pg_proc WHERE oid=target;
  -- Anche lo storno privato deve usare il giorno italiano di 20300117140000.
  IF md5(row_before.prosrc) NOT IN ('ec90ed306b0bc7594be0eb7cb55f2467','bdad605fdf6670be31ed697d760d3ffc') THEN RAISE EXCEPTION 'Supplier payment reversal drift (%)',md5(row_before.prosrc) USING ERRCODE='55000';END IF;
  d:=regexp_replace(pg_get_functiondef(target),'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(f.company_id,''can_manage_payments.4'');\n','i');EXECUTE d;
  IF(to_jsonb((SELECT p FROM pg_proc p WHERE oid=target))-'prosrc')IS DISTINCT FROM(to_jsonb(row_before)-'prosrc')THEN RAISE EXCEPTION 'Supplier reversal metadata changed' USING ERRCODE='55000';END IF;
  IF row_before.prosecdef THEN
   d:=replace(d,$old$'Storno saldo fattura ricevuta', movimento.amount, current_date,$old$,
                 $new$'Storno saldo fattura ricevuta', movimento.amount, (now() at time zone 'Europe/Rome')::date,$new$);
   d:=regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_payments_reverse_supplier_native');EXECUTE d;
   REVOKE ALL ON FUNCTION private.authorization_payments_reverse_supplier_native(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_payments_reverse_supplier_native(uuid,uuid)TO eic_payments_executor;copied:=true;
  END IF;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Supplier reversal owner callback missing' USING ERRCODE='55000';END IF;
END $supplier_reverse$;
CREATE FUNCTION public.authorization_payments_remove_cost(c uuid,m uuid,version timestamptz)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE cost uuid;
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.4');
 SELECT cost_id INTO cost FROM public.prima_nota_entries WHERE id=m AND company_id=c;
 -- A source-only scalar getter is used below when PN consultation is absent.
 IF cost IS NULL THEN SELECT p.cost_id INTO cost FROM private.authorization_payments_cost_payment_parent(c,m)p;END IF;
 IF cost IS NULL OR public.authorization_payments_source(c,'cost',cost)IS NOT TRUE THEN RAISE EXCEPTION 'Cost payment unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_payments_remove_cost_native(m,version);
END $fn$;
CREATE FUNCTION private.authorization_payments_cost_payment_parent(c uuid,m uuid)
RETURNS TABLE(cost_id uuid)LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT p.cost_id FROM public.prima_nota_entries p WHERE p.id=m AND p.company_id=c AND p.direction='uscita'AND p.cost_id IS NOT NULL
  AND auth.uid()IS NOT NULL AND public.user_can_access_company(c)AND NOT public.utente_bloccato()
$fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_cost_payment_parent(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_payments_cost_payment_parent(uuid,uuid)TO eic_payments_executor;
CREATE FUNCTION public.authorization_payments_batch(c uuid,ids uuid[],payment_date date DEFAULT CURRENT_DATE,reversal boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE id uuid;
BEGIN
 PERFORM public.authorization_payments_write_check(c,CASE WHEN reversal THEN 'can_manage_payments.4'ELSE 'can_manage_payments.2'END);
 IF cardinality(ids)NOT BETWEEN 1 AND 100 OR array_position(ids,NULL)IS NOT NULL THEN RAISE EXCEPTION 'Invalid cost list' USING ERRCODE='22023';END IF;
 FOREACH id IN ARRAY ids LOOP IF public.authorization_payments_source(c,'cost',id)IS NOT TRUE THEN RAISE EXCEPTION 'Cost source unavailable' USING ERRCODE='42501';END IF;END LOOP;
 PERFORM private.authorization_payments_batch_native(ids,payment_date,reversal);
END $fn$;
CREATE FUNCTION public.authorization_payments_link_sal(c uuid,cost uuid,payment uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.5');
 IF public.authorization_payments_source(c,'cost',cost)IS NOT TRUE THEN RAISE EXCEPTION 'Cost source unavailable' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_payments_link_sal_native(payment,cost);
END $fn$;
DO $facades$DECLARE f record;BEGIN
 GRANT CREATE ON SCHEMA public TO eic_payments_executor;
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname=ANY(ARRAY['authorization_payments_remove_cost','authorization_payments_batch','authorization_payments_link_sal'])LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO eic_payments_executor',f.signature);
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;REVOKE CREATE ON SCHEMA public FROM eic_payments_executor;
END $facades$;
COMMIT;
