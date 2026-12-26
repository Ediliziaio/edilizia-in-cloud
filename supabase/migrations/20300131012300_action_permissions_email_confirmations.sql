-- Bounded confirmation commands preserve native business predicates. A grant
-- never changes the global internal-staff whitelist or another person's mail.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_email_confirmation_visible(_company uuid,_message uuid,_kind text,_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE context jsonb:=public.authorization_email_read_context();positive boolean;native boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR NOT public.authorization_email_overlay(context,_company,'email_operativa.1')
 OR NOT public.authorization_email_overlay(context,_company,'email_operativa.2')
 OR NOT public.authorization_email_overlay(context,_company,'email_operativa.10') THEN RETURN false;END IF;
 positive:=coalesce((context->_company::text->'email_operativa.10'->>'granted')::boolean,false)
 AND public.authorization_email_confirmation_granted(context,_company);
 -- Native child access remains authoritative for standalone/WhatsApp drafts.
 IF _kind='document' THEN SELECT EXISTS(SELECT 1 FROM public.email_documento_estratto WHERE id=_id AND company_id=_company) INTO native;
 ELSIF _kind='load' THEN SELECT EXISTS(SELECT 1 FROM public.email_ddt_carico WHERE id=_id AND company_id=_company) INTO native;
 ELSIF _kind='deadline' THEN SELECT EXISTS(SELECT 1 FROM public.email_scadenza_bozza WHERE id=_id AND company_id=_company) INTO native;
 ELSIF _kind='opportunity' THEN SELECT EXISTS(SELECT 1 FROM public.email_opportunita_bozza WHERE id=_id AND company_id=_company) INTO native;
 ELSIF _kind='event' THEN SELECT EXISTS(SELECT 1 FROM public.email_evento_bozza WHERE id=_id AND company_id=_company) INTO native;
 ELSE RETURN false;END IF;
 IF NOT(native OR positive) THEN RETURN false;END IF;
 IF _message IS NULL THEN RETURN native;END IF;
 RETURN EXISTS(SELECT 1 FROM public.email_inbox WHERE id=_message AND company_id=_company);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_visible(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_visible(uuid,uuid,text,uuid) TO authenticated;

CREATE FUNCTION public.authorization_email_confirmation_granted(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT auth.uid() IS NOT NULL AND coalesce((_context->_company::text->'email_operativa.10'->>'granted')::boolean,false)
 AND private.authorization_email_settings_eligible(_company,auth.uid(),'company'); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_granted(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_granted(jsonb,uuid) TO authenticated;

-- Finite column lists remain finite if the source tables gain new columns.
CREATE FUNCTION private.authorization_email_confirmation_payload(_row jsonb,_keys text[])
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(_row) WHERE key=ANY(_keys); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_confirmation_payload(jsonb,text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_email_confirmation_payload(jsonb,text[]) TO authenticated;

CREATE VIEW private.authorization_email_confirmations WITH(security_barrier=true) AS
 SELECT 'document'::text AS kind,d.id,d.company_id,d.email_id,NULL::uuid AS document_id,d.stato,
 private.authorization_email_confirmation_payload(to_jsonb(d),ARRAY['id','company_id','email_id','attachment_id','tipo','confidenza_tipo','campi','dati_incerti','note','stato','fornitore_match_id','fornitore_match_tipo','dedup_fattura_id','iban_estratto','iban_alert','pdf_storage_bucket','pdf_storage_path','created_at']) AS payload
 FROM public.email_documento_estratto d WHERE public.authorization_email_confirmation_visible(d.company_id,d.email_id,'document',d.id)
 UNION ALL SELECT 'load',d.id,d.company_id,d.email_id,(to_jsonb(d)->>'documento_estratto_id')::uuid,d.stato,
 private.authorization_email_confirmation_payload(to_jsonb(d),ARRAY['id','company_id','email_id','documento_estratto_id','ddt_numero','ddt_data','purchase_order_numero','senza_ordine','avviso_ordine','righe','scostamenti_totali','stato','created_at'])
 FROM public.email_ddt_carico d WHERE public.authorization_email_confirmation_visible(d.company_id,d.email_id,'load',d.id)
 UNION ALL SELECT 'deadline',d.id,d.company_id,d.email_id,(to_jsonb(d)->>'documento_estratto_id')::uuid,d.stato,
 private.authorization_email_confirmation_payload(to_jsonb(d),ARRAY['id','company_id','email_id','documento_estratto_id','direzione','amount','due_date','descrizione','dedup_scadenza_id','scadenza_creata_id','stato','created_at'])
 FROM public.email_scadenza_bozza d WHERE public.authorization_email_confirmation_visible(d.company_id,d.email_id,'deadline',d.id)
 UNION ALL SELECT 'opportunity',d.id,d.company_id,d.email_id,NULL::uuid,d.stato,
 private.authorization_email_confirmation_payload(to_jsonb(d),ARRAY['id','company_id','email_id','cliente_match_id','cliente_nuovo','tipo_lavoro','indirizzo','tempistiche','vincoli','richiesta_sintesi','stato','created_at'])
 FROM public.email_opportunita_bozza d WHERE public.authorization_email_confirmation_visible(d.company_id,d.email_id,'opportunity',d.id)
 UNION ALL SELECT 'event',d.id,d.company_id,d.email_id,NULL::uuid,d.stato,
 private.authorization_email_confirmation_payload(to_jsonb(d),ARRAY['id','company_id','email_id','titolo','inizio','fine','tutto_il_giorno','luogo','partecipanti','promemoria_minuti','cantiere_id','ambiguo','nota','stato','created_at'])
 FROM public.email_evento_bozza d WHERE public.authorization_email_confirmation_visible(d.company_id,d.email_id,'event',d.id);
REVOKE ALL ON private.authorization_email_confirmations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_email_confirmations TO authenticated;

CREATE FUNCTION public.authorization_email_confirmation_list(_company uuid,_kind text,_email uuid DEFAULT NULL,_document uuid DEFAULT NULL,_state text DEFAULT NULL,_limit integer DEFAULT 200)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT c.payload||jsonb_build_object('email',(SELECT jsonb_build_object('thread_id',i.thread_id,'subject',i.subject,'from_name',i.from_name,'from_email',i.from_email,'received_at',i.received_at)
  FROM public.email_inbox i WHERE i.id=c.email_id AND i.company_id=c.company_id))
 FROM private.authorization_email_confirmations c WHERE c.company_id=_company AND c.kind=_kind
 AND(_email IS NULL OR c.email_id=_email) AND(_document IS NULL OR c.document_id=_document)
 AND(_state IS NULL OR c.stato=_state) ORDER BY c.payload->>'created_at' DESC,c.id LIMIT least(greatest(coalesce(_limit,200),0),2000);
$fn$;
CREATE FUNCTION public.authorization_email_confirmation_item(_kind text,_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT payload FROM private.authorization_email_confirmations WHERE kind=_kind AND id=_id; $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_list(uuid,text,uuid,uuid,text,integer),public.authorization_email_confirmation_item(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_list(uuid,text,uuid,uuid,text,integer),public.authorization_email_confirmation_item(text,uuid) TO authenticated;
CREATE FUNCTION public.authorization_email_confirmation_count(_company uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT count(*) FROM private.authorization_email_confirmations WHERE company_id=_company AND kind='document' AND stato='da_confermare' AND payload->>'tipo'<>'altro'; $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_count(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_count(uuid) TO authenticated;

CREATE FUNCTION private.authorization_email_confirmation_guard(_kind text,_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE tbl text;row jsonb;company uuid;message uuid;actor uuid:=auth.uid();context jsonb;native boolean;positive boolean;
BEGIN
 tbl:=CASE _kind WHEN 'document' THEN 'email_documento_estratto' WHEN 'load' THEN 'email_ddt_carico' WHEN 'deadline' THEN 'email_scadenza_bozza' WHEN 'opportunity' THEN 'email_opportunita_bozza' WHEN 'event' THEN 'email_evento_bozza' END;
 IF actor IS NULL OR tbl IS NULL THEN RAISE EXCEPTION 'Email confirmation denied' USING ERRCODE='42501';END IF;
 EXECUTE format('SELECT to_jsonb(d) FROM public.%I d WHERE id=$1 FOR UPDATE',tbl) INTO row USING _id;
 company:=(row->>'company_id')::uuid;message:=(row->>'email_id')::uuid;
 IF company IS NULL THEN RAISE EXCEPTION 'Email confirmation denied' USING ERRCODE='42501';END IF;
 context:=private.authorization_email_write_context(company);
 native:=public.is_super_admin(actor) OR(public.is_email_staff_interno() AND company=public.get_effective_company_id());
 positive:=coalesce((context->company::text->'email_operativa.10'->>'granted')::boolean,false)
  AND private.authorization_email_settings_eligible(company,actor,'company');
 IF public.utente_bloccato() OR public.utente_sola_lettura(company)
 OR NOT(native OR positive)
 OR NOT public.authorization_email_overlay(context,company,'email_operativa.1')
 OR NOT public.authorization_email_overlay(context,company,'email_operativa.2')
 OR NOT public.authorization_email_overlay(context,company,'email_operativa.10')
 OR NOT public.commercial_row_access(company,row)
 OR(message IS NOT NULL AND NOT private.authorization_email_message_visible(company,message,actor))
 OR(message IS NULL AND NOT native)
 OR(coalesce((context->company::text->'email_operativa.10'->>'granted')::boolean,false)
  AND NOT private.authorization_email_settings_eligible(company,actor,'company')) THEN
  RAISE EXCEPTION 'Email confirmation denied' USING ERRCODE='42501';END IF;
 RETURN row;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_confirmation_guard(text,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_email_confirmation_status(_kind text,_id uuid,_state text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE row jsonb;tbl text;pending text;confirmed boolean;
BEGIN
 row:=private.authorization_email_confirmation_guard(_kind,_id);
 pending:=CASE WHEN _kind='document' THEN 'da_confermare' ELSE 'bozza' END;
 IF row->>'stato'=_state THEN RETURN;END IF;
 IF row->>'stato'<>pending OR NOT(
  _kind='document' AND _state IN('confermato','scartato') OR
  _kind='load' AND _state='scartato' OR _kind='deadline' AND _state='scartata' OR
  _kind='opportunity' AND _state IN('aperta','scartata') OR _kind='event' AND _state IN('aggiunto','scartato')) THEN
  RAISE EXCEPTION 'Invalid email confirmation state' USING ERRCODE='22023';END IF;
 IF _kind='event' AND _state='aggiunto' AND(coalesce((row->>'ambiguo')::boolean,false) OR row->>'inizio' IS NULL) THEN
  RAISE EXCEPTION 'Event date requires confirmation' USING ERRCODE='22023';END IF;
 tbl:=CASE _kind WHEN 'document' THEN 'email_documento_estratto' WHEN 'load' THEN 'email_ddt_carico' WHEN 'deadline' THEN 'email_scadenza_bozza' WHEN 'opportunity' THEN 'email_opportunita_bozza' WHEN 'event' THEN 'email_evento_bozza' END;
 confirmed:=_state IN('confermato','aperta','aggiunto');
 EXECUTE format('UPDATE public.%I SET stato=$1,confirmed_by=CASE WHEN $2 THEN auth.uid() ELSE confirmed_by END,confirmed_at=CASE WHEN $2 THEN now() ELSE confirmed_at END WHERE id=$3',tbl) USING _state,confirmed,_id;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_status(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_status(text,uuid,text) TO authenticated;
CREATE FUNCTION public.authorization_email_confirmation_discard(_ids uuid[])
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$ DECLARE id uuid;BEGIN
 IF cardinality(_ids)>2000 THEN RAISE EXCEPTION 'Confirmation batch too large' USING ERRCODE='22023';END IF;
 FOR id IN SELECT DISTINCT unnest(_ids) LOOP PERFORM public.authorization_email_confirmation_status('document',id,'scartato');END LOOP;
 RETURN(SELECT count(DISTINCT value)::integer FROM unnest(_ids)value);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_discard(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_discard(uuid[]) TO authenticated;

CREATE FUNCTION private.authorization_email_confirmation_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT jsonb_build_object('domain_allowed',private.authorization_email_settings_eligible(_company,auth.uid(),_scope),'legacy_allowed',true); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_confirmation_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Clone only the exact, already-fenced native implementations. The deadline
-- clone substitutes its staff-whitelist gate after our persisted-source guard;
-- its native scadenzario permission and entire accounting operation stay intact.
DO $native$
DECLARE target record;entry oid;native record;body text;found integer;
BEGIN
 FOR target IN SELECT * FROM(VALUES
  ('email_scadenza_conferma',1,'591b4a7580432972f659aeed14462f21,bc7ac435de88375639e8227d034e473c','authorization_email_confirm_deadline'),
  ('conferma_carico_ddt',2,'82e9fc60af50e87a84e3c0d4f3875c12','authorization_email_confirm_load')
 )t(name,argc,hash,clone) LOOP
  SELECT min(p.oid::bigint)::oid,count(*) INTO entry,found FROM pg_proc p
   WHERE p.pronamespace='public'::regnamespace AND p.proname=target.name AND p.pronargs=target.argc;
  IF found<>1 THEN RAISE EXCEPTION 'Native confirmation signature drift: %',target.name USING ERRCODE='55000';END IF;
  SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) AS definition INTO native FROM pg_proc p
   WHERE p.prosecdef AND(p.oid=entry OR p.pronamespace='private'::regnamespace AND p.proname='commercial_raw_rpc_'||entry::text)
   AND md5(p.prosrc)=ANY(string_to_array(target.hash,',')) ORDER BY(p.oid=entry) DESC LIMIT 1;
  IF native.oid IS NULL THEN RAISE EXCEPTION 'Native confirmation source drift: %',target.name USING ERRCODE='55000';END IF;
  body:=native.prosrc;
  IF target.name='email_scadenza_conferma' THEN
   body:=replace(body,'IF NOT public.is_email_staff_interno() THEN RAISE EXCEPTION ''forbidden''; END IF;','-- Persisted source and action checked by the finite confirmation command.');
   IF body=native.prosrc THEN RAISE EXCEPTION 'Native deadline whitelist drift' USING ERRCODE='55000';END IF;
  END IF;
  EXECUTE regexp_replace(replace(native.definition,native.prosrc,body),'CREATE OR REPLACE FUNCTION [^(]+\(','CREATE OR REPLACE FUNCTION private.'||target.clone||'(');
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',target.clone,pg_get_function_identity_arguments(native.oid));
 END LOOP;
END $native$;
CREATE FUNCTION public.authorization_email_confirmation_commit(_kind text,_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE row jsonb;
BEGIN
 row:=private.authorization_email_confirmation_guard(_kind,_id);
 IF _kind='deadline' THEN
  IF row->>'stato'<>'bozza' AND row->>'scadenza_creata_id' IS NULL THEN RAISE EXCEPTION 'Invalid deadline state' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('scadenza_id',private.authorization_email_confirm_deadline(_id));
 ELSIF _kind='load' THEN RETURN private.authorization_email_confirm_load(_id,NULL);
 ELSE RAISE EXCEPTION 'Invalid confirmation operation' USING ERRCODE='22023';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_confirmation_commit(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_confirmation_commit(text,uuid) TO authenticated;
DO $context$
DECLARE native record;body text;
BEGIN
 SELECT oid,prosrc,proacl,pg_get_functiondef(oid)definition INTO native FROM pg_proc WHERE oid='private.authorization_email_context(uuid,uuid)'::regprocedure;
 IF md5(native.prosrc)<>'027a57a1e0c6d968e314f12ab35fa013' THEN RAISE EXCEPTION 'Email confirmation context drift' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,'''email_operativa.9'',' ,'''email_operativa.9'',''email_operativa.10'',' );
 IF body=native.prosrc THEN RAISE EXCEPTION 'Email confirmation context anchor absent' USING ERRCODE='55000';END IF;
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl THEN RAISE EXCEPTION 'Email confirmation context ACL changed' USING ERRCODE='55000';END IF;
END $context$;
COMMIT;
