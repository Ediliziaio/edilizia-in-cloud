-- Site responsibilities are operational facts. The explicit read path must
-- not infer that a site has no coordinator merely because CRM is hidden.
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
REVOKE ALL ON FUNCTION private.authorization_native_dispatch_shape(text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.authorization_field_has_coordinator(_company uuid,_order uuid,_day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 WITH scoped_order AS MATERIALIZED(SELECT o.* FROM public.orders o WHERE o.id=_order AND o.company_id=_company AND o.deleted_at IS NULL AND _day IS NOT NULL),
 active_people AS MATERIALIZED(SELECT h.id FROM public.hr_profili h WHERE h.company_id=_company AND coalesce(h.attivo,true) AND(h.data_cessazione IS NULL OR h.data_cessazione>=_day))
 SELECT EXISTS(SELECT 1 FROM public.order_campo_assignments a JOIN scoped_order o ON o.id=a.order_id AND o.company_id=a.company_id WHERE a.is_capocantiere)
 OR EXISTS(SELECT 1 FROM public.programmazione_incarichi_cantiere i JOIN scoped_order o ON o.id=i.order_id AND o.company_id=i.company_id
  WHERE i.attivo AND private.programmazione_ruolo_base(_company,i.ruolo)='responsabile'
  AND(i.dal IS NULL OR i.dal<=_day) AND(i.al IS NULL OR i.al>=_day)
  AND(NOT i.fino_chiusura OR(public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)
   AND lower(coalesce(o.status,'')) NOT IN('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')))
  AND(EXISTS(SELECT 1 FROM active_people h WHERE h.id=i.hr_profilo_id) OR EXISTS(SELECT 1 FROM public.external_teams t JOIN active_people h ON h.id=t.responsabile_hr_profilo_id
   WHERE t.id=i.squadra_id AND t.company_id=_company AND t.kind='interna' AND t.is_active)))
 OR EXISTS(SELECT 1 FROM public.squadre_commesse sc JOIN scoped_order o ON o.id=sc.order_id AND o.company_id=sc.company_id
  JOIN public.external_teams t ON t.id=sc.squadra_id AND t.company_id=_company AND t.kind='interna' AND t.is_active
  JOIN active_people h ON h.id=t.responsabile_hr_profilo_id WHERE sc.capocantiere
  AND(sc.dal IS NULL OR sc.dal<=_day) AND(sc.al IS NULL OR sc.al>=_day)
  AND(sc.phase_id IS NULL OR EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=sc.phase_id AND f.order_id=_order AND f.company_id=_company)))
 OR EXISTS(SELECT 1 FROM public.programmazione_interventi i JOIN scoped_order o ON o.id=i.order_id AND o.company_id=i.company_id
  JOIN public.programmazione_giornate g ON g.id=i.giornata_id AND g.company_id=_company AND g.stato='pubblicata' AND g.giorno=_day
  JOIN active_people h ON h.id=i.capo_hr_profilo_id
  JOIN public.programmazione_persone pp ON pp.intervento_id=i.id AND pp.company_id=_company AND pp.hr_profilo_id=h.id
  WHERE i.fase_id IS NULL OR EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=i.fase_id AND f.order_id=_order AND f.company_id=_company));
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_has_coordinator(uuid,uuid,date) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_field_role_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb:=private.authorization_field_read_context(_order,'trasversale.5.2');is_coordinator boolean;
BEGIN
 IF context IS NULL THEN RETURN NULL;END IF;
 is_coordinator:=coalesce((context->'assignment'->>'coordinator')::boolean,false);
 -- Only three booleans. No team roster, HR details, title or financial data.
 RETURN jsonb_build_object('capocantiere',is_coordinator,'caposquadra',coalesce((context->'assignment'->>'team_leader')::boolean,false),
  'esiste_capo',is_coordinator OR private.authorization_field_has_coordinator((context->>'company_id')::uuid,_order,(now() AT TIME ZONE 'Europe/Rome')::date));
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_role_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_role_override(uuid) TO authenticated;

DO $guard$
DECLARE reader regprocedure:='public.campo_mio_ruolo(uuid)'::regprocedure;body text;normalized text;definition text;patched text;before_acl aclitem[];
 prefix constant text:=' DECLARE eic_authorized_role jsonb; BEGIN IF current_user=''authenticated'' OR coalesce(current_setting(''role'',true),'''')=''authenticated'' THEN IF auth.uid() IS NOT NULL THEN eic_authorized_role:=public.authorization_field_role_override($1);IF eic_authorized_role IS NOT NULL THEN RETURN eic_authorized_role;END IF;END IF;END IF;';
BEGIN
 SELECT p.prosrc,p.proacl INTO body,before_acl FROM pg_proc p WHERE p.oid=reader AND NOT p.prosecdef
 AND p.prorettype='jsonb'::regtype AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql');
 IF body IS NULL THEN RAISE EXCEPTION 'Unexpected role reader execution mode';END IF;
 normalized:=private.authorization_native_dispatch_shape(body);
 IF md5(normalized)<>'2458df6c486bc1875d2e19493be4b9a5' THEN
  RAISE EXCEPTION 'Role reader source changed; review the finite adapter before applying';END IF;
 patched:=regexp_replace(body,'^[[:space:]]*BEGIN',prefix,'i');
 IF patched=body OR strpos(patched,'eic_authorized_role:=')=0 THEN RAISE EXCEPTION 'Role reader adapter was not inserted';END IF;
 definition:=pg_get_functiondef(reader);
 IF length(definition)-length(replace(definition,body,''))<>length(body) THEN RAISE EXCEPTION 'Ambiguous role reader body';END IF;
 EXECUTE replace(definition,body,patched);
 IF (SELECT p.prosecdef OR p.proacl IS DISTINCT FROM before_acl FROM pg_proc p WHERE p.oid=reader) THEN
  RAISE EXCEPTION 'Role reader mode or ACL changed';END IF;
END;
$guard$;
COMMIT;
