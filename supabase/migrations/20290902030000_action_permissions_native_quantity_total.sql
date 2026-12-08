-- Created with Supabase CLI. Repair only the native office-grid calculation of
-- a contract total. Never grant the original owner-only quantity helper to API
-- roles, never expose prices, and keep the reader invoker/RLS boundary intact.
BEGIN;
CREATE OR REPLACE FUNCTION private.authorization_native_quantity_total(_subphase uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;target_order uuid;target_phase uuid;phase_row jsonb;context jsonb;
BEGIN
 IF coalesce(current_setting('role',true),'')<>'authenticated' OR actor IS NULL OR public.utente_bloccato() THEN
  RAISE EXCEPTION 'Quantità della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 SELECT f.company_id,f.order_id,f.id,to_jsonb(f) INTO company,target_order,target_phase,phase_row
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 JOIN public.orders o ON o.id=f.order_id AND o.company_id=f.company_id AND o.deleted_at IS NULL WHERE s.id=_subphase;
 IF company IS NULL OR NOT private.authorization_target_in_company(company,actor)
  OR NOT public.has_permission_for_company(actor,'can_view_orders',company) OR NOT public.puo_vedere_commessa(target_order)
  OR NOT public.commercial_ancestor_access(company,phase_row,'view') THEN
  RAISE EXCEPTION 'Quantità della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 -- Same independent native office alternative and field intersection as the
 -- physical SELECT fence. The common office case performs no HR traversal.
 IF NOT private.authorization_field_office_reader(company,actor) THEN
  context:=public.authorization_field_table_context();
  IF NOT public.authorization_field_table_overlay(context,company,target_phase,true) THEN
   RAISE EXCEPTION 'Quantità della lavorazione non autorizzata.' USING ERRCODE='42501';END IF;
 END IF;
 RETURN public.sottofase_quantita_totale(_subphase);
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_quantity_total(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_native_quantity_total(uuid) TO authenticated;

DO $reviewed_native_quantity_reader$
DECLARE entry record;inv record;raw record;before_entry_hash text;before_raw_hash text;definition text;patched text;
 old_call constant text:='public.sottofase_quantita_totale(s.id)';
 new_call constant text:='private.authorization_native_quantity_total(s.id)';
BEGIN
 SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure('public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date)');
 IF NOT FOUND OR entry.prosecdef OR NOT entry.proretset OR entry.provolatile<>'s'
  OR pg_get_function_result(entry.oid)<>'TABLE(fase_id uuid, fase text, sottofase_id uuid, lavorazione text, livello text, modo text, unita text, quantita_contratto numeric, quantita_fatta numeric, percentuale integer, a_movimenti boolean, quantita_del_giorno numeric, percentuale_del_giorno numeric, voce_computo_id uuid, voci_disponibili integer, altrove_quantita numeric, altrove_percentuale numeric, altrove_da text)'
  OR md5(regexp_replace(entry.prosrc,'(commercial_(guard|rls)_rpc_)[0-9]+','\1OID','g'))<>'52dcf66ce1eb2ec5f2c706b01f3d6d39' THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_READER_DISPATCH_DRIFT';END IF;
 SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 IF inv.oid IS NULL OR raw.oid IS NULL OR inv.prosecdef OR NOT raw.prosecdef OR inv.prosrc IS DISTINCT FROM raw.prosrc
  OR md5(inv.prosrc) NOT IN('5a73075ada9beb1465a27238c2082977','43e6bcb8ee55054e557de7cb0c079f74')
  OR length(inv.prosrc)-length(replace(inv.prosrc,old_call,''))<>length(old_call)
  OR has_function_privilege('authenticated','public.sottofase_quantita_totale(uuid)','EXECUTE')
  OR md5((SELECT p.prosrc FROM pg_proc p WHERE p.oid='public.sottofase_quantita_totale(uuid)'::regprocedure))<>'a41862b82f9742200ad93df4edc835d2' THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_READER_NATIVE_SOURCE';END IF;
 before_entry_hash:=md5(entry.prosrc);before_raw_hash:=md5(raw.prosrc);
 patched:=replace(inv.prosrc,old_call,new_call);definition:=pg_get_functiondef(inv.oid);
 IF length(definition)-length(replace(definition,inv.prosrc,''))<>length(inv.prosrc) THEN RAISE EXCEPTION 'EIC_AUTH_QUANTITY_READER_AMBIGUOUS_BODY';END IF;
 EXECUTE replace(definition,inv.prosrc,patched);
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=entry.oid AND(md5(p.prosrc)<>before_entry_hash OR p.proacl IS DISTINCT FROM entry.proacl OR p.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=raw.oid AND(md5(p.prosrc)<>before_raw_hash OR p.proacl IS DISTINCT FROM raw.proacl OR NOT p.prosecdef))
  OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=inv.oid AND(p.prosecdef OR p.proacl IS DISTINCT FROM inv.proacl)) THEN
  RAISE EXCEPTION 'EIC_AUTH_QUANTITY_READER_BOUNDARY_CHANGED';END IF;
END;
$reviewed_native_quantity_reader$;
COMMIT;
