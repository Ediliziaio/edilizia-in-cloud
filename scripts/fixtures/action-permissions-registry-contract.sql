-- Validate the shared callback ABI before exercising individual resources.
-- No permission rows, readiness flags or application data are changed.
BEGIN;
DO $registry_contract$
BEGIN
 IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN
  RAISE EXCEPTION 'Unexpected permission activation before separate approval';
 END IF;
 IF EXISTS (
  SELECT 1 FROM private.authorization_actions a
  LEFT JOIN pg_proc p ON p.oid=a.grant_check::oid
  WHERE a.grant_check IS NOT NULL AND (
   p.oid IS NULL OR p.prorettype<>'boolean'::regtype OR p.pronargs<>3 OR
   p.proargtypes[0]<>'uuid'::regtype OR p.proargtypes[1]<>'uuid'::regtype OR
   p.proargtypes[2]<>'text'::regtype
  )
 ) THEN RAISE EXCEPTION 'Permission recipient callback contract mismatch'; END IF;
 IF EXISTS (
  SELECT 1 FROM private.authorization_actions a
  LEFT JOIN pg_proc p ON p.oid=a.delegation_check::oid
  WHERE a.delegation_check IS NOT NULL AND (
   p.oid IS NULL OR p.prorettype<>'jsonb'::regtype OR p.pronargs<>2 OR
   p.proargtypes[0]<>'uuid'::regtype OR p.proargtypes[1]<>'text'::regtype
  )
 ) THEN RAISE EXCEPTION 'Permission delegation callback contract mismatch'; END IF;
 IF EXISTS (
  SELECT 1 FROM private.authorization_actions
  WHERE binding_ready AND (grant_check IS NULL OR
    (delegable AND delegation_check IS NULL))
 ) THEN RAISE EXCEPTION 'Ready permission lacks its recipient or delegation callback'; END IF;
END $registry_contract$;
ROLLBACK;
