-- Magazzino: quattro strade che muovevano o mostravano merce senza il permesso
-- del magazzino (censimento del 07/12/2026, corpi letti in produzione).
--
--  1. create_warehouse_transfer_atomic, la strada vecchia dei trasferimenti:
--     controllava solo l'azienda. Ora vuole can_edit_warehouse su origine E
--     destinazione (warehouse_can_write_v4: permesso + magazzino consentito).
--  2. apply_inventory_audit_adjustment: rettificava la giacenza col solo
--     controllo dell'azienda. Ora vuole lo stesso permesso sul magazzino
--     dell'articolo.
--  3. materiale_rientro_magazzino: il rientro dal cantiere carica merce in
--     magazzino e chiedeva solo «modifica commesse». Ora vuole anche il
--     permesso di scrittura sul magazzino di arrivo (come lo scarico,
--     materiali_scarica_magazzino, che li chiede già entrambi).
--  4. get_low_stock_alerts e warehouse_scan_lookup mostravano giacenze a
--     chiunque dell'azienda: ora vogliono can_view_warehouse.
--
-- Impatto misurato in produzione prima di chiudere (ultimi 365 giorni):
-- trasferimenti dalla strada vecchia 0, rientri 0, rettifiche 83 in 3 aziende,
-- tutte fatte da chi aveva già can_edit_warehouse. Nessun utente perde un
-- lavoro che stava facendo.
--
-- Le funzioni pubbliche sono dispatcher della fabbrica commerciale e non si
-- toccano: si correggono le implementazioni (raw = proprietario, rls =
-- invoker) ritrovate col risolutore, controllando l'impronta del corpo prima
-- di cambiarlo e lasciando identici proprietario, modo e diritti. Ogni
-- impronta ha due valori ammessi dove serve: il corpo di produzione e quello
-- della ricostruzione da zero (20270616100000, coi commenti). «Dividi tra
-- le fasi» non è toccato: sposta registrazioni tra due righe della stessa
-- commessa, la giacenza non cambia.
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

DO $chiusura$
DECLARE
 spec record; impl record; body_hash text; def text; patched text; acl aclitem[]; owner oid; mode boolean;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.create_warehouse_transfer_atomic(uuid,uuid,uuid,date,text,jsonb)'::regprocedure,
   ARRAY['84ed9359754d66fb630dc2af3eb0104e','fda8bf1b1f74ffbb80ae24d3b6002973'],
   E'\n  INSERT INTO public.warehouse_transfers (',
   E'\n  IF NOT coalesce(public.warehouse_can_write_v4(p_company_id,p_from_warehouse_id),false)\n     OR NOT coalesce(public.warehouse_can_write_v4(p_company_id,p_to_warehouse_id),false) THEN\n    RAISE EXCEPTION ''Non puoi trasferire materiali tra questi magazzini.'' USING ERRCODE=''42501'';\n  END IF;'),
  ('public.apply_inventory_audit_adjustment(uuid,uuid)'::regprocedure,
   ARRAY['8cbf4ec7ef676d7f058fd8047f6535a2','1c54ef14b14894d740b640413ee904f8'],
   E'\n  UPDATE public.warehouse_stock\n     SET quantity = GREATEST(0, quantity + v_difference),',
   E'\n  IF NOT coalesce(public.warehouse_can_write_v4(p_company_id,v_warehouse_id),false) THEN\n    RAISE EXCEPTION ''Non puoi rettificare le giacenze di questo magazzino.'' USING ERRCODE=''42501'';\n  END IF;'),
  ('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)'::regprocedure,
   ARRAY['5b1c7daf6e524aa930d57e9911175808','9b27d7317461b29bc86259c3d69906a6'],
   E'\n  update public.warehouse_stock set quantity = coalesce(quantity, 0) + p_quantita, updated_at = now() where id = ws.id;',
   E'\n  if not coalesce(public.warehouse_can_write_v4(o.company_id, ws.warehouse_id), false) then\n    raise exception ''Non puoi far rientrare merce in questo magazzino.'' using errcode = ''42501'';\n  end if;')
 ) AS x(wrapper, hashes, anchor, guard) LOOP
  FOR impl IN SELECT funzione FROM private.authorization_rpc_implementazioni(spec.wrapper) LOOP
   SELECT md5(prosrc), proacl, proowner, prosecdef INTO body_hash, acl, owner, mode FROM pg_proc WHERE oid=impl.funzione;
   IF body_hash <> ALL(spec.hashes) THEN
    RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)', impl.funzione, body_hash USING ERRCODE='55000';
   END IF;
   def := pg_get_functiondef(impl.funzione);
   IF (length(def) - length(replace(def, spec.anchor, ''))) / length(spec.anchor) <> 1 THEN
    RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %', impl.funzione USING ERRCODE='55000';
   END IF;
   patched := replace(def, spec.anchor, spec.guard || spec.anchor);
   EXECUTE patched;
   IF (SELECT proacl FROM pg_proc WHERE oid=impl.funzione) IS DISTINCT FROM acl
      OR (SELECT proowner FROM pg_proc WHERE oid=impl.funzione) <> owner
      OR (SELECT prosecdef FROM pg_proc WHERE oid=impl.funzione) <> mode THEN
    RAISE EXCEPTION 'Magazzino: privilegi cambiati in %', impl.funzione USING ERRCODE='55000';
   END IF;
   -- Un clone invoker già verificato come lettore degli importi della commessa
   -- (commessa_importi_lettori_verificati, impronta esatta) resta verificato:
   -- l'innesto aggiunge solo il controllo di scrittura sul magazzino e non
   -- cambia cosa legge da orders. Senza questo, commessa_importi_guardia
   -- rifiuterebbe (42501) ogni configurazione dell'accesso commerciale.
   UPDATE private.commessa_importi_lettori_verificati v
      SET body_md5=(SELECT md5(prosrc) FROM pg_proc WHERE oid=impl.funzione),verificato_il=current_date
    WHERE v.funzione='private.'||(SELECT proname FROM pg_proc WHERE oid=impl.funzione)
      AND v.body_md5=body_hash;
  END LOOP;
  IF NOT FOUND THEN RAISE EXCEPTION 'Magazzino: nessuna implementazione per %', spec.wrapper USING ERRCODE='55000'; END IF;
 END LOOP;
END $chiusura$;

-- Letture: stesso innesto, sui corpi diretti (non sono dispatcher).
DO $letture$
DECLARE spec record; body_hash text; def text; acl aclitem[]; owner oid; mode boolean;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.get_low_stock_alerts(uuid)'::regprocedure, 'c9d614a593e12b9422ab5e72e638879f',
   E'\n  PERFORM public.assert_company_access(p_company_id);',
   E'\n  PERFORM public.warehouse_access_v2(p_company_id, ''can_view_warehouse'');'),
  ('public.warehouse_scan_lookup(text,uuid)'::regprocedure, '0c5f41d8e6a9212cb9fdb3086c05d21b',
   E'\n    RAISE EXCEPTION ''No company context for user'';\n  END IF;',
   E'\n  PERFORM public.warehouse_access_v2(v_company_id, ''can_view_warehouse'');')
 ) AS x(target, hash, anchor, guard) LOOP
  SELECT md5(prosrc), proacl, proowner, prosecdef INTO body_hash, acl, owner, mode FROM pg_proc WHERE oid=spec.target;
  IF body_hash <> spec.hash THEN
   RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)', spec.target, body_hash USING ERRCODE='55000';
  END IF;
  def := pg_get_functiondef(spec.target);
  IF (length(def) - length(replace(def, spec.anchor, ''))) / length(spec.anchor) <> 1 THEN
   RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %', spec.target USING ERRCODE='55000';
  END IF;
  -- La guardia va DOPO l'ancora: prima l'identità, poi il permesso.
  EXECUTE replace(def, spec.anchor, spec.anchor || spec.guard);
  IF (SELECT proacl FROM pg_proc WHERE oid=spec.target) IS DISTINCT FROM acl
     OR (SELECT proowner FROM pg_proc WHERE oid=spec.target) <> owner
     OR (SELECT prosecdef FROM pg_proc WHERE oid=spec.target) <> mode THEN
   RAISE EXCEPTION 'Magazzino: privilegi cambiati in %', spec.target USING ERRCODE='55000';
  END IF;
 END LOOP;
END $letture$;

DO $lettori$
BEGIN
 IF to_regclass('private.commessa_importi_lettori_scoperti') IS NOT NULL
    AND EXISTS(SELECT 1 FROM private.commessa_importi_lettori_scoperti) THEN
  RAISE EXCEPTION 'Magazzino: lettori degli importi scoperti dopo gli innesti' USING ERRCODE='55000';
 END IF;
END $lettori$;
COMMIT;
