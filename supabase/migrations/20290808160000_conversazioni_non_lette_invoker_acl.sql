BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
-- Keep the same deparse context as the reviewed native view fingerprint.
SET LOCAL search_path = "$user", public, extensions;

-- The native view and OAuth reply predicate are deliberately private. Granting
-- either to authenticated would expose more than the authorized native APIs.
-- Inline their reviewed SQL only in these three INVOKER implementations:
-- every underlying table's existing grants and RLS still apply to the caller.
-- The public dispatcher, guarded legacy implementation and all ACLs stay intact.
DO $unread_invoker_acl$
DECLARE
  target record; entry record; inv record; raw record; reply record; v record;
  wrapper_body text; wrapper_acl aclitem[]; inv_acl aclitem[];
  view_sql text; reply_sql text; target_body text; definition text;
  reply_ref constant text := 'email_risponde_a_conversazioni(ei.company_id, ei.in_reply_to, ei.references_ids)';
BEGIN
 FOR target IN SELECT * FROM (VALUES
   ('public.conversazioni_non_lette(uuid)','e0bfe1440a4aff3d2319eed77d5bd9b8',false,'s','force_generic_plan','public.v_conversazioni_messaggi m','m'),
   ('public.conversazioni_lista(uuid)','e333c6206c1ca00e0f6715683d3a8982',true,'v','force_custom_plan','public.v_conversazioni_messaggi m','m'),
   ('public.conversazione_timeline(text,uuid)','afea4157056d730c8978aa3d73e6f842',true,'v',NULL,'public.v_conversazioni_messaggi','eic_native_messages')
 ) t(signature,body_md5,returns_set,volatility,cache_mode,view_ref,view_alias) LOOP
  SELECT * INTO entry FROM pg_proc WHERE oid=to_regprocedure(target.signature);
  IF entry.oid IS NULL OR entry.prosecdef OR entry.proretset<>target.returns_set
    OR position('private.commercial_rpc_restricted(' IN entry.prosrc)=0 THEN
    RAISE EXCEPTION 'EIC_UNREAD_DISPATCH_CONTRACT %',target.signature;
  END IF;
  -- The suffix is created by the native factory from this database's OID.
  SELECT * INTO inv FROM pg_proc WHERE pronamespace='private'::regnamespace
    AND proname='commercial_rls_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
  SELECT * INTO raw FROM pg_proc WHERE pronamespace='private'::regnamespace
    AND proname='commercial_raw_rpc_'||entry.oid AND proargtypes=entry.proargtypes;
  IF inv.oid IS NULL OR raw.oid IS NULL OR inv.prosecdef OR NOT raw.prosecdef
    OR inv.prorettype<>entry.prorettype OR raw.prorettype<>entry.prorettype
    OR inv.proretset<>entry.proretset OR raw.proretset<>entry.proretset
    OR pg_get_function_result(inv.oid)<>pg_get_function_result(entry.oid)
    OR pg_get_function_result(raw.oid)<>pg_get_function_result(entry.oid)
    OR entry.provolatile::text<>target.volatility OR inv.provolatile<>entry.provolatile OR raw.provolatile<>entry.provolatile
    OR inv.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
    OR md5(raw.prosrc)<>target.body_md5
    OR position('private.'||inv.proname||'(' IN entry.prosrc)=0
    OR NOT coalesce(inv.proconfig @> ARRAY['search_path=public'],false)
    OR (target.cache_mode IS NOT NULL AND NOT coalesce(inv.proconfig @> ARRAY['plan_cache_mode='||target.cache_mode],false)) THEN
    RAISE EXCEPTION 'EIC_UNREAD_IMPLEMENTATION_CONTRACT %',target.signature;
  END IF;
  SELECT * INTO v FROM pg_class WHERE oid=to_regclass('public.v_conversazioni_messaggi');
  view_sql:=pg_get_viewdef(v.oid,true);
  IF v.oid IS NULL OR v.relkind<>'v' OR NOT coalesce(v.reloptions @> ARRAY['security_invoker=true'],false)
    OR md5(view_sql)<>'1a812df95d8f7d36c2d0adc381ca8f20' THEN
    RAISE EXCEPTION 'EIC_UNREAD_VIEW_REQUIRES_REVIEW';
  END IF;
  SELECT * INTO reply FROM pg_proc
    WHERE oid=to_regprocedure('public.email_risponde_a_conversazioni(uuid,text,text[])');
  IF reply.oid IS NULL OR NOT reply.prosecdef
    OR reply.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql')
    OR md5(reply.prosrc)<>'7ad7e1f74aad914a2a809cb9b0df8f3e' THEN
    RAISE EXCEPTION 'EIC_UNREAD_REPLY_PREDICATE_REQUIRES_REVIEW';
  END IF;
  -- Include both provider and RFC Message-ID, exactly as the native predicate.
  -- Unlike its owner-context implementation, this subquery also respects the
  -- current reader's visibility of the source outbound email. A hidden outbound
  -- must never confer a shared-conversation grant on an otherwise private reply.
  reply_sql:=regexp_replace(btrim(reply.prosrc),'\mp_company\M','ei.company_id','g');
  reply_sql:=regexp_replace(reply_sql,'\mp_in_reply_to\M','ei.in_reply_to','g');
  reply_sql:=regexp_replace(reply_sql,'\mp_references\M','ei.references_ids','g');
  view_sql:=replace(view_sql,reply_ref,'('||reply_sql||')');
  IF position('email_risponde_a_conversazioni(' IN view_sql)>0 THEN
    RAISE EXCEPTION 'EIC_UNREAD_REPLY_INLINE_CONTRACT';
  END IF;
  view_sql:=regexp_replace(view_sql,';[[:space:]]*$','');
  IF cardinality(string_to_array(raw.prosrc,target.view_ref))<>2 THEN
    RAISE EXCEPTION 'EIC_UNREAD_SOURCE_INLINE_CONTRACT %',target.signature;
  END IF;
  target_body:=replace(raw.prosrc,target.view_ref,'('||view_sql||') '||target.view_alias);
  IF inv.prosrc=target_body THEN CONTINUE; END IF;
  IF md5(inv.prosrc)<>target.body_md5 THEN
    RAISE EXCEPTION 'EIC_UNREAD_UNREVIEWED_INVOKER %',target.signature;
  END IF;
  wrapper_body:=entry.prosrc; wrapper_acl:=entry.proacl; inv_acl:=inv.proacl;
  definition:=pg_get_functiondef(inv.oid);
  IF cardinality(string_to_array(definition,inv.prosrc))<>2 THEN
    RAISE EXCEPTION 'EIC_UNREAD_FUNCTION_DEFINITION_CONTRACT';
  END IF;
  EXECUTE replace(definition,inv.prosrc,target_body);
  IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=inv.oid
      AND (p.prosecdef OR p.prosrc<>target_body OR p.proacl IS DISTINCT FROM inv_acl))
    OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=entry.oid
      AND (p.prosecdef OR p.prosrc<>wrapper_body OR p.proacl IS DISTINCT FROM wrapper_acl)) THEN
    RAISE EXCEPTION 'EIC_UNREAD_POSTFLIGHT_CONTRACT';
  END IF;
 END LOOP;
END $unread_invoker_acl$;
COMMIT;
