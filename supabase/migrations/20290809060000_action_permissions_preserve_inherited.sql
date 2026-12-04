-- Updating action metadata must not normalize unrelated legacy capabilities.
-- A genuine legacy edit/insert still follows the exact historical trigger.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE signature regprocedure:='public.permessi_modifica_segue_visibilita()'::regprocedure;
 source_hash text;definition text;acl aclitem[];guard text:=$guard$
  -- authorization_metadata_only: preserve the exact previous coarse values.
  IF TG_OP='UPDATE' AND NEW.action_permissions IS DISTINCT FROM OLD.action_permissions
    AND (to_jsonb(NEW)-ARRAY['action_permissions','action_permissions_revision','updated_at'])
      IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['action_permissions','action_permissions_revision','updated_at']) THEN
    RETURN NEW;
  END IF;
$guard$;
 expected text;
BEGIN
 SELECT md5(p.prosrc),pg_get_functiondef(p.oid),p.proacl INTO source_hash,definition,acl FROM pg_proc p WHERE p.oid=signature;
 -- Known source in main and live. Never patch an unrecognized implementation.
 IF source_hash<>'624536bb93d2daeebc79119ce406c0fa' THEN
  IF position(guard IN definition)>0 AND md5(replace((SELECT prosrc FROM pg_proc WHERE oid=signature),guard,''))='624536bb93d2daeebc79119ce406c0fa' THEN
   RETURN;
  END IF;
  RAISE EXCEPTION 'Il trigger precedente è cambiato: confrontare la definizione prima di applicare.';
 END IF;
 IF (SELECT prosecdef FROM pg_proc WHERE oid=signature) THEN RAISE EXCEPTION 'Attributi del trigger non riconosciuti.';END IF;
 SELECT md5(replace(p.prosrc,E'\nbegin\n',E'\nbegin\n'||guard)) INTO expected FROM pg_proc p WHERE p.oid=signature;
 EXECUTE replace(definition,E'\nbegin\n',E'\nbegin\n'||guard);
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=signature) IS DISTINCT FROM expected
  OR (SELECT proacl FROM pg_proc WHERE oid=signature) IS DISTINCT FROM acl
  OR (SELECT prosecdef FROM pg_proc WHERE oid=signature) THEN
  RAISE EXCEPTION 'Verifica del trigger fallita: rollback completo.';
 END IF;
END;
$migration$;
COMMIT;
