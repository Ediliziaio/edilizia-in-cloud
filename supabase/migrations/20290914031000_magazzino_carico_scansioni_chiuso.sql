-- Magazzino: il carico da scansioni della strada vecchia (batch_carico_from_scans)
-- caricava merce col solo controllo dell'azienda (censimento del 07/12/2026).
-- La strada nuova (warehouse_register_carico_v2) chiede già can_edit_warehouse
-- e il deposito consentito; questa resta come ripiego del frontend.
--
-- Ora: permesso di scrittura sul magazzino di arrivo prima di tutto (42501),
-- e per ogni riga anche sul magazzino dell'articolo, se è un altro: la riga
-- non consentita finisce negli errori come quelle senza articolo, senza
-- scrivere niente.
--
-- Impatto misurato in produzione (365 giorni): 6 carichi, una persona, ultimo
-- il 18/06/2026; i 3 fatti senza permesso erano in un'altra azienda.
--
-- Stesso metodo di 20290914030000: implementazioni raw/rls dal risolutore,
-- impronta del corpo (produzione = ricostruzione da zero), innesti a punti
-- unici, proprietario/modo/diritti identici.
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

DO $carico$
DECLARE
 impl record; body_hash text; def text; acl aclitem[]; owner oid; mode boolean; found_any boolean:=false;
 testata constant text := E'\n    RAISE EXCEPTION ''Warehouse non valido per la company'';\n  END IF;';
 guardia_testata constant text := E'\n  IF NOT coalesce(public.warehouse_can_write_v4(v_company_id, p_warehouse_id), false) THEN\n    RAISE EXCEPTION ''Non puoi caricare merce in questo magazzino.'' USING ERRCODE = ''42501'';\n  END IF;';
 riga constant text := E'\n\n      INSERT INTO public.warehouse_movements(';
 guardia_riga constant text := E'\n      IF NOT coalesce(public.warehouse_can_write_v4(v_company_id, coalesce((SELECT ws.warehouse_id FROM public.warehouse_stock ws WHERE ws.id = v_item_id), p_warehouse_id)), false) THEN\n        v_errors := v_errors || jsonb_build_object(\n          ''stock_item_id'', v_item_id, ''error'', ''warehouse_not_allowed''\n        );\n        CONTINUE;\n      END IF;';
BEGIN
 FOR impl IN SELECT funzione FROM private.authorization_rpc_implementazioni('public.batch_carico_from_scans(uuid,uuid,jsonb,uuid,text)'::regprocedure) LOOP
  found_any:=true;
  SELECT md5(prosrc), proacl, proowner, prosecdef INTO body_hash, acl, owner, mode FROM pg_proc WHERE oid=impl.funzione;
  IF body_hash <> 'dabfa3ca94b8a8b9d3b45cf0a2c2164b' THEN
   RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)', impl.funzione, body_hash USING ERRCODE='55000';
  END IF;
  def := pg_get_functiondef(impl.funzione);
  IF (length(def)-length(replace(def,testata,'')))/length(testata) <> 1
     OR (length(def)-length(replace(def,riga,'')))/length(riga) <> 1 THEN
   RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %', impl.funzione USING ERRCODE='55000';
  END IF;
  -- Testata: dopo il controllo del magazzino. Riga: dopo «articolo non trovato».
  EXECUTE replace(replace(def, testata, testata||guardia_testata), riga, guardia_riga||riga);
  IF (SELECT proacl FROM pg_proc WHERE oid=impl.funzione) IS DISTINCT FROM acl
     OR (SELECT proowner FROM pg_proc WHERE oid=impl.funzione) <> owner
     OR (SELECT prosecdef FROM pg_proc WHERE oid=impl.funzione) <> mode THEN
   RAISE EXCEPTION 'Magazzino: privilegi cambiati in %', impl.funzione USING ERRCODE='55000';
  END IF;
 END LOOP;
 IF NOT found_any THEN RAISE EXCEPTION 'Magazzino: nessuna implementazione per batch_carico_from_scans' USING ERRCODE='55000'; END IF;
END $carico$;

COMMIT;
