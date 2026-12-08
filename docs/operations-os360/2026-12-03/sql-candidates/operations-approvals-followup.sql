-- LOCAL CANDIDATE (increment 21). Requires operations-approvals-next-notify.sql.
-- Follow-up of the 2–3 step approvals, always on the existing bell:
--  * an expired request closes the open reminders even without a vote (sweep);
--  * whoever regains the permission while it's their turn receives the reminder (sweep);
--  * reminder to the same person after N minutes, and alert to the flow author after M minutes,
--    both optional (policy approval_reminder_minutes / approval_escalation_minutes);
--  * the author learns the outcome: approved, rejected, no longer valid, expired.
-- No decision changes hands: reminder and escalation only inform. One alert per person, request
-- and step (unique index). The sweep takes "now" as a parameter so time can be simulated.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE UNIQUE INDEX IF NOT EXISTS operations_approval_followup_unique
 ON public.notifications(company_id,user_id,entity_id,action_url)
 WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome');

-- Minutes read from the frozen policy; NULL if absent or invalid.
CREATE OR REPLACE FUNCTION private.operations_approval_minutes(p_policy jsonb,p_key text) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN jsonb_typeof(p_policy->p_key)='number' AND (p_policy->>p_key)::numeric=trunc((p_policy->>p_key)::numeric)
  AND (p_policy->>p_key)::numeric BETWEEN 15 AND 1440 THEN (p_policy->>p_key)::numeric::integer END
$$;
-- Start of the current turn, from the receipt (not from the notification, which its recipient can edit):
-- step 1 = creation of the request; step N = time of the previous vote.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_started(p_receipt private.operations_approval_receipts) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN jsonb_array_length(p_receipt.approval_steps)=0
  THEN (SELECT p.created_at FROM public.ai_action_proposals p WHERE p.id=p_receipt.proposal_id AND p.company_id=p_receipt.company_id)
  ELSE (p_receipt.approval_steps->(jsonb_array_length(p_receipt.approval_steps)-1)->>'decided_at')::timestamptz END
$$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_started(private.operations_approval_receipts) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.operations_approval_minutes(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

-- Same rules as the increment 20 trigger, now reusable by the sweep.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_sync(p_receipt private.operations_approval_receipts,p_now timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE levels jsonb;total integer;idx integer;next_id uuid;flow uuid;flow_name text;label text;r private.operations_approval_receipts:=p_receipt;aperta boolean;
BEGIN
 BEGIN levels:=private.operations_approval_levels(r.snapshot->'policy');EXCEPTION WHEN OTHERS THEN RETURN NULL;END;
 IF levels IS NULL THEN RETURN NULL;END IF;
 total:=jsonb_array_length(levels);idx:=jsonb_array_length(r.approval_steps)+1;
 aperta:=EXISTS(SELECT 1 FROM public.ai_action_proposals p WHERE p.id=r.proposal_id AND p.company_id=r.company_id AND p.status='pending');
 IF r.state='pending' AND aperta AND idx<=total AND r.expires_at>p_now THEN next_id:=lower(levels->(idx-1)->>'approver_id')::uuid;END IF;
 -- Turn reminders and reminders of anyone who is no longer up: read.
 UPDATE public.notifications SET is_read=true
  WHERE type IN ('operations_approval_turn','operations_approval_reminder') AND company_id=r.company_id AND entity_id=r.proposal_id
    AND NOT is_read AND user_id IS DISTINCT FROM next_id;
 -- «Approvazione ferma» for a step that is no longer waiting (decided, moved on, closed): read.
 UPDATE public.notifications SET is_read=true
  WHERE type='operations_approval_escalation' AND company_id=r.company_id AND entity_id=r.proposal_id AND NOT is_read
    AND (next_id IS NULL OR action_url NOT LIKE '%&passaggio='||idx);
 IF next_id IS NULL OR r.snapshot->'policy'->'notify_approvers'='false'::jsonb
  OR NOT private.operations_approval_steps_valid(r,false)
  OR NOT private.operations_approver_allowed_single(next_id,r.company_id,r.snapshot) THEN
  RETURN NULL;
 END IF;
 SELECT f.id,nullif(btrim(f.name),'') INTO flow,flow_name FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
  WHERE q.id=r.queue_id AND q.company_id=r.company_id;
 IF flow IS NULL THEN RETURN NULL;END IF;
 label:=btrim(levels->(idx-1)->>'label');
 INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
 VALUES(r.company_id,next_id,'operations_approval_turn','Tocca a te approvare',
  left(format('%s · passaggio %s di %s: %s',coalesce(flow_name,'Automazione'),idx,total,label),300),
  'ai_action_proposal',r.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni')
 ON CONFLICT (company_id,user_id,entity_id) WHERE type='operations_approval_turn' DO NOTHING;
 RETURN next_id;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_sync(private.operations_approval_receipts,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- One single outcome to the flow author, once per request.
CREATE OR REPLACE FUNCTION private.operations_approval_outcome_notify(p_receipt private.operations_approval_receipts,p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE flow uuid;flow_name text;author uuid;title text;
BEGIN
 IF p_receipt.snapshot->'policy'->'notify_approvers'='false'::jsonb THEN RETURN;END IF;
 SELECT f.id,nullif(btrim(f.name),''),f.created_by INTO flow,flow_name,author FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
  WHERE q.id=p_receipt.queue_id AND q.company_id=p_receipt.company_id;
 IF flow IS NULL OR author IS NULL OR NOT private.commercial_member(author,p_receipt.company_id) THEN RETURN;END IF;
 title:=CASE p_outcome WHEN 'approved' THEN 'Richiesta approvata' WHEN 'rejected' THEN 'Richiesta rifiutata' WHEN 'expired' THEN 'Richiesta scaduta senza decisione' ELSE 'Richiesta non più valida' END;
 INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
 VALUES(p_receipt.company_id,author,'operations_approval_outcome',title,left(coalesce(flow_name,'Automazione'),300),
  'ai_action_proposal',p_receipt.proposal_id,'/azienda/marketing/automazioni/'||flow||'?tab=impostazioni&esito=1')
 ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_outcome_notify(private.operations_approval_receipts,text) FROM PUBLIC,anon,authenticated,service_role;

-- The increment 20 trigger now uses the shared function and also notifies the outcome.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_notify() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  PERFORM private.operations_approval_turn_sync(NEW,clock_timestamp());
  IF TG_OP='UPDATE' AND OLD.state='pending' AND NEW.state IN('approved','rejected','invalid')
   AND private.operations_approval_levels(NEW.snapshot->'policy') IS NOT NULL THEN
   PERFORM private.operations_approval_outcome_notify(NEW,CASE WHEN NEW.state='invalid' AND NEW.expires_at<=clock_timestamp() THEN 'expired' ELSE NEW.state END);
  END IF;
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_turn_notify: %',SQLERRM;
 END;
 RETURN NULL;
END $$;

-- The sweep: called by the cron every 5 minutes; p_now only for tests.
-- Each request is re-read and locked (SKIP LOCKED: if someone is voting, it is handled next time).
-- Expired requests are handled once (open alerts or outcome still to send): they never take
-- the place of the live ones.
CREATE OR REPLACE FUNCTION private.operations_approval_followup(p_now timestamptz DEFAULT clock_timestamp()) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE k record;r private.operations_approval_receipts;levels jsonb;idx integer;next_id uuid;turn_at timestamptz;remind integer;escalate integer;ttl integer;
 flow uuid;flow_name text;author uuid;url text;label text;n_exp integer:=0;n_rem integer:=0;n_esc integer:=0;n_turn integer:=0;n_skip integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('operations_approval_followup',0)) THEN RETURN jsonb_build_object('skipped',true);END IF;
 FOR k IN
  (SELECT company_id,proposal_id FROM private.operations_approval_receipts x
    WHERE x.state='pending' AND x.snapshot->'policy'?'approval_levels' AND x.expires_at<=p_now
      AND (EXISTS(SELECT 1 FROM public.notifications n WHERE n.company_id=x.company_id AND n.entity_id=x.proposal_id AND NOT n.is_read
                   AND n.type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation'))
           OR (x.snapshot->'policy'->'notify_approvers' IS DISTINCT FROM 'false'::jsonb
               AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.company_id=x.company_id AND n.entity_id=x.proposal_id AND n.type='operations_approval_outcome')))
    ORDER BY x.expires_at LIMIT 100)
  UNION ALL
  (SELECT company_id,proposal_id FROM private.operations_approval_receipts x
    WHERE x.state='pending' AND x.snapshot->'policy'?'approval_levels' AND x.expires_at>p_now
    ORDER BY x.expires_at LIMIT 200)
 LOOP
  BEGIN
   SELECT * INTO r FROM private.operations_approval_receipts WHERE company_id=k.company_id AND proposal_id=k.proposal_id AND state='pending' FOR UPDATE SKIP LOCKED;
   IF NOT FOUND THEN n_skip:=n_skip+1;CONTINUE;END IF;
   levels:=private.operations_approval_levels(r.snapshot->'policy');
   IF levels IS NULL THEN CONTINUE;END IF;
   IF r.expires_at<=p_now THEN
    UPDATE public.notifications SET is_read=true WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation')
     AND company_id=r.company_id AND entity_id=r.proposal_id AND NOT is_read;
    PERFORM private.operations_approval_outcome_notify(r,'expired');
    n_exp:=n_exp+1;CONTINUE;
   END IF;
   next_id:=private.operations_approval_turn_sync(r,p_now);
   IF next_id IS NULL THEN CONTINUE;END IF;
   n_turn:=n_turn+1;
   remind:=private.operations_approval_minutes(r.snapshot->'policy','approval_reminder_minutes');
   escalate:=private.operations_approval_minutes(r.snapshot->'policy','approval_escalation_minutes');
   ttl:=coalesce(private.operations_approval_minutes(r.snapshot->'policy','approval_ttl_minutes'),60);
   IF remind>=ttl THEN remind:=NULL;END IF;
   IF escalate>=ttl THEN escalate:=NULL;END IF;
   turn_at:=private.operations_approval_turn_started(r);
   IF turn_at IS NULL OR (remind IS NULL AND escalate IS NULL) THEN CONTINUE;END IF;
   idx:=jsonb_array_length(r.approval_steps)+1;label:=btrim(levels->(idx-1)->>'label');
   SELECT f.id,nullif(btrim(f.name),''),f.created_by INTO flow,flow_name,author FROM public.automation_queue q JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id
    WHERE q.id=r.queue_id AND q.company_id=r.company_id;
   IF flow IS NULL THEN CONTINUE;END IF;
   url:='/azienda/marketing/automazioni/'||flow||'?tab=impostazioni&passaggio='||idx;
   IF remind IS NOT NULL AND turn_at<=p_now-make_interval(mins=>remind) THEN
    INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    VALUES(r.company_id,next_id,'operations_approval_reminder','Promemoria: aspetta la tua approvazione',
     left(format('%s · passaggio %s: %s',coalesce(flow_name,'Automazione'),idx,label),300),'ai_action_proposal',r.proposal_id,url)
    ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
    IF FOUND THEN n_rem:=n_rem+1;END IF;
   END IF;
   IF escalate IS NOT NULL AND turn_at<=p_now-make_interval(mins=>escalate) AND author IS NOT NULL AND author<>next_id
    AND private.commercial_member(author,r.company_id) THEN
    INSERT INTO public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
    VALUES(r.company_id,author,'operations_approval_escalation','Approvazione ferma',
     left(format('%s · passaggio %s (%s) aspetta da più di %s',coalesce(flow_name,'Automazione'),idx,label,
      CASE WHEN escalate<60 THEN escalate||' minuti' WHEN escalate=60 THEN '1 ora' WHEN escalate%60=0 THEN (escalate/60)||' ore' ELSE replace(round(escalate/60.0,1)::text,'.',',')||' ore' END),300),
     'ai_action_proposal',r.proposal_id,url)
    ON CONFLICT (company_id,user_id,entity_id,action_url) WHERE type IN ('operations_approval_reminder','operations_approval_escalation','operations_approval_outcome') DO NOTHING;
    IF FOUND THEN n_esc:=n_esc+1;END IF;
   END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_followup %: %',k.proposal_id,SQLERRM;
  END;
 END LOOP;
 RETURN jsonb_build_object('expired',n_exp,'turns',n_turn,'reminders',n_rem,'escalations',n_esc,'busy',n_skip);
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_followup(timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- A proposal that leaves «pending» through another path also closes reminders and escalations.
CREATE OR REPLACE FUNCTION private.operations_approval_turn_close() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
BEGIN
 BEGIN
  UPDATE public.notifications SET is_read=true
   WHERE type IN('operations_approval_turn','operations_approval_reminder','operations_approval_escalation')
     AND company_id=NEW.company_id AND entity_id=NEW.id AND NOT is_read;
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'operations_approval_turn_close: %',SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.operations_approval_turn_close() FROM PUBLIC,anon,authenticated,service_role;

-- Light SQL job, no secrets. Rescheduled idempotently.
DO $cron$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='operations-approval-followup';
  PERFORM cron.schedule('operations-approval-followup','*/5 * * * *','SELECT private.operations_approval_followup()');
 END IF;
END $cron$;
