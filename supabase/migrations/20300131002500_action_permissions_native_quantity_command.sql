-- Created with the Supabase CLI. Candidate only, not a new field grant.
-- The reviewed native quantity mutator needs its private ledger helpers. Keep
-- those owner-only and keep the public factory dispatcher/resolver unchanged.
-- A dedicated writer checks verified identity, native office authority and the
-- same commercial ancestor predicates before invoking the exact native body.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Ingresso: le due forme dello smistamento (ramo ristretto o corpo ufficiale) e gli OID.
CREATE OR REPLACE FUNCTION private.authorization_native_dispatch_shape(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(
  regexp_replace(_source,'private\.commercial_raw_rpc_([0-9]+)\(','private.commercial_rls_rpc_\1(','g'),
  '(commercial_(guard|rls)_rpc_)[0-9]+','\1OID','g')
$function$;
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_dispatch_shape(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.authorization_native_quantity_write(
 p_order uuid,p_data date,p_origine text,p_documento uuid,p_righe jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;order_row jsonb;document_row jsonb;phase_ids uuid[];child_ids uuid[];child_map jsonb;
 actual_map jsonb;direct_ids uuid[];locked integer;phase_record record;movement_record record;
BEGIN
 IF coalesce(current_setting('role',true),'')<>'authenticated' OR actor IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno() THEN
  RAISE EXCEPTION 'Non puoi dichiarare l''avanzamento di questa commessa.' USING ERRCODE='42501';END IF;
 SELECT o.company_id INTO company FROM public.orders o WHERE o.id=p_order AND o.deleted_at IS NULL;
 IF company IS NULL OR NOT private.authorization_target_in_company(company,actor) THEN
  RAISE EXCEPTION 'Non puoi dichiarare l''avanzamento di questa commessa.' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||company::text,0));
 SELECT to_jsonb(o) INTO order_row FROM public.orders o WHERE o.id=p_order AND o.company_id=company AND o.deleted_at IS NULL;
 IF order_row IS NULL OR NOT private.authorization_target_in_company(company,actor) OR public.utente_sola_lettura(company)
  OR NOT public.puo_modificare_commessa(p_order) OR NOT public.commercial_ancestor_access(company,order_row,'view')
  OR NOT public.commercial_ancestor_access(company,order_row,'edit') THEN
  RAISE EXCEPTION 'Non puoi dichiarare l''avanzamento di questa commessa.' USING ERRCODE='42501';END IF;
 -- Saved document identity/state cannot be bypassed by relabelling its origin.
 -- Document first, then children/phases: the same lock order as confirmation.
 IF EXISTS(SELECT 1 FROM public.rendiconti_giornalieri g WHERE g.id=p_documento)
  AND EXISTS(SELECT 1 FROM public.campo_rapportini r WHERE r.id=p_documento) THEN
  RAISE EXCEPTION 'Documento non autorizzato per questa dichiarazione.' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.rendiconti_giornalieri g WHERE g.id=p_documento) THEN
  IF p_origine IS DISTINCT FROM 'rendiconto' THEN RAISE EXCEPTION 'Documento non autorizzato per questa dichiarazione.' USING ERRCODE='42501';END IF;
  SELECT to_jsonb(g) INTO document_row FROM public.rendiconti_giornalieri g
   WHERE g.id=p_documento AND g.company_id=company AND g.order_id=p_order FOR UPDATE;
 ELSIF EXISTS(SELECT 1 FROM public.campo_rapportini r WHERE r.id=p_documento) THEN
  IF p_origine IS DISTINCT FROM 'rapportino' THEN RAISE EXCEPTION 'Documento non autorizzato per questa dichiarazione.' USING ERRCODE='42501';END IF;
  SELECT to_jsonb(r) INTO document_row FROM public.campo_rapportini r
   WHERE r.id=p_documento AND r.company_id=company AND r.order_id=p_order FOR UPDATE;
 ELSIF p_origine IN('rendiconto','rapportino') THEN
  RAISE EXCEPTION 'Salva prima il documento della commessa.' USING ERRCODE='42501';
 END IF;
 -- La bozza serve solo al rendiconto, come nel nativo: su un rapportino inviato o approvato
 -- (in produzione lo sono tutti) l'app fa dichiarare l'avanzamento, e deve continuare.
 IF p_origine IN('rendiconto','rapportino') AND(document_row IS NULL OR(p_origine='rendiconto' AND document_row->>'stato' IS DISTINCT FROM 'bozza')
  OR NOT public.commercial_ancestor_access(company,document_row,'view') OR NOT public.commercial_ancestor_access(company,document_row,'edit')) THEN
  RAISE EXCEPTION 'Documento non autorizzato per questa dichiarazione.' USING ERRCODE='42501';END IF;
 -- Preserve native parsing and the native treatment of out-of-order rows. Only
 -- targets that actually belong to this order enter locks/source validation.
 SELECT coalesce(array_agg(DISTINCT (r->>'fase_id')::uuid),'{}'::uuid[]) INTO direct_ids
 FROM jsonb_array_elements(coalesce(p_righe,'[]'::jsonb)) r
 WHERE r->>'sottofase_id' IS NULL AND r->>'fase_id' IS NOT NULL;
 SELECT coalesce(array_agg(DISTINCT s.id ORDER BY s.id),'{}'::uuid[]),
  coalesce(jsonb_object_agg(s.id::text,s.phase_id::text),'{}'::jsonb) INTO child_ids,child_map
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 WHERE f.order_id=p_order AND f.company_id=company AND s.id IN(
  SELECT (r->>'sottofase_id')::uuid FROM jsonb_array_elements(coalesce(p_righe,'[]'::jsonb)) r WHERE r->>'sottofase_id' IS NOT NULL);
 PERFORM 1 FROM public.order_work_subphases s WHERE s.id=ANY(child_ids) ORDER BY s.id FOR UPDATE;
 GET DIAGNOSTICS locked=ROW_COUNT;
 IF locked<>cardinality(child_ids) THEN RAISE EXCEPTION 'Le lavorazioni sono cambiate. Rileggi la commessa.' USING ERRCODE='PT409';END IF;
 SELECT coalesce(jsonb_object_agg(s.id::text,s.phase_id::text),'{}'::jsonb) INTO actual_map FROM public.order_work_subphases s WHERE s.id=ANY(child_ids);
 IF actual_map IS DISTINCT FROM child_map THEN RAISE EXCEPTION 'Le lavorazioni sono cambiate. Rileggi la commessa.' USING ERRCODE='PT409';END IF;
 SELECT coalesce(array_agg(f.id ORDER BY f.id),'{}'::uuid[]) INTO phase_ids FROM public.order_work_phases f
 WHERE f.order_id=p_order AND f.company_id=company AND(f.id=ANY(direct_ids) OR EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=ANY(child_ids) AND s.phase_id=f.id));
 PERFORM 1 FROM public.order_work_phases f WHERE f.id=ANY(phase_ids) AND f.order_id=p_order AND f.company_id=company ORDER BY f.id FOR UPDATE;
 GET DIAGNOSTICS locked=ROW_COUNT;
 IF locked<>cardinality(phase_ids) OR EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=ANY(child_ids) AND NOT(s.phase_id=ANY(phase_ids))) THEN
  RAISE EXCEPTION 'Le lavorazioni sono cambiate. Rileggi la commessa.' USING ERRCODE='PT409';END IF;
 -- Recheck all mutable authority after row-lock waits, never from a browser
 -- boolean, an owner role, trigger depth or a caller-provided identity.
 SELECT to_jsonb(o) INTO order_row FROM public.orders o WHERE o.id=p_order AND o.company_id=company AND o.deleted_at IS NULL;
 IF order_row IS NULL OR NOT private.authorization_target_in_company(company,actor) OR public.utente_bloccato()
  OR public.utente_e_cliente_esterno() OR public.utente_sola_lettura(company) OR NOT public.puo_modificare_commessa(p_order)
  OR NOT public.commercial_ancestor_access(company,order_row,'view') OR NOT public.commercial_ancestor_access(company,order_row,'edit') THEN
  RAISE EXCEPTION 'Non puoi dichiarare l''avanzamento di questa commessa.' USING ERRCODE='42501';END IF;
 FOR phase_record IN SELECT to_jsonb(x) AS payload FROM public.order_work_phases x WHERE x.id=ANY(phase_ids) LOOP
  IF NOT public.commercial_ancestor_access(company,phase_record.payload,'view') OR NOT public.commercial_ancestor_access(company,phase_record.payload,'edit') THEN
   RAISE EXCEPTION 'Lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
  IF NOT public.commercial_ancestor_access(company,jsonb_build_object('company_id',company,'order_id',p_order,'fase_id',phase_record.payload->'id'),'create') THEN
   RAISE EXCEPTION 'Movimento non autorizzato.' USING ERRCODE='42501';END IF;
 END LOOP;
 FOR movement_record IN SELECT to_jsonb(x) AS payload FROM public.avanzamento_movimenti x
  WHERE x.company_id=company AND x.order_id=p_order AND x.origine=p_origine AND x.documento_id=p_documento
  AND(x.sottofase_id=ANY(child_ids) OR x.livello='fase' AND x.fase_id=ANY(direct_ids)) LOOP
  IF NOT public.commercial_ancestor_access(company,movement_record.payload,'view') OR NOT public.commercial_ancestor_access(company,movement_record.payload,'delete') THEN
   RAISE EXCEPTION 'Movimento non autorizzato.' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN private.authorization_native_quantity_body(p_order,p_data,p_origine,p_documento,p_righe);
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_quantity_write(uuid,date,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_native_quantity_write(uuid,date,text,uuid,jsonb) TO authenticated;

DO $reviewed_native_quantity$
DECLARE direct_december boolean;entry record;inv record;raw record;definition text;normalized text;entry_hash text;raw_hash text;raw_acl aclitem[];
 replacement constant text:=' BEGIN RETURN private.authorization_native_quantity_write($1,$2,$3,$4,$5); END ';
BEGIN
 SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure('public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)');
 -- Due cronologie: il replay incontra prima il dispatcher, mentre il DB
 -- aggiornato espone già il corpo diretto di 20291213211000. Non riscriverlo.
 IF NOT FOUND THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DISPATCH_DRIFT'; END IF;
 direct_december := entry.prosecdef AND md5(entry.prosrc)='942b3a7cea470a132280e09a519ae860'
   AND entry.proconfig IS NOT DISTINCT FROM ARRAY['search_path=""']
   AND entry.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
   AND NOT has_function_privilege('anon',entry.oid,'EXECUTE')
   AND has_function_privilege('authenticated',entry.oid,'EXECUTE');
 IF entry.prorettype<>'jsonb'::regtype OR entry.provolatile<>'v'
  OR NOT (direct_december IS TRUE OR (NOT entry.prosecdef AND
    md5(private.authorization_native_dispatch_shape(entry.prosrc))='f87890a5f98846d6ed70972eee6ed625')) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_DISPATCH_DRIFT';END IF;
 SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 IF inv.oid IS NULL OR raw.oid IS NULL OR inv.prosecdef OR NOT raw.prosecdef
  -- 20290823151000: il ramo ristretto chiama gli aiuti come private.<aiuto>(; per il resto è il corpo ufficiale.
  OR private.authorization_native_unqualified(inv.prosrc) IS DISTINCT FROM private.authorization_native_unqualified(raw.prosrc)
  OR inv.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql') OR raw.prolang<>inv.prolang THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_NATIVE_PAIR';END IF;
 -- Reviewed canonical/live variants differ only in two editorial comments.
 normalized:=regexp_replace(raw.prosrc,'^ {4}-- ── Riga di (fase|sottofase):[^\n]*\n','','gn');
 IF md5(normalized)<>'04aca11e1feb6c2dc743ec218d555d23' THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_NATIVE_SOURCE_DRIFT';END IF;
 -- Il corpo ufficiale è eseguibile da authenticated solo se 20290823151000 vi ha già mandato
 -- l'ingresso dei ristretti; i passaggi interni private.<aiuto> sono di authenticated per main.
 -- anon mai: né il corpo né gli aiuti.
 IF has_function_privilege('anon',raw.oid,'EXECUTE')
  OR has_function_privilege('authenticated',raw.oid,'EXECUTE') AND position('private.commercial_raw_rpc_'||entry.oid::text||'(' in entry.prosrc)=0
  OR has_function_privilege('anon','private.avanzamento_apri_fase(uuid)','EXECUTE')
  OR has_function_privilege('anon','private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)','EXECUTE') THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_HELPER_ACL';END IF;
 entry_hash:=md5(entry.prosrc);raw_hash:=md5(raw.prosrc);raw_acl:=raw.proacl;
 definition:=pg_get_functiondef(raw.oid);
 normalized:=replace(definition,format('FUNCTION private.%I(',raw.proname),'FUNCTION private.authorization_native_quantity_body(');
 IF normalized=definition THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BODY_DISCOVERY';END IF;
 EXECUTE normalized;
 REVOKE ALL ON FUNCTION private.authorization_native_quantity_body(uuid,date,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
 definition:=pg_get_functiondef(inv.oid);
 IF length(definition)-length(replace(definition,inv.prosrc,''))<>length(inv.prosrc) THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_AMBIGUOUS_BODY';END IF;
 EXECUTE replace(definition,inv.prosrc,replacement);
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=entry.oid AND(md5(p.prosrc)<>entry_hash OR p.proacl IS DISTINCT FROM entry.proacl OR p.prosecdef IS DISTINCT FROM entry.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=raw.oid AND(md5(p.prosrc)<>raw_hash OR p.proacl IS DISTINCT FROM raw_acl OR NOT p.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=inv.oid AND(p.prosecdef OR p.proacl IS DISTINCT FROM inv.proacl)) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BOUNDARY_CHANGED';END IF;
END;
$reviewed_native_quantity$;
COMMIT;
