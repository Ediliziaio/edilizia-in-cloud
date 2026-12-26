-- Magazzino: «Consultare giacenze» (can_view_warehouse.1) sulle letture.
--
-- 1. Regole restrittive di sola lettura sulle tabelle dei dati di magazzino.
--    Il contesto si calcola una volta per query; chi non ha regole esplicite
--    sul magazzino (oggi: tutti) si ferma al controllo «contesto nullo».
--    Restano fuori magazzini, sezioni e assegnazioni: servono anche alle
--    commesse e non dicono niente delle giacenze.
--    Censimento del 07/12/2026: nessuna regola di altre tabelle legge queste,
--    tranne warehouse_transfer_items (righe dei trasferimenti, stesso modulo).
-- 2. Le letture definer passano da warehouse_access_v2(…,'can_view_warehouse')
--    (10 funzioni al 07/12/2026): l'innesto lì le copre tutte. Impronta
--    identica in produzione e nella ricostruzione (b5cc…).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION public.authorization_magazzino_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_warehouse.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_magazzino_allowed(_context,_company,'can_view_warehouse.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_magazzino_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_magazzino_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $regole$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['warehouse_stock','warehouse_movements','stock_units','goods_receipts','warehouse_transfers',
  'warehouse_uscite','inventory_audits','warehouse_scan_events'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Magazzino: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP POLICY IF EXISTS authorization_magazzino_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_magazzino_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_magazzino_read_context()) IS NULL
    OR public.authorization_magazzino_read_allowed((SELECT public.authorization_magazzino_read_context()),company_id))',t);
 END LOOP;
END $regole$;

DO $accesso$
DECLARE f oid:='public.warehouse_access_v2(uuid,text)'::regprocedure;h text;def text;acl aclitem[];owner oid;mode boolean;
 ancora constant text:=E'\nEND ';
 segno constant text:=E'\n  IF p_permission=''can_view_warehouse'' THEN\n    PERFORM private.authorization_magazzino_assert(p_company,''can_view_warehouse.1'');\n  END IF;';
BEGIN
 SELECT md5(prosrc),proacl,proowner,prosecdef INTO h,acl,owner,mode FROM pg_proc WHERE oid=f;
 IF h<>'b5cc25ff1a752053477aa65abaa2de5e' THEN RAISE EXCEPTION 'Magazzino: corpo inatteso per warehouse_access_v2 (%)',h USING ERRCODE='55000';END IF;
 def:=pg_get_functiondef(f);
 IF (length(def)-length(replace(def,ancora,'')))/length(ancora)<>1 THEN
  RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in warehouse_access_v2' USING ERRCODE='55000';END IF;
 EXECUTE replace(def,ancora,segno||ancora);
 IF (SELECT proacl FROM pg_proc WHERE oid=f) IS DISTINCT FROM acl OR (SELECT proowner FROM pg_proc WHERE oid=f)<>owner
    OR (SELECT prosecdef FROM pg_proc WHERE oid=f)<>mode THEN
  RAISE EXCEPTION 'Magazzino: privilegi cambiati in warehouse_access_v2' USING ERRCODE='55000';END IF;
END $accesso$;

-- 3. Due letture definer non passano da warehouse_access_v2, perché oggi le usa
--    anche chi non ha can_view_warehouse (commercialista, ricezione dell'ordine
--    con la scansione). Si fermano SOLO con un «no» esplicito alla consultazione.
DO $dirette$
DECLARE spec record;body_hash text;def text;acl aclitem[];owner oid;mode boolean;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.get_low_stock_alerts(uuid)'::regprocedure,'c9d614a593e12b9422ab5e72e638879f',
   E'\n  PERFORM public.assert_company_access(p_company_id);','p_company_id'),
  ('public.warehouse_scan_lookup(text,uuid)'::regprocedure,'0c5f41d8e6a9212cb9fdb3086c05d21b',
   E'\n    RAISE EXCEPTION ''No company context for user'';\n  END IF;','v_company_id')
 ) AS x(target,hash,anchor,company) LOOP
  SELECT md5(prosrc),proacl,proowner,prosecdef INTO body_hash,acl,owner,mode FROM pg_proc WHERE oid=spec.target;
  IF body_hash<>spec.hash THEN RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)',spec.target,body_hash USING ERRCODE='55000';END IF;
  def:=pg_get_functiondef(spec.target);
  IF (length(def)-length(replace(def,spec.anchor,'')))/length(spec.anchor)<>1 THEN
   RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %',spec.target USING ERRCODE='55000';
  END IF;
  EXECUTE replace(def,spec.anchor,spec.anchor||format(E'\n  IF NOT public.authorization_magazzino_read_allowed(public.authorization_magazzino_read_context(),%s) THEN\n    RAISE EXCEPTION ''Consultazione del magazzino non consentita.'' USING ERRCODE=''42501'';\n  END IF;',spec.company));
  IF (SELECT proacl FROM pg_proc WHERE oid=spec.target) IS DISTINCT FROM acl
   OR (SELECT proowner FROM pg_proc WHERE oid=spec.target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=spec.target)<>mode THEN
   RAISE EXCEPTION 'Magazzino: privilegi cambiati in %',spec.target USING ERRCODE='55000';
  END IF;
 END LOOP;
END $dirette$;
COMMIT;
