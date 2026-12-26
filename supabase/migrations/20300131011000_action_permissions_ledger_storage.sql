-- Restrictive PN bucket overlays only. Existing native folder/tenant grants
-- remain necessary; other buckets and every inherited configuration are intact.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_ledger_storage_allowed(_context jsonb,_bucket text,_name text,_operation text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 IF _bucket IS DISTINCT FROM 'prima-nota-attachments' THEN RETURN true;END IF;
 IF split_part(_name,'/',1)!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN false;END IF;
 company:=split_part(_name,'/',1)::uuid;
 IF public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.1') IS NOT TRUE THEN RETURN false;END IF;
 RETURN CASE _operation
  WHEN 'read' THEN true
  WHEN 'create' THEN public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.2')
    OR public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.3')
  WHEN 'edit' THEN public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.3')
  WHEN 'delete' THEN public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.3')
    OR public.authorization_ledger_overlay(_context,company,'can_view_prima_nota.5')
  ELSE false END;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_storage_allowed(jsonb,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_storage_allowed(jsonb,text,text,text) TO authenticated,service_role;
CREATE POLICY authorization_ledger_storage_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(bucket_id<>'prima-nota-attachments' OR public.authorization_ledger_storage_allowed((SELECT public.authorization_ledger_context()),bucket_id,name,'read'));
CREATE POLICY authorization_ledger_storage_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(bucket_id<>'prima-nota-attachments' OR public.authorization_ledger_storage_allowed((SELECT public.authorization_ledger_context()),bucket_id,name,'create'));
CREATE POLICY authorization_ledger_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(bucket_id<>'prima-nota-attachments' OR public.authorization_ledger_storage_allowed((SELECT public.authorization_ledger_context()),bucket_id,name,'edit'))
 WITH CHECK(bucket_id<>'prima-nota-attachments' OR public.authorization_ledger_storage_allowed((SELECT public.authorization_ledger_context()),bucket_id,name,'edit'));
CREATE POLICY authorization_ledger_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id<>'prima-nota-attachments' OR public.authorization_ledger_storage_allowed((SELECT public.authorization_ledger_context()),bucket_id,name,'delete'));
COMMIT;
