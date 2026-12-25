-- Fresh denials apply to the real native entrypoints before idempotent reads
-- or writes. All original native modes, owners and ACLs are retained.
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
DO $entrypoints$
DECLARE spec record;target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;prefix text;found_entry boolean;targets regprocedure[];clone_name text;clone_sql text;call record;activity_expr text;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
 ('public.registra_incasso_singolo_idempotente(uuid,uuid,uuid,numeric,text,date,text,text)',ARRAY['bbfe23a53c02919d1fdcb976ce6cc285'],'1','p_company','fiscal','p_doc',false),
 ('public.registra_incasso_quote_commesse(uuid,uuid,uuid,numeric,text,date,text,text,jsonb)',ARRAY['3b49fd08ca4c5e5a9c59ddd405150f0c'],'1','p_company','fiscal','p_doc',false),
 ('private.fattura_incasso_idempotente_interno(uuid,uuid,uuid,numeric,text,date,text,text,jsonb)',ARRAY['0df64279669c335e9217341680842e09'],'1','p_company','fiscal','p_doc',false),
 ('private.registra_incasso_base_interna(uuid,uuid,numeric,text,date,text,text)',ARRAY['83c7df65b33086fe05a8963cf36615d0'],'1','p_company_id','fiscal','p_documento_id',false),
 ('public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)',ARRAY['245ffb777727402b82407a1518841ad7'],'1','p_company','invoice','p_invoice',false),
 ('private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)',ARRAY['b1271923722472eed703a73604e6f70f'],'1','p_company','invoice','p_invoice',false),
 ('private.storna_incasso_base_interna(uuid,uuid)',ARRAY['1726803903bcdecded458dd4a1e6776c'],'3','p_company_id','native_receipt','p_movimento_id',false),
 ('private.incasso_prima_nota_attesta(uuid,uuid,uuid)',ARRAY['bf0d74c3a33be5f106ba5dbd27d52992'],'1','(SELECT company_id FROM public.invoice_payments WHERE id=p_payment)','imported_receipt','p_payment',false),
 ('private.storna_incasso_ledger(uuid,uuid)',ARRAY['3c3d225f3128d5c89b90de452bd97bbe'],'3','p_company_id','native_receipt','p_movimento_id',false),
 ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)',ARRAY['9845a637f1057986d97b4b6d9b274a9d','73a90c1426943e34da03d3eb37cfaf5a'],'2','(SELECT company_id FROM public.company_costs WHERE id=p_costo)','cost','p_costo',false),
 ('private.registra_pagamento_costo_con_conto_autorizzato(uuid,uuid,numeric,date,text,text,uuid,uuid)',ARRAY['c521cccfbe8c9c8d4e8d2d0de518f858'],'2','(SELECT company_id FROM public.company_costs WHERE id=p_costo)','cost','p_costo',false),
 ('private.storna_pagamenti_costo_autorizzato(uuid,date)',ARRAY['149eebd3a00fb8a9d192781e05812957','8c25d02577830d47f3efbe3a431de02e'],'4','(SELECT company_id FROM public.company_costs WHERE id=p_costo)','cost','p_costo',false),
 ('public.annulla_pagamento_importata(uuid)',ARRAY['9e34041fe25c4a8b04fe18bed74f83af','03950dbbfe2323e6c7ab9578d92570f9','a7e74f3c31fafd0338c1854e764af106','76522fe28cdb081aff6eb42e43879879'],'3','(SELECT company_id FROM public.invoice_payments WHERE id=p_payment_id)','imported_receipt','p_payment_id',true),
 ('public.registra_bonifico_parlante(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)',ARRAY['2b51bc32ca9bad5c621356bb210a282e'],'1','p_company','fiscal','p_documento',true)
 )x(signature,hashes,activity,company_expr,source_kind,source_expr,wrapped) LOOP
  found_entry:=false;
  IF spec.wrapped THEN SELECT array_agg(funzione) INTO targets FROM private.authorization_rpc_implementazioni(spec.signature::regprocedure);
  ELSE targets:=ARRAY[spec.signature::regprocedure];END IF;
  FOREACH target IN ARRAY targets LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   -- Dopo 20291215134500 il totale include le rate autonome. Verifica
   -- la singola aggiunta letterale nel punto esatto, solo per questo comando.
   -- Il controllo originale resta sul resto del corpo e il DDL conserva la somma.
   IF spec.signature='public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'
      AND strpos(body,'private.quote_rate_autonome(')>0 THEN
     DECLARE
       punto constant text:='pagato:=pagato+v_compensato;';
       esteso constant text:=punto||chr(10)||'pagato:=pagato+(select q.importo from private.quote_rate_autonome(c.company_id,c.id) q);';
       base text:=replace(body,esteso,punto);
     BEGIN
       IF cardinality(string_to_array(body,esteso))<>2 OR replace(base,punto,esteso) IS DISTINCT FROM body THEN
         RAISE EXCEPTION 'Unexpected autonomous payment total' USING ERRCODE='55000';
       END IF;
       body:=base;
     END;
   END IF;
   IF body IS NULL OR md5(body)<>ALL(spec.hashes) THEN RAISE EXCEPTION 'Payment native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   activity_expr:=CASE WHEN spec.signature='public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)' THEN 'CASE WHEN p_banca IS NOT NULL THEN ''can_manage_payments.5'' ELSE ''can_manage_payments.2'' END' ELSE quote_literal('can_manage_payments.'||spec.activity) END;
   prefix:=format(E'\n PERFORM public.authorization_payments_write_check(%s,%s);\n IF auth.uid() IS NOT NULL AND coalesce((public.authorization_payments_context()->(%s)::text->(%s)->>''granted'')::boolean,false) AND public.authorization_payments_source(%s,%L,%s) IS NOT TRUE THEN RAISE EXCEPTION ''Payment source unavailable'' USING ERRCODE=''42501'';END IF;\n',spec.company_expr,activity_expr,spec.company_expr,activity_expr,spec.company_expr,spec.source_kind,spec.source_expr);
   definition:=regexp_replace(pg_get_functiondef(target),'\m(begin)\M','\1'||prefix,'i');
   IF definition=pg_get_functiondef(target) THEN RAISE EXCEPTION 'Payment native entry missing' USING ERRCODE='55000';END IF;
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN RAISE EXCEPTION 'Payment original privileges changed' USING ERRCODE='55000';END IF;
   -- Copy only these fingerprinted finite business implementations.
   clone_name:=CASE split_part(spec.signature,'(',1)
    WHEN 'public.registra_incasso_singolo_idempotente' THEN 'authorization_payments_receive_native'
    WHEN 'public.registra_incasso_quote_commesse' THEN 'authorization_payments_receive_allocations_native'
    WHEN 'private.fattura_incasso_idempotente_interno' THEN 'authorization_payments_receive_inner_native'
    WHEN 'private.registra_incasso_base_interna' THEN 'authorization_payments_receive_base_native'
    WHEN 'private.storna_incasso_base_interna' THEN 'authorization_payments_reverse_base_native'
    WHEN 'private.incasso_prima_nota_attesta' THEN 'authorization_payments_imported_attest_native'
    WHEN 'public.registra_incasso_importato_idempotente' THEN 'authorization_payments_receive_imported_native'
    WHEN 'private.incasso_importato_ricevuta' THEN 'authorization_payments_imported_receipt_native'
    WHEN 'private.storna_incasso_ledger' THEN 'authorization_payments_reverse_native'
    WHEN 'public.registra_pagamento_costo' THEN 'authorization_payments_spend_native'
    WHEN 'private.registra_pagamento_costo_con_conto_autorizzato' THEN 'authorization_payments_spend_account_native'
    WHEN 'private.storna_pagamenti_costo_autorizzato' THEN 'authorization_payments_reverse_spend_native'
    WHEN 'public.annulla_pagamento_importata' THEN CASE WHEN NOT mode THEN 'authorization_payments_reverse_imported_native' END
    WHEN 'public.registra_bonifico_parlante' THEN CASE WHEN NOT mode THEN 'authorization_payments_receive_withholding_native' END END;
   IF clone_name IS NOT NULL THEN
    clone_sql:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||clone_name);
    -- In ordine cronologico main aggiornerà solo i pagamenti nativi.
    -- Anche le copie devono leggere i soli campi banca necessari e usare
    -- il giorno italiano (20291225141000, 20300117131500, 20300117140000).
    FOR call IN SELECT * FROM (VALUES
      ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)',$old$ if p_richiesta is null or p_data is null or p_data>current_date or length(coalesce(p_riferimento,''))>500$old$,$new$ if p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;
 if p_richiesta is null or p_data is null or length(coalesce(p_riferimento,''))>500$new$),
      ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)',$old$v_compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);$old$,$new$v_compensato:=public.anticipi_compensati_costo(c.company_id,c.id,(now() at time zone 'Europe/Rome')::date);$new$),
      ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)',$old$select * into tx from public.bank_transactions where id=p_banca and company_id=c.company_id for update;$old$,$new$select b.id,b.transaction_type,b.currency,b.amount,b.linked_invoice_id,b.linked_installment_id,
         b.linked_scadenza_id,b.reconciliation_status,b.linked_cost_id
    into tx.id,tx.transaction_type,tx.currency,tx.amount,tx.linked_invoice_id,tx.linked_installment_id,
         tx.linked_scadenza_id,tx.reconciliation_status,tx.linked_cost_id
    from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;$new$),
      ('private.storna_pagamenti_costo_autorizzato(uuid,date)',$old$  if p_data is null or p_data > current_date then raise exception 'Data storno non valida'; end if;$old$,$new$  if p_data is null then raise exception 'Data storno non valida'; end if;
  if p_data > (now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;$new$),
      ('private.storna_pagamenti_costo_autorizzato(uuid,date)',$old$pagato := pagato + public.anticipi_compensati_costo(c.company_id,c.id,current_date);$old$,$new$pagato := pagato + public.anticipi_compensati_costo(c.company_id,c.id,(now() at time zone 'Europe/Rome')::date);$new$)
    ) AS patch(signature,prima,dopo) WHERE patch.signature=spec.signature LOOP
     IF strpos(clone_sql,call.dopo)=0 THEN
      IF cardinality(string_to_array(clone_sql,call.prima))<>2 THEN
       RAISE EXCEPTION 'Payment clone anchor changed' USING ERRCODE='55000'; END IF;
      clone_sql:=replace(clone_sql,call.prima,call.dopo);
     END IF;
     IF cardinality(string_to_array(clone_sql,call.dopo))<>2 THEN
      RAISE EXCEPTION 'Payment clone patch mismatch' USING ERRCODE='55000'; END IF;
    END LOOP;
    clone_sql:=regexp_replace(clone_sql,'public[.]puo_incassare_fatture[(]([^)]*)[)]','public.authorization_payments_effective(\1,''can_manage_payments.'||spec.activity||''')','g');
    IF spec.activity IN('2','4') THEN
     clone_sql:=replace(clone_sql,'private.puo_gestire_pagamenti_costi(c.company_id,true)','public.authorization_payments_effective(c.company_id,''can_manage_payments.'||spec.activity||''')');
    END IF;
    FOR call IN SELECT * FROM(VALUES
     ('private.fattura_incasso_idempotente_interno(','private.authorization_payments_receive_inner_native('),
     ('private.registra_incasso_base_interna(','private.authorization_payments_receive_base_native('),
     ('private.storna_incasso_base_interna(','private.authorization_payments_reverse_base_native('),
     ('private.incasso_importato_ricevuta(','private.authorization_payments_imported_receipt_native('),
     ('private.incasso_prima_nota_attesta(','private.authorization_payments_imported_attest_native('),
     ('public.registra_incasso_singolo_idempotente(','private.authorization_payments_receive_native('),
     ('private.fattura_ledger_registra(','private.authorization_payments_ledger_record_native('),
     ('public.scadenze_documento_storna(','private.authorization_payments_due_reverse_native('),
     ('public.documento_stornato_totale(','private.authorization_ledger_credit_native(')
    )v(old_call,new_call) LOOP clone_sql:=replace(clone_sql,call.old_call,call.new_call);END LOOP;
    clone_sql:=replace(clone_sql,'private.incasso_importato_blocca_fattura(','private.authorization_payments_imported_lock_'||spec.activity||'(');
    clone_sql:=regexp_replace(clone_sql,'private[.]fattura_incasso_ambito_legacy[(]([^;]*)[)];','private.authorization_payments_legacy_source(\1,''can_manage_payments.'||spec.activity||''');','g');
    IF clone_name='authorization_payments_reverse_imported_native' THEN
     IF cardinality(string_to_array(clone_sql,'FOR UPDATE OF ip;'))<>2 THEN RAISE EXCEPTION 'Imported reversal row lock drift' USING ERRCODE='55000';END IF;
     -- a7e7/7652: the from-scratch variants already accepted by 20290811200000/210000.
     IF cardinality(string_to_array(clone_sql,'PERFORM private.authorization_payments_imported_lock_3(v_company,v_invoice);'))<>2 THEN RAISE EXCEPTION 'Imported reversal invoice lock drift' USING ERRCODE='55000';END IF;
     clone_sql:=replace(clone_sql,'PERFORM private.authorization_payments_imported_lock_3(v_company,v_invoice);','PERFORM private.authorization_payments_imported_lock_3(v_company,v_invoice);PERFORM private.authorization_payments_imported_payment_lock(v_company,v_invoice,p_payment_id);');
     clone_sql:=replace(clone_sql,'FOR UPDATE OF ip;',';');
    END IF;
    IF clone_name='authorization_payments_spend_native' THEN
     -- Native account payments already use an owner-only finite writer. The
     -- bank variant needs the same callback authority: source/bank visibility
     -- is checked by the non-bypass facade before this private body runs.
     -- Money effects distinguish a new expense2 from existing evidence5.
     clone_sql:=replace(clone_sql,E' LANGUAGE plpgsql\n',E' LANGUAGE plpgsql\n SECURITY DEFINER\n');
     IF cardinality(string_to_array(clone_sql,'from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;'))<>2 THEN RAISE EXCEPTION 'Cost bank row lock drift' USING ERRCODE='55000';END IF;
     clone_sql:=replace(clone_sql,'from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;',E'from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;\n  IF public.authorization_payments_source(c.company_id,''cost'',c.id)IS NOT TRUE OR public.authorization_payments_source(c.company_id,''bank'',p_banca)IS NOT TRUE THEN RAISE EXCEPTION ''Bank source unavailable'' USING ERRCODE=''42501'';END IF;');
    END IF;
    EXECUTE clone_sql;
    EXECUTE format('ALTER FUNCTION private.%I(%s)OWNER TO %I',clone_name,pg_get_function_identity_arguments(target),pg_get_userbyid(owner));
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s)FROM PUBLIC,anon,authenticated,service_role',clone_name,pg_get_function_identity_arguments(target));
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s)TO eic_payments_executor',clone_name,pg_get_function_identity_arguments(target));
   END IF;
   found_entry:=true;
  END LOOP;
  IF NOT found_entry THEN RAISE EXCEPTION 'Payment native unavailable:%',spec.signature USING ERRCODE='55000';END IF;
 END LOOP;
END $entrypoints$;
COMMIT;
