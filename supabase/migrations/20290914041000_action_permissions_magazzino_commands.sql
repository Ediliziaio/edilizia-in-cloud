-- Magazzino: le cinque azioni di scrittura agganciate alle righe fisiche.
--
-- Il tipo di movimento ammette solo «carico» e «scarico» (vincolo nativo):
-- trasferimenti e rettifiche scrivono anch'essi carichi e scarichi. Per questo:
--   * un guardiano sulle righe (movimenti, ricezioni merce, articoli) decide
--     l'azione dalla riga: carico → .2, scarico → .3, articolo → .6;
--   * i comandi di trasferimento e di rettifica lasciano un segno nella
--     transazione (.4, .5) e quel segno vale per tutte le righe che scrivono.
-- Il guardiano scatta anche dentro le funzioni definer e sulle strade vecchie.
--
-- Cosa NON cambia:
--   * i controlli nativi (can_edit_warehouse, deposito consentito, regole di
--     riga write_v4) restano identici e restano il tetto;
--   * chi non ha regole esplicite non passa da nessun contesto: «eredita»
--     esce subito, prima di costruire qualunque cosa;
--   * gli scarichi automatici nati dentro un altro trigger (stato della riga
--     d'ordine, ricezione merce) seguono il permesso di chi ha fatto quella
--     operazione: la ricezione merce stessa è guardata come carico.
--
-- Le azioni restano non conferibili (binding_ready=false) fino alla
-- registrazione del contratto, dopo le prove complete.
BEGIN;
SET LOCAL lock_timeout='3s';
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

CREATE UNLOGGED TABLE private.authorization_magazzino_commands(
 backend integer NOT NULL,transaction_id bigint NOT NULL,actor uuid NOT NULL,action text NOT NULL,
 PRIMARY KEY(backend,transaction_id,actor,action));
ALTER TABLE private.authorization_magazzino_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_magazzino_commands FROM PUBLIC,anon,authenticated,service_role;

-- Segno del comando: vale solo per questa transazione e per questo utente.
-- Le righe di transazioni chiuse sullo stesso backend si tolgono qui.
CREATE FUNCTION private.authorization_magazzino_comando(_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();
BEGIN
 IF _action IS NULL OR _action<>ALL(ARRAY['can_view_warehouse.4','can_view_warehouse.5']) THEN
  RAISE EXCEPTION 'Comando di magazzino non valido.' USING ERRCODE='22023';END IF;
 IF actor IS NULL THEN RETURN;END IF;
 DELETE FROM private.authorization_magazzino_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id<>txid_current();
 INSERT INTO private.authorization_magazzino_commands VALUES(pg_backend_pid(),txid_current(),actor,_action) ON CONFLICT DO NOTHING;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_comando(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_magazzino_comando(text) TO authenticated,service_role;

CREATE FUNCTION private.authorization_magazzino_comando_attivo()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE trovati text[];
BEGIN
 SELECT array_agg(c.action ORDER BY c.action) INTO trovati FROM private.authorization_magazzino_commands c
 WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current() AND c.actor=private.authorization_request_actor();
 IF cardinality(trovati)>1 THEN RAISE EXCEPTION 'Due comandi di magazzino nella stessa operazione.' USING ERRCODE='55000';END IF;
 RETURN trovati[1];
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_comando_attivo() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_magazzino_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_warehouse.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_magazzino_allowed(private.authorization_magazzino_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione di magazzino non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Movimenti: dopo il completamento dell'azienda (trigger nativo che ordina prima).
CREATE FUNCTION private.authorization_magazzino_movimento_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azienda uuid;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NEW;END IF;
 azienda:=coalesce(NEW.company_id,(SELECT ws.company_id FROM public.warehouse_stock ws WHERE ws.id=NEW.stock_item_id));
 PERFORM private.authorization_magazzino_assert(azienda,coalesce(private.authorization_magazzino_comando_attivo(),
  CASE NEW.movement_type WHEN 'carico' THEN 'can_view_warehouse.2' WHEN 'scarico' THEN 'can_view_warehouse.3' ELSE 'can_view_warehouse.5' END));
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_movimento_guard() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zz_authorization_magazzino_movimento ON public.warehouse_movements;
CREATE TRIGGER zz_authorization_magazzino_movimento BEFORE INSERT ON public.warehouse_movements
 FOR EACH ROW EXECUTE FUNCTION private.authorization_magazzino_movimento_guard();

-- Ricezione merce: è un carico (il movimento nasce poi dentro un trigger).
CREATE FUNCTION private.authorization_magazzino_ricezione_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NEW;END IF;
 PERFORM private.authorization_magazzino_assert(NEW.company_id,coalesce(private.authorization_magazzino_comando_attivo(),'can_view_warehouse.2'));
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_ricezione_guard() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zz_authorization_magazzino_ricezione ON public.goods_receipts;
CREATE TRIGGER zz_authorization_magazzino_ricezione BEFORE INSERT ON public.goods_receipts
 FOR EACH ROW EXECUTE FUNCTION private.authorization_magazzino_ricezione_guard();

-- Articoli: creare, togliere o cambiare la scheda è «gestire il catalogo».
-- Le colonne che seguono i movimenti (quantità, impegni, costo medio, ultima
-- consegna e lotto, prezzo da definire, QR) non contano: le guarda il movimento.
CREATE FUNCTION private.authorization_magazzino_articolo_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE seguono constant text[]:=ARRAY['quantity','quantity_available','quantity_reserved','updated_at','unit_cost',
 'last_delivery_date','last_lot_number','costo_ricalcolo_sospeso','costo_ricalcolo_sospeso_at','prezzo_da_definire','qr_generated_at'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-seguono)=(to_jsonb(OLD)-seguono) THEN RETURN NEW;END IF;
 PERFORM private.authorization_magazzino_assert(coalesce(NEW.company_id,OLD.company_id),
  coalesce(private.authorization_magazzino_comando_attivo(),'can_view_warehouse.6'));
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_articolo_guard() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zz_authorization_magazzino_articolo ON public.warehouse_stock;
CREATE TRIGGER zz_authorization_magazzino_articolo BEFORE INSERT OR UPDATE OR DELETE ON public.warehouse_stock
 FOR EACH ROW EXECUTE FUNCTION private.authorization_magazzino_articolo_guard();

-- Segni di comando: trasferimenti (.4) e rettifiche (.5), strade nuove e
-- vecchie. Impronta del corpo (produzione o ricostruzione da zero, dopo
-- 20290914030000 per le strade vecchie), punto d'innesto unico, proprietario,
-- modo e diritti identici.
DO $segni$
DECLARE
 bersaglio record;impls oid[];fid oid;h text;def text;acl aclitem[];owner oid;mode boolean;trovate integer;segno text;nuovo text;
BEGIN
 FOR bersaglio IN SELECT * FROM (VALUES
  ('public.warehouse_transfer_v3(uuid,uuid,uuid,date,text,jsonb,uuid)','can_view_warehouse.4',false,E'\nBEGIN\n',
   ARRAY['e895f55d273fd7be375d45c717cfa7d6','0337159cc7337f70129c902fa75349c0']),
  ('public.create_warehouse_transfer_atomic(uuid,uuid,uuid,date,text,jsonb)','can_view_warehouse.4',false,E'\nBEGIN\n',
   ARRAY['5d4f4c7077d494315604f64d1595dce8','52d84fba209db83ecce4935cc5123e68']),
  ('public.warehouse_inventory_apply_v3(uuid,uuid)','can_view_warehouse.5',false,E'\nBEGIN\n',
   ARRAY['ee2f65abf829e0f7421b8508c8f80e9a','ce57efe501b69773a3244c050f6257fe']),
  ('public.apply_inventory_audit_adjustment(uuid,uuid)','can_view_warehouse.5',false,E'\nBEGIN\n',
   ARRAY['a95ed82a30b661beee540af1d25c3fc8','bc1e85757717d05d3316b24b69c1eef3']),
  ('public.warehouse_rettifica_giacenza(uuid,integer,integer,text)','can_view_warehouse.5',true,E'\nbegin\n',
   ARRAY['c7fa04bdf63f60cf38d166d962142cd9'])
 )v(sig,azione,diretta,ancora,impronte) LOOP
  trovate:=0;
  segno:=bersaglio.ancora||'  PERFORM private.authorization_magazzino_comando('||quote_literal(bersaglio.azione)||');'||E'\n';
  -- La rettifica rapida è una funzione diretta (invoker, fuori dalla fabbrica).
  IF bersaglio.diretta THEN impls:=ARRAY[bersaglio.sig::regprocedure::oid];
  ELSE SELECT array_agg(x.funzione::oid) INTO impls FROM private.authorization_rpc_implementazioni(bersaglio.sig::regprocedure) x;END IF;
  -- Ramo ristretto riscritto da 20290823151000: vale se coincide col corpo ufficiale rivisto.
  -- Prima si verificano TUTTI i rami, poi si riscrivono: il ramo ristretto si confronta col corpo
  -- ufficiale, che il giro sotto cambia (riscritto per primo, il ristretto non coinciderebbe più).
  FOREACH fid IN ARRAY coalesce(impls,'{}'::oid[]) LOOP
   IF NOT private.authorization_native_branch_reviewed(fid,bersaglio.sig::regprocedure,bersaglio.impronte) THEN
    RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)',fid::regprocedure,(SELECT md5(prosrc) FROM pg_proc WHERE oid=fid) USING ERRCODE='55000';END IF;
  END LOOP;
  FOREACH fid IN ARRAY coalesce(impls,'{}'::oid[]) LOOP
   trovate:=trovate+1;
   SELECT md5(prosrc),proacl,proowner,prosecdef INTO h,acl,owner,mode FROM pg_proc WHERE oid=fid;
   def:=pg_get_functiondef(fid);
   IF (length(def)-length(replace(def,bersaglio.ancora,'')))/length(bersaglio.ancora)<>1 THEN
    RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %',fid::regprocedure USING ERRCODE='55000';END IF;
   nuovo:=replace(def,bersaglio.ancora,segno);
   EXECUTE nuovo;
   IF (SELECT proacl FROM pg_proc WHERE oid=fid) IS DISTINCT FROM acl
      OR (SELECT proowner FROM pg_proc WHERE oid=fid)<>owner
      OR (SELECT prosecdef FROM pg_proc WHERE oid=fid)<>mode THEN
    RAISE EXCEPTION 'Magazzino: privilegi cambiati in %',fid::regprocedure USING ERRCODE='55000';END IF;
  END LOOP;
  IF trovate=0 THEN RAISE EXCEPTION 'Magazzino: nessuna implementazione per %',bersaglio.sig USING ERRCODE='55000';END IF;
 END LOOP;
END $segni$;
COMMIT;
