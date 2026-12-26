-- Fiscal editing keeps the original version, VAT, account and issued-document
-- triggers. Only the finite command can supply a positive edit permission.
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
CREATE ROLE eic_billing_edit_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_billing_edit_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_billing_edit_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_edit_executor;
CREATE FUNCTION public.authorization_billing_edit_fields()
RETURNS text[] LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT ARRAY['righe','cliente_snapshot','anagrafica_id','note_documento','note_interne','documento_correlato_id',
 'fattura_riferimento','data_emissione','data_scadenza','metodo_pagamento_codice','iban_pagamento','bic_pagamento',
 'nome_banca','intestatario_conto','sconto_globale_percentuale','sconto_globale_valore','bollo_virtuale','bollo_importo',
 'ritenuta_acconto','ritenuta_aliquota','ritenuta_tipo','ritenuta_causale','cassa_previdenziale','cassa_tipo',
 'cassa_aliquota','cassa_imponibile','cassa_aliquota_iva','cassa_ritenuta','rivalsa_inps','rivalsa_tipo','rivalsa_aliquota',
 'altra_ritenuta','altra_ritenuta_tipo','altra_ritenuta_aliquota','altra_ritenuta_causale','scadenze_pagamento','serie',
 'causale','cig','cup','arrotondamento','data_validita','probabilita_chiusura','testo_intro','testo_conclusivo',
 'esigibilita_iva','allega_pdf_sdi','emesso_in_seguito_a','codice_commessa_convenzione','riferimenti_pa','ufficio_pa_id',
 'ordine_id','ddt_causale_trasporto','ddt_numero_colli','ddt_peso','ddt_aspetto_beni','ddt_porto','ddt_mezzo_trasporto',
 'ddt_data_ora_consegna','ddt_indirizzo_consegna','ddt_vettore','riepilogo_iva','subtotale','imponibile_totale','iva_totale',
 'totale_documento','totale_da_pagare','ritenuta_importo','cassa_importo','rivalsa_importo','altra_ritenuta_importo']::text[];
$fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_edit_fields() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_edit_fields() TO authenticated,service_role;
CREATE FUNCTION private.authorization_billing_edit_manage(c uuid,t text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF t='ddt' THEN RETURN public.puo_gestire_documento_fiscale(c,t);END IF;
 RETURN private.authorization_billing_allowed(private.authorization_build_snapshot(auth.uid(),c),c,'can_view_billing.3',public.puo_gestire_documento_fiscale(c,t));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_edit_manage(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_edit_manage(uuid,text) TO eic_billing_edit_executor;
DO $edit_native$
DECLARE target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;copied boolean:=false;
 old text:='IF NOT public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) THEN';
BEGIN
 FOR target IN SELECT funzione FROM private.authorization_rpc_implementazioni('public.documento_fiscale_aggiorna(uuid,jsonb)'::regprocedure) LOOP
  SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
  -- The historical body retains six comment lines absent from the live copy.
  IF md5(body) NOT IN('bccf10b89f4b5fcd9ea932ad3fc38f22','95cca21794c2259248bf0fb440487bc8') OR strpos(body,old)=0 THEN
   RAISE EXCEPTION 'Fiscal edit native drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
  definition:=replace(pg_get_functiondef(target),old,
   'IF (v_doc.tipo<>''ddt'' AND NOT public.authorization_billing_write_check(v_doc.company_id,''can_view_billing.3'')) OR NOT public.puo_gestire_documento_fiscale(v_doc.company_id, v_doc.tipo) THEN');
  EXECUTE definition;
  IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
   RAISE EXCEPTION 'Fiscal edit native privileges changed' USING ERRCODE='55000';END IF;
  IF NOT mode THEN
   definition:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_billing_edit_native');
   definition:=replace(definition,'public.puo_gestire_documento_fiscale(', 'private.authorization_billing_edit_manage(');
   EXECUTE definition;
   REVOKE ALL ON FUNCTION private.authorization_billing_edit_native(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_billing_edit_native(uuid,jsonb) TO eic_billing_edit_executor;
   copied:=true;
  END IF;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Fiscal edit invoker missing' USING ERRCODE='55000';END IF;
END $edit_native$;
CREATE POLICY authorization_billing_positive_edit ON public.documenti_fiscali FOR UPDATE TO eic_billing_edit_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.3'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.3'->>'granted')::boolean,false)
  AND public.commercial_ancestor_access(company_id,to_jsonb(documenti_fiscali),'view'));
-- Native rejection audit stays in the transaction when it returns ok:false.
GRANT INSERT ON public.documenti_fiscali_storico TO eic_billing_edit_executor;
CREATE POLICY authorization_billing_edit_refusal ON public.documenti_fiscali_storico FOR INSERT TO eic_billing_edit_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND operazione='update' AND esito='rifiutata');
CREATE FUNCTION public.authorization_billing_edit(c uuid,d uuid,expected bigint,patch jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE original public.documenti_fiscali%rowtype;result jsonb;updated public.documenti_fiscali%rowtype;reference uuid;
BEGIN
 IF auth.uid() IS NULL OR c IS NULL OR d IS NULL OR expected IS NULL OR expected<1 THEN RAISE EXCEPTION 'Invalid fiscal edit' USING ERRCODE='22023';END IF;
 IF patch IS NULL OR jsonb_typeof(patch)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(patch) k WHERE k<>'stato' AND k<>ALL(public.authorization_billing_edit_fields())) THEN
  RAISE EXCEPTION 'Fiscal edit field not allowed' USING ERRCODE='22023';END IF;
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.3');
 SELECT * INTO original FROM public.documenti_fiscali WHERE id=d AND company_id=c AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Fiscal document unavailable' USING ERRCODE='42501';END IF;
 IF original.tipo='ddt' THEN RAISE EXCEPTION 'Use the native warehouse document command' USING ERRCODE='42501';END IF;
 IF original.version IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Fiscal document changed' USING ERRCODE='PT409';END IF;
 IF patch?'stato' AND(original.tipo<>ALL(ARRAY['preventivo','proforma']) OR patch->>'stato'<>ALL(ARRAY['accettata','annullata'])) THEN
  RAISE EXCEPTION 'Use the native fiscal state command' USING ERRCODE='42501';END IF;
 IF patch?'ordine_id' AND patch->'ordine_id' IS DISTINCT FROM to_jsonb(original.ordine_id) THEN
  reference:=nullif(patch->>'ordine_id','')::uuid;
  IF reference IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id=reference AND company_id=c) THEN
   RAISE EXCEPTION 'Fiscal order source unavailable' USING ERRCODE='42501';END IF;
 END IF;
 IF patch?'documento_correlato_id' AND patch->'documento_correlato_id' IS DISTINCT FROM to_jsonb(original.documento_correlato_id) THEN
  reference:=nullif(patch->>'documento_correlato_id','')::uuid;
  IF reference IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=reference AND company_id=c AND deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Fiscal related source unavailable' USING ERRCODE='42501';END IF;
 END IF;
 result:=private.authorization_billing_edit_native(d,patch||jsonb_build_object('version',original.version,'updated_at',clock_timestamp()));
 IF result->>'ok'<>'true' THEN RETURN jsonb_build_object('saved',false,'motivo',result->>'motivo');END IF;
 SELECT * INTO updated FROM public.documenti_fiscali WHERE id=d AND company_id=c AND deleted_at IS NULL;
 IF NOT FOUND OR updated.version IS DISTINCT FROM expected+1 THEN RAISE EXCEPTION 'Fiscal document changed' USING ERRCODE='PT409';END IF;
 RETURN jsonb_build_object('saved',true,'document',to_jsonb(updated));
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_edit_executor;
ALTER FUNCTION public.authorization_billing_edit(uuid,uuid,bigint,jsonb) OWNER TO eic_billing_edit_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_edit_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_edit(uuid,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_edit(uuid,uuid,bigint,jsonb) TO authenticated;
-- Content is guarded at the row operation, including raw REST and old RPCs.
-- Merely locking a document for a native payment never needs billing editing.
CREATE FUNCTION private.authorization_billing_content_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE before jsonb:=to_jsonb(OLD);after jsonb:=to_jsonb(NEW);field text;content_changed boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR(OLD.tipo='ddt' AND NEW.tipo='ddt') OR NOT(public.authorization_billing_context()?OLD.company_id::text) THEN RETURN NEW;END IF;
 FOREACH field IN ARRAY public.authorization_billing_edit_fields() LOOP
  IF before->field IS DISTINCT FROM after->field THEN content_changed:=true;EXIT;END IF;
 END LOOP;
 IF NEW.stato IS DISTINCT FROM OLD.stato AND OLD.tipo=ANY(ARRAY['preventivo','proforma']) THEN content_changed:=true;END IF;
 IF NEW.numero IS DISTINCT FROM OLD.numero OR NEW.numero_progressivo IS DISTINCT FROM OLD.numero_progressivo OR NEW.anno IS DISTINCT FROM OLD.anno THEN content_changed:=true;END IF;
 IF content_changed AND current_user<>'eic_billing_emit_executor' THEN PERFORM public.authorization_billing_write_check(OLD.company_id,'can_view_billing.3');END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_content_row() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_billing_content BEFORE UPDATE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION private.authorization_billing_content_row();
COMMIT;
