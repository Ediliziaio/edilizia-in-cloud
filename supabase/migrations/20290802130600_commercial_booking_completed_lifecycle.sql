-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- The native CRM can complete a booking using is_completed without changing
-- status. A public token must not reopen that appointment or send reminders.
-- Preserve the existing functions' grants, fencing and transaction boundaries.
DO $completed_booking$
DECLARE definition text;marker text;finished text;
BEGIN
 finished:='coalesce((to_jsonb(a)->>''is_completed'')::boolean,false) OR a.status IN(''completato'',''completed'')';
 definition:=pg_get_functiondef('public.commercial_manage_booking(text,text,date,time,uuid,text)'::regprocedure);
 marker:='IF a.status=''completato'' THEN';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking completion guard contract changed';END IF;
 EXECUTE replace(definition,marker,'IF '||finished||' THEN');

 definition:=pg_get_functiondef('public.commercial_booking_from_token(text)'::regprocedure);
 marker:='''pending_assignment'',a.booking_pending_assignment';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking completion DTO contract changed';END IF;
 EXECUTE replace(definition,marker,marker||',''is_completed'',('||finished||')');

 definition:=pg_get_functiondef('private.commercial_booking_enqueue(uuid,text,jsonb,timestamptz)'::regprocedure);
 marker:='(p_kind NOT LIKE ''reminder_%'' OR p_when>now())';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking reminder enqueue contract changed';END IF;
 EXECUTE replace(definition,marker,'(p_kind NOT LIKE ''reminder_%'' OR (p_when>now() AND NOT ('||finished||')))');

 definition:=pg_get_functiondef('public.commercial_booking_effect_validate(uuid,uuid)'::regprocedure);
 marker:=' IF e.kind LIKE ''reminder_%'' AND a.booking_pending_assignment THEN';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking reminder validation contract changed';END IF;
 EXECUTE replace(definition,marker,' IF e.kind LIKE ''reminder_%'' AND ('||finished||') THEN RETURN NULL;END IF;'||E'\n'||marker);

 definition:=pg_get_functiondef('public.commercial_assign_booking(uuid,uuid)'::regprocedure);
 -- Preserve its existing status list while adding the independent CRM flag.
 marker:='IF NOT a.booking_pending_assignment OR coalesce(a.status,'''')';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Booking assignment completion contract changed';END IF;
 EXECUTE replace(definition,marker,'IF ('||finished||') OR NOT a.booking_pending_assignment OR coalesce(a.status,'''')');
END $completed_booking$;

-- Preserve the legacy token DTO's return contract. Its status field already
-- supports the completed screen, including completion via the CRM checkbox.
DO $legacy_completed_booking$
DECLARE definition text;marker text;
BEGIN
 IF to_regprocedure('public.appuntamento_pubblico_da_token(text)') IS NULL THEN RETURN;END IF;
 definition:=pg_get_functiondef('public.appuntamento_pubblico_da_token(text)'::regprocedure);
 marker:='a.status, a.title';
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Legacy booking completion DTO contract changed';END IF;
 EXECUTE replace(definition,marker,'CASE WHEN coalesce((to_jsonb(a)->>''is_completed'')::boolean,false) OR a.status IN(''completato'',''completed'') THEN ''completato'' ELSE a.status END, a.title');
END $legacy_completed_booking$;
