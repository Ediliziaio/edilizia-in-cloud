-- LOCAL CANDIDATE (incremento 20). Requires operations-approvals-multilevel.sql.
-- Bell notification to the person whose approval turn it is, reusing
-- public.notifications. No new table, no grant, no change to the reviewed
-- prepare/decide/claim functions: an AFTER trigger on the private receipt reads
-- the state they already write. A notification failure never blocks a vote.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- One turn notification per company, person and proposal. An approver appears
-- at most once in the levels, so this is also "one per level".
CREATE UNIQUE INDEX IF NOT EXISTS operations_approval_turn_unique
 ON public.notifications(company_id,user_id,entity_id)
 WHERE type='operations_approval_turn';

CREATE OR REPLACE FUNCTION private.operations_approval_turn_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE levels jsonb;total integer;idx integer;next_id uuid;flow uuid;flow_name text;label text;
BEGIN
 BEGIN
  levels:=private.operations_approval_levels(NEW.snapshot->'policy');
 EXCEPTION WHEN OTHERS THEN RETURN NULL;
 END;
 IF levels IS NULL THEN RETURN NULL;END IF;
 total:=jsonb_array_length(levels);
 idx:=jsonb_array_length(NEW.approval_steps)+1;
 IF NEW.state='pending' AND idx<=total THEN next_id:=lower(levels->(idx-1)->>'approver_id')::uuid;END IF;

 BEGIN
  -- Whoever is no longer the current turn (voted, rejected, expired, invalid,
  -- approved) sees the old reminder as read. Nothing is deleted.
  UPDATE public.notifications SET is_read=true
   WHERE type='operations_approval_turn' AND company_id=NEW.company_id AND entity_id=NEW.proposal_id
     AND NOT is_read AND user_id IS DISTINCT FROM next_id;

  IF next_id IS NULL OR NEW.snapshot->'policy'->'notify_approvers'='false'::jsonb
   OR NEW.expires_at<=clock_timestamp()
   OR NOT private.operations_approval_steps_valid(NEW,false)
   OR NOT private.operations_approver_allowed_single(next_id,NEW.company_id,NEW.snapshot)
   OR NOT EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=NEW.proposal_id AND p.company_id=NEW.company_id AND p.status='pending') THEN
   RETURN NULL;
  END IF;

  SELECT f.id,nullif(btrim(f.name),'') INTO flow,flow_name
   FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
   WHERE q.id=NEW.queue_id AND q.company_id=NEW.company_id;
  IF flow IS NULL THEN RETURN NULL;END IF;
  label:=btrim(levels->(idx-1)->>'label');

  INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
  VALUES(NEW.company_id,next_id,'operations_approval_turn','Tocca a te approvare',
   left(format('%s · passaggio %s di %s: %s',coalesce(flow_name,'Automazione'),idx,total,label),300),
   'ai_action_proposal',NEW.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni')
  ON CONFLICT (company_id,user_id,entity_id) WHERE type='operations_approval_turn' DO NOTHING;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'operations_approval_turn_notify: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_notify() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_approval_turn_notify ON private.operations_approval_receipts;
CREATE TRIGGER operations_approval_turn_notify
 AFTER INSERT OR UPDATE OF approval_steps,state ON private.operations_approval_receipts
 FOR EACH ROW EXECUTE FUNCTION private.operations_approval_turn_notify();

-- A proposal can leave 'pending' without touching the receipt (e.g. the generic
-- expire_old_action_proposals job): close its open turn reminders as well.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_close() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  UPDATE public.notifications SET is_read=true
   WHERE type='operations_approval_turn' AND company_id=NEW.company_id AND entity_id=NEW.id AND NOT is_read;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'operations_approval_turn_close: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_close() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS operations_approval_turn_close ON public.ai_action_proposals;
CREATE TRIGGER operations_approval_turn_close
 AFTER UPDATE OF status ON public.ai_action_proposals
 FOR EACH ROW WHEN (OLD.status='pending' AND NEW.status IS DISTINCT FROM 'pending')
 EXECUTE FUNCTION private.operations_approval_turn_close();
