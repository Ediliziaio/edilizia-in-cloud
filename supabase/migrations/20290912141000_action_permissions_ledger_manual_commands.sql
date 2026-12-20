-- Manual invoker commands retain their business bodies and RLS.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $patch$
DECLARE target regprocedure:='private.prima_nota_manuale_access(uuid)'::regprocedure;body text;definition text;acl aclitem[];mode boolean;
BEGIN
 SELECT prosrc,proacl,prosecdef INTO body,acl,mode FROM pg_proc WHERE oid=target;
 IF md5(body)<>'a944b8efc65f7f7d03f53904fb506a95' OR mode THEN RAISE EXCEPTION 'Ledger manual command source drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
 IF strpos(body,$old$OR NOT(coalesce(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company),false)
    OR coalesce(public.user_can_write_accountant_company(p_company),false))$old$)=0 THEN RAISE EXCEPTION 'Ledger manual authorization gate missing' USING ERRCODE='55000';END IF;
 definition:=pg_get_functiondef(target);
 EXECUTE replace(definition,$old$OR NOT(coalesce(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company),false)
    OR coalesce(public.user_can_write_accountant_company(p_company),false))$old$,$new$OR NOT public.authorization_ledger_overlay(public.authorization_ledger_context(),p_company,'can_view_prima_nota.1')
  OR NOT public.authorization_ledger_overlay(public.authorization_ledger_context(),p_company,'can_view_prima_nota.2')
  OR NOT coalesce(CASE WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p_company::text->'can_view_prima_nota.2'->>'allowed')::boolean ELSE NULL END,
   coalesce(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company),false)
    OR coalesce(public.user_can_write_accountant_company(p_company),false))$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger manual privileges changed' USING ERRCODE='55000';END IF;
END $patch$;

DO $patch$
DECLARE target regprocedure:='public.prima_nota_elimina_registrazione(uuid,timestamp with time zone)'::regprocedure;body text;definition text;acl aclitem[];mode boolean;
 -- Upgrade da main: confronto reversibile con la sola modifica pubblicata
 -- in 20291215134500. Il DDL viene sempre letto dalla funzione completa installata.
 originale text;
 ricostruita text;
 prima0 constant text := $prima$  if prima is distinct from dopo then
    if c.annullato_il is not null then$prima$;
 dopo0 constant text := $dopo$  if cardinality(ids)=1 and p.direction='uscita' and p.cost_id is not null
     and public.pagamento_costo_annullabile(p) is null and public.pagamento_saldo_rapido_aperto(p.id) is null
     and (public.has_permission_for_company(auth.uid(),'can_manage_payments',p.company_id) or public.user_can_write_accountant_company(p.company_id)) then
    esito:=private.pagamento_costo_annulla_dedicato(p.id,p_versione);
    if esito is not null then return esito; end if;
  end if;
  if prima is distinct from dopo then
    if c.annullato_il is not null then$dopo$;
BEGIN
 SELECT prosrc,proacl,prosecdef INTO body,acl,mode FROM pg_proc WHERE oid=target;
 IF body IS NULL THEN RAISE EXCEPTION 'Missing ledger source: %',target USING ERRCODE='55000'; END IF;
 originale:=body;
 IF strpos(body,dopo0)>0 THEN
  IF cardinality(string_to_array(originale,dopo0))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo0,prima0);
  ricostruita:=originale;
  IF cardinality(string_to_array(ricostruita,prima0))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima0,dopo0);
  IF ricostruita IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Unexpected ledger source: %',target USING ERRCODE='55000'; END IF;
 END IF;
 IF md5(originale)<>'d38508371a2041b1ad0d542f7764d0ff' OR mode THEN RAISE EXCEPTION 'Ledger manual command source drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
 IF strpos(body,$old$or public.utente_sola_lettura(p.company_id) or not (
       public.e_amministratore_di(p.company_id) or public.has_role(auth.uid(),'super_admin')
       or public.user_can_write_accountant_company(p.company_id))$old$)=0 THEN RAISE EXCEPTION 'Ledger manual authorization gate missing' USING ERRCODE='55000';END IF;
 definition:=pg_get_functiondef(target);
 EXECUTE replace(definition,$old$or public.utente_sola_lettura(p.company_id) or not (
       public.e_amministratore_di(p.company_id) or public.has_role(auth.uid(),'super_admin')
       or public.user_can_write_accountant_company(p.company_id))$old$,$new$or public.utente_sola_lettura(p.company_id) or not coalesce(
       CASE WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean ELSE NULL END,
       public.e_amministratore_di(p.company_id) or public.has_role(auth.uid(),'super_admin')
       or public.user_can_write_accountant_company(p.company_id))$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger manual privileges changed' USING ERRCODE='55000';END IF;
 IF ricostruita IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM pg_proc WHERE oid=target AND strpos(prosrc,dopo0)>0) THEN
   RAISE EXCEPTION 'Ledger patch not preserved: %',target USING ERRCODE='55000'; END IF;
END $patch$;

-- Only a real database owner/service writer bypasses manual action checks.
-- Client JSON, auto_source, request settings and JWT metadata cannot select it.
CREATE FUNCTION public.authorization_ledger_write_check(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND s.company_id=_company AND r.key LIKE 'can_view_prima_nota.%'
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN;END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=_company FOR SHARE;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF NOT private.authorization_ledger_allowed(snapshot,_company,_action) THEN
  RAISE EXCEPTION 'Ledger operation denied' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_write_check(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_write_check(uuid,text) TO authenticated,service_role;

CREATE FUNCTION private.authorization_ledger_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE company uuid;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  RAISE EXCEPTION 'Ledger company cannot change' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,CASE TG_OP
  WHEN 'INSERT' THEN 'can_view_prima_nota.2' WHEN 'UPDATE' THEN 'can_view_prima_nota.3' ELSE 'can_view_prima_nota.5' END);
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_row() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.authorization_ledger_row() TO authenticated,service_role;
CREATE TRIGGER authorization_ledger_row BEFORE INSERT OR UPDATE OR DELETE ON public.prima_nota_entries
 FOR EACH ROW EXECUTE FUNCTION private.authorization_ledger_row();

CREATE POLICY authorization_ledger_command_audit ON public.prima_nota_cancellazioni TO eic_ledger_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.5'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND deleted_by=(SELECT auth.uid())
  AND public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.5'));

CREATE FUNCTION public.authorization_ledger_register(p_company uuid,p_request uuid,p_dati jsonb,p_impronta text DEFAULT NULL,p_conferma boolean DEFAULT false,p_anteprima boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(p_company,'can_view_prima_nota.2');
 RETURN public.prima_nota_registra_manuale(p_company,p_request,p_dati,p_impronta,p_conferma,p_anteprima);
END $fn$;
CREATE FUNCTION public.authorization_ledger_edit(p_id uuid,p_dati jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE id=p_id;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger row unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.3');
 RETURN public.prima_nota_modifica(p_id,p_dati);
END $fn$;
CREATE FUNCTION public.authorization_ledger_remove(p_id uuid,p_versione timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE id=p_id;
 -- A deleted row is retried using only its caller-visible native tombstone.
 IF company IS NULL THEN SELECT company_id INTO company FROM public.prima_nota_cancellazioni WHERE entry_id=p_id;END IF;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger row unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.5');
 RETURN public.prima_nota_elimina_registrazione(p_id,p_versione);
END $fn$;
CREATE FUNCTION public.authorization_ledger_note(p_id uuid,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;confirmed uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE id=p_id;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger row unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.3');
 IF length(coalesce(p_notes,''))>2000 THEN RAISE EXCEPTION 'Note exceeds limit' USING ERRCODE='22023';END IF;
 UPDATE public.prima_nota_entries SET notes=p_notes WHERE id=p_id AND company_id=company RETURNING id INTO confirmed;
 IF confirmed IS NULL THEN RAISE EXCEPTION 'Ledger note denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('id',confirmed,'company_id',company,'saved',true);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_executor;
ALTER FUNCTION public.authorization_ledger_register(uuid,uuid,jsonb,text,boolean,boolean) OWNER TO eic_ledger_executor;
ALTER FUNCTION public.authorization_ledger_edit(uuid,jsonb) OWNER TO eic_ledger_executor;
ALTER FUNCTION public.authorization_ledger_remove(uuid,timestamptz) OWNER TO eic_ledger_executor;
ALTER FUNCTION public.authorization_ledger_note(uuid,text) OWNER TO eic_ledger_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_register(uuid,uuid,jsonb,text,boolean,boolean),
 public.authorization_ledger_edit(uuid,jsonb),public.authorization_ledger_remove(uuid,timestamptz),public.authorization_ledger_note(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_register(uuid,uuid,jsonb,text,boolean,boolean),
 public.authorization_ledger_edit(uuid,jsonb),public.authorization_ledger_remove(uuid,timestamptz),public.authorization_ledger_note(uuid,text) TO authenticated;
COMMIT;
