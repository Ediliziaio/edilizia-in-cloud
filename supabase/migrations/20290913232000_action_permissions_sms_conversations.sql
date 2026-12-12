-- Shared conversations retain every native source and other channel. Only the
-- owner-context routes need this extra SMS filter: the existing invoker routes
-- already enforce the sms_logs restrictive RLS, including inlined native SQL.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = "$user", public, extensions;
CREATE VIEW private.authorization_sms_conversation_messages WITH(security_invoker=true,security_barrier=true)AS
 SELECT m.* FROM public.v_conversazioni_messaggi m WHERE m.canale IS DISTINCT FROM'sms'
 OR public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),m.company_id,'can_view_sms_marketing.3');
REVOKE ALL ON private.authorization_sms_conversation_messages FROM PUBLIC,anon,authenticated,service_role;
DO $native$
DECLARE target record;entry record;raw record;definition text;body text;view_source text;original_acl aclitem[];
BEGIN
 SELECT pg_get_viewdef('public.v_conversazioni_messaggi'::regclass,true)INTO view_source;
 -- 1e619ab5…: la vista dopo le letture dei partner di main (20290826170000-190000, 20290901653000).
 IF md5(view_source)<>ALL(ARRAY['1a812df95d8f7d36c2d0adc381ca8f20','1e619ab5cb3b70299b2715fc745f430a'])THEN RAISE EXCEPTION'SMS conversation view source drift'USING ERRCODE='55000';END IF;
 FOR target IN SELECT * FROM(VALUES
 ('public.conversazioni_non_lette(uuid)','e0bfe1440a4aff3d2319eed77d5bd9b8'),
 ('public.conversazioni_lista(uuid)','e333c6206c1ca00e0f6715683d3a8982'),
 ('public.conversazione_timeline(text,uuid)','afea4157056d730c8978aa3d73e6f842'),
 ('public.conversazioni_cerca(uuid,text)','f00685b78b4250d0019ceed40a24999e')
 )t(signature,hash)LOOP
 SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure(target.signature);
 IF entry.oid IS NULL OR position('private.commercial_rpc_restricted('IN entry.prosrc)=0 THEN RAISE EXCEPTION'SMS conversation dispatcher drift: %',target.signature USING ERRCODE='55000';END IF;
 SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
 IF raw.oid IS NULL OR NOT raw.prosecdef OR md5(raw.prosrc)<>target.hash OR cardinality(string_to_array(raw.prosrc,'public.v_conversazioni_messaggi'))<>2 THEN RAISE EXCEPTION'SMS conversation native source drift: %',target.signature USING ERRCODE='55000';END IF;
 body:=replace(raw.prosrc,'public.v_conversazioni_messaggi','private.authorization_sms_conversation_messages');definition:=pg_get_functiondef(raw.oid);original_acl:=raw.proacl;
 EXECUTE replace(definition,raw.prosrc,body);
 IF EXISTS(SELECT 1 FROM pg_proc WHERE oid=raw.oid AND(proacl IS DISTINCT FROM original_acl OR proowner<>raw.proowner OR NOT prosecdef))THEN RAISE EXCEPTION'SMS conversation privilege changed'USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
COMMIT;
