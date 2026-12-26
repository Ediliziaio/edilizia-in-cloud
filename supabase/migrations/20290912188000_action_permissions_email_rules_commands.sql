-- Positive assistant grants have finite sequence commands. Existing native
-- routing rules retain their RLS; private mailbox ownership is never granted.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_email_sequence_origins(
 sequence_id uuid PRIMARY KEY REFERENCES public.sequenze(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 -- Provenance survives removal of the actor's profile; that removal revokes
 -- authority instead of turning the sequence into an untracked legacy one.
 actor_id uuid NOT NULL
);
ALTER TABLE private.authorization_email_sequence_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_email_sequence_origins FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS authorization_email_sequence_outbox ON public.sequenze_invii(outbox_id,company_id) WHERE outbox_id IS NOT NULL;

CREATE FUNCTION private.authorization_email_rules_authority(_company uuid,_actor uuid,_native boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;
BEGIN
 IF _actor IS NULL OR NOT private.authorization_email_settings_eligible(_company,_actor,'company')THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 RETURN public.authorization_allowed(snapshot,'email_operativa.11',_company,_native,true,true,_actor)
 AND public.authorization_allowed(snapshot,'email_operativa.1',_company,true,true,true,_actor)
 AND public.authorization_allowed(snapshot,'email_operativa.2',_company,true,true,true,_actor);
END;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_rules_authority(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_email_rules_granted(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_rules_authority(_company,auth.uid(),false); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_rules_granted(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_rules_granted(uuid) TO authenticated;
CREATE FUNCTION public.authorization_email_rules_read(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->'email_operativa.11'->>'granted')::boolean,false)
 AND public.authorization_email_overlay(_context,_company,'email_operativa.1')
 AND public.authorization_email_overlay(_context,_company,'email_operativa.2')
 AND public.authorization_email_overlay(_context,_company,'email_operativa.11'); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_rules_read(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_rules_read(jsonb,uuid) TO authenticated;

CREATE FUNCTION private.authorization_email_sequence_owned(_company uuid,_id uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _actor IS NOT NULL AND EXISTS(SELECT 1 FROM public.sequenze s
 JOIN public.email_oauth_connections c ON c.id=s.oauth_connection_id AND c.company_id=s.company_id AND c.user_id=_actor
 WHERE s.id=_id AND s.company_id=_company AND s.created_by=_actor AND coalesce(c.status,'active')='active');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_sequence_owned(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE VIEW private.authorization_email_sequences WITH(security_barrier=true) AS
 SELECT s.id,s.company_id,private.authorization_email_confirmation_payload(to_jsonb(s),ARRAY['id','company_id','nome','tipo','attiva','modalita_invio','step','limite_invii_giorno','oauth_connection_id','approvata_da','approvata_at','created_by','created_at','updated_at']) AS payload
 FROM public.sequenze s WHERE public.authorization_email_rules_read((SELECT public.authorization_email_read_context()),s.company_id)
 AND s.created_by=auth.uid() AND EXISTS(SELECT 1 FROM public.email_oauth_connections c WHERE c.id=s.oauth_connection_id AND c.company_id=s.company_id AND c.user_id=auth.uid() AND coalesce(c.status,'active')='active');
CREATE VIEW private.authorization_email_sequence_runs WITH(security_barrier=true) AS
 SELECT e.id,e.company_id,private.authorization_email_confirmation_payload(to_jsonb(e),ARRAY['id','sequenza_id','company_id','destinatario','destinatario_nome','thread_id','entita_tipo','entita_id','step_corrente','stato','prossimo_invio_at','ultimo_invio_at','fermata_motivo','ancora_at','created_at','updated_at'])
 ||jsonb_build_object('sequenza',jsonb_build_object('nome',s.payload->>'nome','tipo',s.payload->>'tipo')) AS payload
 FROM public.sequenze_esecuzioni e JOIN private.authorization_email_sequences s ON s.id=e.sequenza_id AND s.company_id=e.company_id
 WHERE e.created_by=auth.uid() AND EXISTS(SELECT 1 FROM public.email_oauth_connections c WHERE c.id=e.oauth_connection_id AND c.company_id=e.company_id AND c.user_id=auth.uid() AND coalesce(c.status,'active')='active');
CREATE VIEW private.authorization_email_sequence_sends WITH(security_barrier=true) AS
 SELECT i.id,i.company_id,private.authorization_email_confirmation_payload(to_jsonb(i),ARRAY['id','esecuzione_id','sequenza_id','company_id','step_index','outbox_id','oggetto','corpo_anteprima','stato','creato_at','inviato_at']) AS payload
 FROM public.sequenze_invii i JOIN private.authorization_email_sequence_runs e ON e.id=i.esecuzione_id AND e.company_id=i.company_id
 WHERE i.outbox_id IS NULL OR EXISTS(SELECT 1 FROM public.email_outbox o WHERE o.id=i.outbox_id AND o.company_id=i.company_id AND o.user_id=auth.uid());
REVOKE ALL ON private.authorization_email_sequences,private.authorization_email_sequence_runs,private.authorization_email_sequence_sends FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_email_sequences,private.authorization_email_sequence_runs,private.authorization_email_sequence_sends TO authenticated;
CREATE FUNCTION public.authorization_email_sequence_list(_company uuid,_kind text)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$ BEGIN
 IF _kind='sequence' THEN RETURN QUERY SELECT payload FROM private.authorization_email_sequences WHERE company_id=_company ORDER BY payload->>'created_at' DESC LIMIT 200;
 ELSIF _kind='run' THEN RETURN QUERY SELECT payload FROM private.authorization_email_sequence_runs WHERE company_id=_company ORDER BY payload->>'updated_at' DESC LIMIT 200;
 ELSIF _kind='send' THEN RETURN QUERY SELECT payload FROM private.authorization_email_sequence_sends WHERE company_id=_company AND payload->>'stato'='in_attesa_conferma' ORDER BY payload->>'creato_at' LIMIT 100;
 ELSE RAISE EXCEPTION 'Unknown sequence list' USING ERRCODE='22023';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_sequence_list(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_sequence_list(uuid,text) TO authenticated;

DO $native$
DECLARE target record;entry oid;native record;body text;found integer;
BEGIN
 -- La seconda impronta è lo stesso codice nella forma installata in produzione (spazi e commenti; 26/12/2026).
 FOR target IN SELECT * FROM(VALUES
 ('sequenza_approva_attiva',2,'a50b487fe44bbce064f045d4532a11f0','authorization_email_sequence_approve'),
 ('sequenza_enroll',9,'96629b3d400b90e647a5c5dd227b9493,88f2b67f5db6dae5d2d9f7d7ad7a70c2','authorization_email_sequence_enroll'),
 ('sequenza_esecuzione_stato',2,'afb4c86fbe9bc376fc00f5a33b7a3276,e5a4c5869ce9e1f54b7a6dba2000ea66','authorization_email_sequence_state'),
 ('sequenza_invio_conferma',2,'2ccc5b2195a1e58c950c3c4e0ebb5ad7,7319f4aeb86f64f99952360dfb2367ae','authorization_email_sequence_confirm'),
 ('email_learning_dashboard',1,'08eb3940940da56017f76ea670a3e195,38dd5521405197e2c82970becfba88c7','authorization_email_learning_native')
 )t(name,argc,hash,clone) LOOP
 SELECT min(p.oid::bigint)::oid,count(*) INTO entry,found FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name AND p.pronargs=target.argc;
 IF found<>1 THEN RAISE EXCEPTION 'Native sequence signature drift: %',target.name USING ERRCODE='55000';END IF;
 SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid)definition INTO native FROM pg_proc p WHERE p.prosecdef
 AND(p.oid=entry OR p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry::text)
 AND md5(p.prosrc)=ANY(string_to_array(target.hash,',')) ORDER BY(p.oid=entry)DESC LIMIT 1;
 IF native.oid IS NULL THEN RAISE EXCEPTION 'Native sequence source drift: %',target.name USING ERRCODE='55000';END IF;
 body:=CASE WHEN target.name='email_learning_dashboard' THEN native.prosrc ELSE replace(native.prosrc,'NOT public.is_email_staff_interno()','false')END;
 IF body=native.prosrc AND target.name<>'email_learning_dashboard' THEN RAISE EXCEPTION 'Native sequence whitelist drift: %',target.name USING ERRCODE='55000';END IF;
 EXECUTE regexp_replace(replace(native.definition,native.prosrc,body),'CREATE OR REPLACE FUNCTION [^(]+\(','CREATE OR REPLACE FUNCTION private.'||target.clone||'(');
 EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',target.clone,pg_get_function_identity_arguments(native.oid));
 END LOOP;
END $native$;

CREATE FUNCTION public.authorization_email_sequence_command(_kind text,_id uuid DEFAULT NULL,_input jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid:=public.get_effective_company_id();actor uuid:=auth.uid();s public.sequenze;e public.sequenze_esecuzioni;i public.sequenze_invii;
 conn uuid;context jsonb;name text;steps jsonb;result jsonb;requested_company uuid;
BEGIN
 IF actor IS NULL OR company IS NULL OR jsonb_typeof(_input)<>'object' OR octet_length(_input::text)>262144 THEN RAISE EXCEPTION 'Sequence denied' USING ERRCODE='42501';END IF;
 context:=private.authorization_email_write_context(company);
 IF NOT private.authorization_email_rules_authority(company,actor,false) THEN RAISE EXCEPTION 'Sequence denied' USING ERRCODE='42501';END IF;
 IF _input ? 'company_id' THEN requested_company:=(_input->>'company_id')::uuid;IF requested_company IS DISTINCT FROM company THEN RAISE EXCEPTION 'Sequence tenant denied' USING ERRCODE='42501';END IF;END IF;
 IF _kind IN('save','approve','enroll') AND _id IS NOT NULL THEN SELECT * INTO s FROM public.sequenze WHERE id=_id FOR UPDATE;
 ELSIF _kind='run' THEN SELECT * INTO e FROM public.sequenze_esecuzioni WHERE id=_id FOR UPDATE;SELECT * INTO s FROM public.sequenze WHERE id=e.sequenza_id FOR UPDATE;
 ELSIF _kind='send' THEN SELECT * INTO i FROM public.sequenze_invii WHERE id=_id FOR UPDATE;SELECT * INTO e FROM public.sequenze_esecuzioni WHERE id=i.esecuzione_id FOR UPDATE;SELECT * INTO s FROM public.sequenze WHERE id=i.sequenza_id FOR UPDATE;
 ELSIF _kind<>'save' THEN RAISE EXCEPTION 'Invalid sequence command' USING ERRCODE='22023';END IF;
 IF NOT(_kind='save' AND _id IS NULL) AND(s.id IS NULL OR NOT private.authorization_email_sequence_owned(company,s.id,actor))THEN RAISE EXCEPTION 'Sequence source denied' USING ERRCODE='42501';END IF;
 IF _kind IN('run','send') AND(e.company_id IS DISTINCT FROM company OR e.created_by IS DISTINCT FROM actor
 OR e.sequenza_id IS DISTINCT FROM s.id OR NOT EXISTS(SELECT 1 FROM public.email_oauth_connections c WHERE c.id=e.oauth_connection_id AND c.company_id=company AND c.user_id=actor AND coalesce(c.status,'active')='active'))THEN RAISE EXCEPTION 'Sequence execution denied' USING ERRCODE='42501';END IF;
 IF _kind='send' AND(i.company_id IS DISTINCT FROM company OR i.sequenza_id IS DISTINCT FROM s.id)THEN RAISE EXCEPTION 'Sequence send denied' USING ERRCODE='42501';END IF;
 IF _kind='save' THEN
  name:=nullif(btrim(_input->>'nome'),'');steps:=coalesce(_input->'step','[]');
  IF name IS NULL OR length(name)>200 OR jsonb_typeof(steps)<>'array' OR jsonb_array_length(steps)>50
   OR coalesce(_input->>'tipo','altro')NOT IN('followup_preventivo','sollecito_pagamento','ricontatto_opportunita','conferma_appuntamento','altro')
   OR coalesce(_input->>'modalita_invio','conferma')NOT IN('conferma','automatico')
   OR coalesce((_input->>'limite_invii_giorno')::integer,50)NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid sequence settings' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(steps)v WHERE jsonb_typeof(v)<>'object'
   OR coalesce(v->>'offset_giorni','0')!~'^[0-9]{1,4}$' OR length(coalesce(v->>'oggetto',''))>250
   OR length(coalesce(v->>'corpo_template',''))>50000)THEN RAISE EXCEPTION 'Invalid sequence step' USING ERRCODE='22023';END IF;
  conn:=coalesce((_input->>'oauth_connection_id')::uuid,s.oauth_connection_id);
  IF conn IS NULL THEN SELECT c.id INTO conn FROM public.email_oauth_connections c WHERE c.company_id=company AND c.user_id=actor AND coalesce(c.status,'active')='active' ORDER BY c.created_at,c.id LIMIT 1;END IF;
  IF conn IS NULL OR NOT EXISTS(SELECT 1 FROM public.email_oauth_connections c WHERE c.id=conn AND c.company_id=company AND c.user_id=actor AND coalesce(c.status,'active')='active')THEN RAISE EXCEPTION 'Casella non collegata' USING ERRCODE='42501';END IF;
  IF _id IS NULL THEN INSERT INTO public.sequenze(company_id,nome,tipo,modalita_invio,step,limite_invii_giorno,oauth_connection_id,created_by,attiva)
   VALUES(company,name,coalesce(_input->>'tipo','altro'),coalesce(_input->>'modalita_invio','conferma'),steps,coalesce((_input->>'limite_invii_giorno')::integer,50),conn,actor,false)RETURNING * INTO s;
  ELSE UPDATE public.sequenze SET nome=name,tipo=coalesce(_input->>'tipo','altro'),modalita_invio=coalesce(_input->>'modalita_invio','conferma'),step=steps,
   limite_invii_giorno=coalesce((_input->>'limite_invii_giorno')::integer,50),oauth_connection_id=conn,attiva=false,approvata_da=NULL,approvata_at=NULL WHERE id=_id RETURNING * INTO s;END IF;
  INSERT INTO private.authorization_email_sequence_origins VALUES(s.id,company,actor)ON CONFLICT(sequence_id)DO NOTHING;
  RETURN jsonb_build_object('id',s.id);
 ELSIF _kind='approve' THEN RETURN to_jsonb(private.authorization_email_sequence_approve(s.id,coalesce((_input->>'attiva')::boolean,false)));
 ELSIF _kind='enroll' THEN
  -- The sole native UI caller is manual enrollment. Linked-document enrollment
  -- keeps its native API; a new grant cannot invent a document/thread source.
  IF _input->>'thread_id' IS NOT NULL OR _input->>'entita_tipo' IS NOT NULL OR _input->>'entita_id' IS NOT NULL
   OR length(coalesce(_input->>'destinatario',''))>320 OR length(coalesce(_input->>'destinatario_nome',''))>300
   OR jsonb_typeof(coalesce(_input->'variabili','{}'))<>'object' THEN RAISE EXCEPTION 'Invalid enrollment source' USING ERRCODE='22023';END IF;
  RETURN to_jsonb(private.authorization_email_sequence_enroll(s.id,_input->>'destinatario',_input->>'destinatario_nome',NULL,NULL,NULL,coalesce(_input->'variabili','{}'),coalesce((_input->>'ancora_at')::timestamptz,now()),s.oauth_connection_id));
 ELSIF _kind='run' THEN RETURN to_jsonb(private.authorization_email_sequence_state(e.id,_input->>'stato'));
 ELSIF _kind='send' THEN
  IF _input->>'azione'='inviato' AND NOT EXISTS(SELECT 1 FROM public.email_outbox o WHERE o.id=i.outbox_id AND o.company_id=company AND o.user_id=actor AND o.oauth_connection_id=e.oauth_connection_id AND o.status='sent')THEN RAISE EXCEPTION 'Sequence delivery not completed' USING ERRCODE='42501';END IF;
  RETURN to_jsonb(private.authorization_email_sequence_confirm(i.id,_input->>'azione'));
 END IF;
 RAISE EXCEPTION 'Unknown sequence command' USING ERRCODE='22023';
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_sequence_command(text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_sequence_command(text,uuid,jsonb) TO authenticated;

CREATE FUNCTION public.authorization_email_learning(_company uuid,_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ BEGIN
 IF _company IS DISTINCT FROM public.get_effective_company_id() OR NOT private.authorization_email_rules_authority(_company,auth.uid(),false) THEN RAISE EXCEPTION 'Email learning denied' USING ERRCODE='42501';END IF;
 RETURN private.authorization_email_learning_native(least(greatest(coalesce(_days,30),1),365));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_learning(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_learning(uuid,integer) TO authenticated;

CREATE FUNCTION public.authorization_email_sequence_execution_check(_company uuid,_execution uuid,_connection uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE e public.sequenze_esecuzioni;s public.sequenze;origin private.authorization_email_sequence_origins;owner uuid;context jsonb;native boolean;
BEGIN
 SELECT * INTO e FROM public.sequenze_esecuzioni WHERE id=_execution AND company_id=_company;
 SELECT * INTO s FROM public.sequenze WHERE id=e.sequenza_id AND company_id=_company;
 IF e.id IS NULL OR s.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.email_oauth_connections WHERE id=_connection AND company_id=_company)THEN RETURN false;END IF;
 SELECT * INTO origin FROM private.authorization_email_sequence_origins WHERE sequence_id=s.id AND company_id=_company;
 IF origin.sequence_id IS NULL THEN
  SELECT coalesce(e.created_by,s.approvata_da,s.created_by,c.user_id)INTO owner FROM public.email_oauth_connections c WHERE c.id=_connection AND c.company_id=_company;
  context:=private.authorization_email_context(owner,_company);
  RETURN public.authorization_email_overlay(context,_company,'email_operativa.11')
   AND public.authorization_email_overlay(context,_company,'email_operativa.1')
   AND public.authorization_email_overlay(context,_company,'email_operativa.2');
 END IF;
 owner:=origin.actor_id;
 IF NOT s.attiva OR s.approvata_da IS NULL OR s.approvata_at IS NULL
 OR e.stato NOT IN('attiva','in_attesa_conferma') OR e.created_by IS DISTINCT FROM owner OR s.created_by IS DISTINCT FROM owner OR coalesce(e.oauth_connection_id,s.oauth_connection_id)IS DISTINCT FROM _connection
 OR NOT EXISTS(SELECT 1 FROM public.email_oauth_connections c WHERE c.id=_connection AND c.company_id=_company AND c.user_id=owner AND coalesce(c.status,'active')='active')THEN RETURN false;END IF;
 native:=private.authorization_target_is_administrator(_company,owner);
 RETURN private.authorization_email_rules_authority(_company,owner,native);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_sequence_execution_check(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_sequence_execution_check(uuid,uuid,uuid) TO service_role;
CREATE TABLE private.authorization_email_sequence_deliveries(
 outbox_id uuid PRIMARY KEY REFERENCES public.email_outbox(id) ON DELETE CASCADE,
 company_id uuid NOT NULL,sequence_id uuid NOT NULL,execution_id uuid NOT NULL,actor_id uuid NOT NULL
);
ALTER TABLE private.authorization_email_sequence_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_email_sequence_deliveries FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_email_sequence_delivery_source()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE origin private.authorization_email_sequence_origins;
BEGIN
 IF NEW.outbox_id IS NULL THEN RETURN NEW;END IF;
 SELECT * INTO origin FROM private.authorization_email_sequence_origins WHERE sequence_id=NEW.sequenza_id AND company_id=NEW.company_id;
 IF origin.sequence_id IS NULL THEN RETURN NEW;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sequenze_esecuzioni e JOIN public.email_outbox o ON o.id=NEW.outbox_id
  WHERE e.id=NEW.esecuzione_id AND e.sequenza_id=NEW.sequenza_id AND e.company_id=NEW.company_id
  AND o.company_id=e.company_id AND o.user_id=origin.actor_id AND e.created_by=origin.actor_id
  AND o.oauth_connection_id=e.oauth_connection_id)THEN RAISE EXCEPTION 'Sequence delivery source mismatch' USING ERRCODE='42501';END IF;
 INSERT INTO private.authorization_email_sequence_deliveries VALUES(NEW.outbox_id,NEW.company_id,NEW.sequenza_id,NEW.esecuzione_id,origin.actor_id)
 ON CONFLICT(outbox_id)DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM private.authorization_email_sequence_deliveries d WHERE d.outbox_id=NEW.outbox_id
  AND d.company_id=NEW.company_id AND d.sequence_id=NEW.sequenza_id AND d.execution_id=NEW.esecuzione_id AND d.actor_id=origin.actor_id)THEN RAISE EXCEPTION 'Immutable sequence delivery source' USING ERRCODE='42501';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_sequence_delivery_source() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_email_sequence_delivery_source BEFORE INSERT OR UPDATE OF outbox_id,company_id,sequenza_id,esecuzione_id ON public.sequenze_invii
 FOR EACH ROW EXECUTE FUNCTION private.authorization_email_sequence_delivery_source();
CREATE FUNCTION private.authorization_email_sequence_delivery(_company uuid,_outbox uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ DECLARE i record;connection uuid;source private.authorization_email_sequence_deliveries;BEGIN
 SELECT oauth_connection_id INTO connection FROM public.email_outbox WHERE id=_outbox AND company_id=_company;
 SELECT * INTO source FROM private.authorization_email_sequence_deliveries WHERE outbox_id=_outbox;
 IF source.outbox_id IS NOT NULL THEN
  RETURN source.company_id=_company AND EXISTS(SELECT 1 FROM private.authorization_email_sequence_origins g
   WHERE g.sequence_id=source.sequence_id AND g.company_id=_company AND g.actor_id=source.actor_id)
   AND public.authorization_email_sequence_execution_check(_company,source.execution_id,connection);
 END IF;
 FOR i IN SELECT esecuzione_id FROM public.sequenze_invii WHERE outbox_id=_outbox AND company_id=_company LOOP
  IF NOT public.authorization_email_sequence_execution_check(_company,i.esecuzione_id,connection)THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_sequence_delivery(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_email_rules_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',private.authorization_email_settings_eligible(_company,auth.uid(),_scope),'legacy_allowed',true); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_rules_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
DO $context$
DECLARE native record;body text;
BEGIN
 SELECT oid,prosrc,proacl,pg_get_functiondef(oid)definition INTO native FROM pg_proc WHERE oid='private.authorization_email_context(uuid,uuid)'::regprocedure;
 IF md5(native.prosrc)<>'04bd936dcac1617ea0b220ba81dd8230' THEN RAISE EXCEPTION 'Email rules context drift' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,'''email_operativa.10'',' ,'''email_operativa.10'',''email_operativa.11'',' );
 IF body=native.prosrc THEN RAISE EXCEPTION 'Email rules context anchor absent' USING ERRCODE='55000';END IF;
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl THEN RAISE EXCEPTION 'Email rules context ACL changed' USING ERRCODE='55000';END IF;
 SELECT oid,prosrc,proacl,pg_get_functiondef(oid)definition INTO native FROM pg_proc WHERE oid='public.authorization_email_delivery_check(uuid,uuid)'::regprocedure;
 IF md5(native.prosrc)<>'4cd2d3cbad480521fc135490cf669297' THEN RAISE EXCEPTION 'Email sequence delivery contract drift' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,'IF NOT FOUND THEN RETURN false;END IF;','IF NOT FOUND THEN RETURN false;END IF; IF NOT private.authorization_email_sequence_delivery(_company,_outbox)THEN RETURN false;END IF;');
 IF body=native.prosrc THEN RAISE EXCEPTION 'Email sequence delivery anchor absent' USING ERRCODE='55000';END IF;
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl THEN RAISE EXCEPTION 'Email sequence delivery ACL changed' USING ERRCODE='55000';END IF;
END $context$;
COMMIT;
