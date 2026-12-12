BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_crm_delete_intents(actor uuid NOT NULL,company uuid NOT NULL,contact uuid NOT NULL,transaction_id bigint NOT NULL,PRIMARY KEY(actor,company,contact,transaction_id));
REVOKE ALL ON private.authorization_crm_delete_intents FROM PUBLIC,anon,authenticated,service_role;
-- The first/last stage are finite authenticated operations. The middle stage is
-- SECURITY INVOKER, so every existing child RLS/trigger still authorizes the
-- detach/delete. No leaf grant becomes authority over an opportunity/document.
CREATE FUNCTION public.authorization_crm_delete_stage(_company uuid,_ids uuid[],_stage text)RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
DECLARE v_contact uuid;doc jsonb;decision jsonb;positive boolean:=false;graph jsonb[];
BEGIN
 IF _stage NOT IN('prepare','finish')OR _stage IS NULL OR cardinality(_ids)NOT BETWEEN 1 AND 25000 OR array_position(_ids,NULL)IS NOT NULL OR cardinality(_ids)<>(SELECT count(DISTINCT x)FROM unnest(_ids)x)THEN RAISE EXCEPTION'CRM delete request unavailable'USING ERRCODE='22023';END IF;
 PERFORM private.authorization_crm_lock(_company);
 FOR v_contact IN SELECT x FROM unnest(_ids)x ORDER BY x LOOP
  SELECT to_jsonb(c)INTO doc FROM public.marketing_contacts c WHERE c.id=v_contact AND c.company_id=_company FOR UPDATE;
  decision:=private.authorization_crm_context(_company,'contacts',7,doc,false);
  IF decision IS NULL THEN
   IF _stage='finish'THEN RAISE EXCEPTION'CRM delete authority changed'USING ERRCODE='42501';END IF;
   CONTINUE;
  END IF;
  positive:=true;
  IF doc IS NULL OR decision->>'allowed'IS DISTINCT FROM'true'OR NOT private.authorization_crm_source(_company,'contacts',v_contact,'edit')THEN RAISE EXCEPTION'CRM delete denied'USING ERRCODE='42501';END IF;
  IF _stage='prepare'THEN
   graph:=private.commercial_contact_delete_graph(_company,v_contact);
   IF NOT private.commercial_contact_delete_actor_allowed(auth.uid(),_company,graph)THEN RAISE EXCEPTION'CRM descendants prohibit deletion'USING ERRCODE='42501';END IF;
   INSERT INTO private.authorization_crm_delete_intents VALUES(auth.uid(),_company,v_contact,txid_current())ON CONFLICT DO NOTHING;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM private.authorization_crm_delete_intents i WHERE i.actor=auth.uid()AND i.company=_company AND i.contact=v_contact AND i.transaction_id=txid_current())THEN RAISE EXCEPTION'CRM delete not prepared'USING ERRCODE='42501';END IF;
   IF EXISTS(SELECT 1 FROM public.appointments a WHERE a.company_id=_company AND a.contact_id=v_contact)OR EXISTS(SELECT 1 FROM public.quotes a WHERE a.company_id=_company AND a.contact_id=v_contact)OR EXISTS(SELECT 1 FROM public.tasks a WHERE a.company_id=_company AND a.contact_id=v_contact)OR EXISTS(SELECT 1 FROM public.marketing_opportunities a WHERE a.company_id=_company AND a.contact_id=v_contact)THEN RAISE EXCEPTION'CRM linked native operation denied'USING ERRCODE='42501';END IF;
   DELETE FROM public.marketing_contacts c WHERE c.id=v_contact AND c.company_id=_company;
   DELETE FROM private.authorization_crm_delete_intents i WHERE i.actor=auth.uid()AND i.company=_company AND i.contact=v_contact AND i.transaction_id=txid_current();
  END IF;
 END LOOP;
 RETURN positive;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_delete_stage(uuid,uuid[],text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_delete_stage(uuid,uuid[],text)TO authenticated;
CREATE FUNCTION public.authorization_crm_contacts_delete(_company uuid,_ids uuid[])RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=''AS $fn$
DECLARE positive boolean;n integer;
BEGIN
 positive:=public.authorization_crm_delete_stage(_company,_ids,'prepare');
 -- These are the exact four existing list deletion operations, now in one
 -- transaction. A native/RLS denial or a missing contact rolls ALL of them back.
 UPDATE public.appointments SET contact_id=NULL WHERE company_id=_company AND contact_id=ANY(_ids);
 UPDATE public.quotes SET contact_id=NULL WHERE company_id=_company AND contact_id=ANY(_ids);
 UPDATE public.tasks SET contact_id=NULL WHERE company_id=_company AND contact_id=ANY(_ids);
 DELETE FROM public.marketing_opportunities WHERE company_id=_company AND contact_id=ANY(_ids);
 IF positive THEN PERFORM public.authorization_crm_delete_stage(_company,_ids,'finish');RETURN cardinality(_ids);END IF;
 DELETE FROM public.marketing_contacts WHERE company_id=_company AND id=ANY(_ids);GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>cardinality(_ids)THEN RAISE EXCEPTION'CRM delete incomplete'USING ERRCODE='42501';END IF;
 RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_contacts_delete(uuid,uuid[])FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contacts_delete(uuid,uuid[])TO authenticated;
COMMIT;
