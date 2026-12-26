-- Keep the office grid's technical quantities, units and references readable
-- without granting cost-row access. Native entry/raw/ACL and source privacy
-- remain unchanged; one bounded projection per displayed phase/child.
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
CREATE FUNCTION private.authorization_native_quantity_basis(_phase uuid,_child uuid)
RETURNS TABLE(quantita numeric,unita text,voce_computo_id uuid,voci_disponibili integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;target_order uuid;phase_row jsonb;context jsonb;
BEGIN
 IF coalesce(current_setting('role',true),'')<>'authenticated' OR actor IS NULL OR public.utente_bloccato() THEN
  RAISE EXCEPTION 'Base della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 SELECT f.company_id,f.order_id,to_jsonb(f) INTO company,target_order,phase_row FROM public.order_work_phases f
 JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL WHERE f.id=_phase;
 IF company IS NULL OR(_child IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=_child AND s.phase_id=_phase))
  OR NOT private.authorization_target_in_company(company,actor)
  OR NOT public.has_permission_for_company(actor,'can_view_orders',company) OR NOT public.puo_vedere_commessa(target_order)
  OR NOT public.commercial_ancestor_access(company,phase_row,'view') THEN
  RAISE EXCEPTION 'Base della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 IF NOT private.authorization_field_office_reader(company,actor) THEN
  context:=public.authorization_field_table_context();
  IF NOT public.authorization_field_table_overlay(context,company,_phase,_child IS NOT NULL) THEN
   RAISE EXCEPTION 'Base della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 END IF;
 IF _child IS NOT NULL THEN
  RETURN QUERY SELECT public.sottofase_quantita_totale(_child),max(v.unita),(array_agg(v.id))[1],0
   FROM public.order_work_phase_voci v WHERE v.subphase_id=_child;
 ELSE
  RETURN QUERY SELECT NULL::numeric,NULL::text,NULL::uuid,count(*)::integer FROM public.order_work_phase_voci v WHERE v.phase_id=_phase;
 END IF;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_quantity_basis(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_native_quantity_basis(uuid,uuid) TO authenticated;

DO $reviewed_native_basis_reader$
DECLARE entry record;inv record;raw record;definition text;patched text;before_entry_hash text;before_raw_hash text;i integer;
 replacements text[][]:=ARRAY[
  ARRAY['coalesce(s.unita_contratto, (select max(v.unita) from public.order_work_phase_voci v where v.subphase_id = s.id))','coalesce(s.unita_contratto, technical.unita)'],
  ARRAY['coalesce(s.quantita_contratto, private.authorization_native_quantity_total(s.id))','coalesce(s.quantita_contratto, technical.quantita)'],
  ARRAY['(select v.id from public.order_work_phase_voci v where v.subphase_id = s.id limit 1)','technical.voce_computo_id'],
  ARRAY['(select count(*)::integer from public.order_work_phase_voci v where v.phase_id = f.id)','technical.voci_disponibili'],
  ARRAY['join public.order_work_subphases s on s.phase_id = f.id','join public.order_work_subphases s on s.phase_id = f.id CROSS JOIN LATERAL private.authorization_native_quantity_basis(f.id,s.id) technical'],
  ARRAY[E'from public.order_work_phases f\n        left join public.avanzamento_movimenti m',E'from public.order_work_phases f CROSS JOIN LATERAL private.authorization_native_quantity_basis(f.id,NULL) technical\n        left join public.avanzamento_movimenti m']
 ];
BEGIN
 SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure('public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date)');
 SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 IF entry.oid IS NULL OR inv.oid IS NULL OR raw.oid IS NULL OR entry.prosecdef OR inv.prosecdef OR NOT raw.prosecdef
  OR md5(private.authorization_native_dispatch_shape(entry.prosrc))<>'52dcf66ce1eb2ec5f2c706b01f3d6d39'
  OR md5(raw.prosrc) NOT IN('5a73075ada9beb1465a27238c2082977','43e6bcb8ee55054e557de7cb0c079f74')
  OR private.authorization_native_unqualified(inv.prosrc) IS DISTINCT FROM private.authorization_native_unqualified(replace(raw.prosrc,'public.sottofase_quantita_totale(s.id)','private.authorization_native_quantity_total(s.id)'))
  OR has_function_privilege('authenticated','public.sottofase_quantita_totale(uuid)','EXECUTE')
  OR md5((SELECT p.prosrc FROM pg_proc p WHERE p.oid='public.sottofase_quantita_totale(uuid)'::regprocedure))<>'a41862b82f9742200ad93df4edc835d2' THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BASIS_SOURCE_DRIFT';END IF;
 before_entry_hash:=md5(entry.prosrc);before_raw_hash:=md5(raw.prosrc);patched:=inv.prosrc;
 FOR i IN 1..array_length(replacements,1) LOOP
  IF length(patched)-length(replace(patched,replacements[i][1],''))<>length(replacements[i][1]) THEN
   RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BASIS_SOURCE_AMBIGUOUS_%',i;END IF;
  patched:=replace(patched,replacements[i][1],replacements[i][2]);
 END LOOP;
 definition:=pg_get_functiondef(inv.oid);
 IF length(definition)-length(replace(definition,inv.prosrc,''))<>length(inv.prosrc) THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BASIS_AMBIGUOUS_BODY';END IF;
 EXECUTE replace(definition,inv.prosrc,patched);
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=entry.oid AND(md5(p.prosrc)<>before_entry_hash OR p.proacl IS DISTINCT FROM entry.proacl OR p.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=raw.oid AND(md5(p.prosrc)<>before_raw_hash OR p.proacl IS DISTINCT FROM raw.proacl OR NOT p.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=inv.oid AND(p.prosecdef OR p.proacl IS DISTINCT FROM inv.proacl)) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_BASIS_BOUNDARY_CHANGED';END IF;
END;
$reviewed_native_basis_reader$;
COMMIT;
