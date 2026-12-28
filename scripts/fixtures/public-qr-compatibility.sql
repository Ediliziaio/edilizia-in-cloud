-- Synthetic data only, after the complete historical migrations. Always rolled back.
BEGIN;
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method)
VALUES('af190000-0000-4000-a000-000000000001','QR compatibility CI','qr@example.test','active','comped');
INSERT INTO public.company_qr_codes(id,company_id,name,description,destination_url,public_token,access_level)
VALUES('af190000-0000-4000-a000-000000000020','af190000-0000-4000-a000-000000000001','Public CI','Private configuration','/qr-ci-destination','qr-compatibility-ci','public'),
('af190000-0000-4000-a000-000000000021','af190000-0000-4000-a000-000000000001','Private CI','Private configuration','/private-destination','qr-compatibility-private-ci','private');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"anon"}';
SET LOCAL ROLE anon;
DO $$
DECLARE result jsonb;
BEGIN
 result:=public.authorization_resolve_public_qr('qr-compatibility-ci','CI','https://example.test/',
  '{"language":"it","platform":"CI","company_id":"forged","qr_code_id":"forged","scan_status":"error"}');
 IF result IS DISTINCT FROM '{"available":true,"name":"Public CI","destination_url":"/qr-ci-destination"}'::jsonb THEN
  RAISE EXCEPTION 'Public QR response is unavailable or exposes configuration';END IF;
 -- During the additive rollout the old reader still works. Later resource
 -- restrictions may remove raw SELECT; the token API must work in both states.
 IF has_table_privilege('anon','public.company_qr_codes','SELECT') THEN
  IF NOT EXISTS(SELECT 1 FROM public.company_qr_codes WHERE public_token='qr-compatibility-ci') THEN
   RAISE EXCEPTION 'Compatibility bridge blocked the old public reader';END IF;
 END IF;
 -- Dal 20300131162000 un QR riservato dice a chi non è collegato che serve l'accesso, e nient'altro:
 -- né nome né destinazione. Un codice sconosciuto resta indistinguibile da uno spento.
 IF public.authorization_resolve_public_qr('qr-compatibility-private-ci') IS DISTINCT FROM '{"available":false,"login_required":true}'::jsonb THEN
  RAISE EXCEPTION 'Reserved QR response exposes more than the login request';END IF;
 IF public.authorization_resolve_public_qr('unknown-ci-token') IS DISTINCT FROM '{"available":false}'::jsonb
  OR public.authorization_resolve_public_qr('') IS DISTINCT FROM '{"available":false}'::jsonb THEN
  RAISE EXCEPTION 'Unavailable public QR response leaks existence';END IF;
END $$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT scan_count FROM public.company_qr_codes WHERE id='af190000-0000-4000-a000-000000000020')<>1
  OR (SELECT count(*) FROM public.company_qr_scan_logs WHERE company_id='af190000-0000-4000-a000-000000000001')<>1 THEN
  RAISE EXCEPTION 'Public QR native scan callback did not run exactly once';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_qr_scan_logs
  WHERE company_id='af190000-0000-4000-a000-000000000001'
  AND qr_code_id='af190000-0000-4000-a000-000000000020' AND scan_status='opened' AND user_id IS NULL
  AND device_info='{"language":"it","platform":"CI"}'::jsonb) THEN
  RAISE EXCEPTION 'Public QR scan metadata was not derived from its token';END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$BEGIN
 IF NOT (public.authorization_resolve_public_qr('qr-compatibility-ci')->>'available')::boolean THEN
  RAISE EXCEPTION 'Signed-in public QR reader failed';END IF;
END $$;
RESET ROLE;
ROLLBACK;
