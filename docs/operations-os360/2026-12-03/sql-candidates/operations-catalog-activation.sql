-- LOCAL CANDIDATE (increment 22). When a flow created from the OS360 catalogue is published, record
-- when (config_json.operations_attivo_dal). The periodic producer considers only delays that start
-- from that day: activating it never pulls in the backlog (133 overdue tasks in Demo Azienda 2).
-- Only on catalogue flows (operations_catalog_id); every other flow unchanged.
-- After the review:
--  * also stamps a restore from the bin (the status comes back via trg_automazione_cestino_stato:
--    this trigger is called zz_ to run after it);
--  * the date can't be edited by hand: only a new publication updates it;
--  * catalogue flows already published get today's date (from now on, no backlog).
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.operations_catalog_activation_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pubblica boolean;
BEGIN
 IF NOT coalesce(NEW.config_json ? 'operations_catalog_id',false) THEN RETURN NEW;END IF;
 pubblica:=NEW.status='published' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'published');
 IF pubblica THEN
  NEW.config_json:=jsonb_set(NEW.config_json,'{operations_attivo_dal}',to_jsonb(clock_timestamp()));
 ELSIF TG_OP='UPDATE' AND NEW.config_json->'operations_attivo_dal' IS DISTINCT FROM OLD.config_json->'operations_attivo_dal' THEN
  -- Not a publication: the activation date stays the one that was recorded.
  NEW.config_json:=CASE WHEN OLD.config_json ? 'operations_attivo_dal'
   THEN jsonb_set(NEW.config_json,'{operations_attivo_dal}',OLD.config_json->'operations_attivo_dal')
   ELSE NEW.config_json-'operations_attivo_dal' END;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.operations_catalog_activation_stamp() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_catalog_activation_stamp ON public.automation_flows;
DROP TRIGGER IF EXISTS zz_operations_catalog_activation_stamp ON public.automation_flows;
CREATE TRIGGER zz_operations_catalog_activation_stamp
 BEFORE INSERT OR UPDATE ON public.automation_flows
 FOR EACH ROW EXECUTE FUNCTION private.operations_catalog_activation_stamp();

-- Catalogue flows already published without a date: activation = now.
UPDATE public.automation_flows f SET config_json=jsonb_set(f.config_json,'{operations_attivo_dal}',to_jsonb(clock_timestamp()))
 WHERE f.status='published' AND f.deleted_at IS NULL AND f.config_json ? 'operations_catalog_id' AND NOT f.config_json ? 'operations_attivo_dal';
