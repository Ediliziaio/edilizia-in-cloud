-- Split registration keeps the native atomic command, receipts and source RLS.
-- Only the finite command can assume this non-login, non-bypass executor.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE ROLE eic_ledger_split_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_ledger_split_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_ledger_split_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_split_executor;

DO $patch$
DECLARE target regprocedure:='private.prima_nota_divisa_autorizza(uuid,uuid)'::regprocedure;
 body text;definition text;acl aclitem[];owner oid;
 old text:=$old$or not coalesce(public.user_can_write_accountant_company(p_company)
       or public.has_role(auth.uid(),'super_admin'::public.app_role)
       or (p_company = public.get_my_company_id() and (public.e_amministratore_di(p_company)
         or public.has_permission(auth.uid(),'can_view_prima_nota'))),false)$old$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 IF md5(body) IS DISTINCT FROM 'd2ee3fe3492afb1487ac67da4b1ce02c' OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Split authorization source drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=replace(pg_get_functiondef(target),old,$new$or not coalesce(
       CASE WHEN current_user='eic_ledger_split_executor' THEN
        (public.authorization_ledger_context()->p_company::text->'can_view_prima_nota.2'->>'allowed')::boolean END,
       public.user_can_write_accountant_company(p_company)
       or public.has_role(auth.uid(),'super_admin'::public.app_role)
       or (p_company = public.get_my_company_id() and (public.e_amministratore_di(p_company)
         or public.has_permission(auth.uid(),'can_view_prima_nota'))),false)$new$);
 -- Bank-origin operations retain their independent bank/source authority.
 -- Consultation and manual creation are checked before reading any receipt.
 definition:=replace(definition,'begin'||chr(10),$new$begin
  if p_tx is null then
    perform public.authorization_ledger_write_check(p_company,'can_view_prima_nota.1');
    perform public.authorization_ledger_write_check(p_company,'can_view_prima_nota.2');
  end if;
$new$);
 EXECUTE definition;
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Split authorization privileges changed' USING ERRCODE='55000';END IF;
END $patch$;

DO $patch$
DECLARE target regprocedure:='private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)'::regprocedure;
 body text;definition text;acl aclitem[];owner oid;
 old text:=$old$OR NOT (
       public.user_can_write_accountant_company(p_company)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (p_company = public.get_my_company_id() AND (public.e_amministratore_di(p_company)
        OR public.has_permission(auth.uid(), 'can_view_prima_nota'))))$old$;
 -- Upgrade da main: confronto reversibile con la sola modifica pubblicata
 -- in 20291214175000. Il DDL viene sempre letto dalla funzione completa installata.
 -- 20291228110000 sceglie la mensilità aperta. Si normalizza soltanto
 -- la copia di confronto, conservando il testo installato e le impronte.
 prima3 constant text := 'AND c.stato <> ''bozza'' LIMIT 1;';
 dopo3 constant text := 'AND c.stato <> ''bozza'' ORDER BY (c.stato = ''emesso'') DESC, (c.netto = v_imp) DESC NULLS LAST, (c.mensilita = ''ordinaria'') DESC LIMIT 1;';
 mensilita boolean := false;
 originale text;
 ricostruita text;
 prima0 constant text := $prima$IF v_ced IS NOT NULL THEN
        UPDATE public.hr_cedolini SET data_pagamento = v_data, stato = 'pagato', updated_at = now() WHERE id = v_ced;
      END IF;$prima$;
 dopo0 constant text := $dopo$IF v_ced IS NOT NULL THEN
        UPDATE public.scadenze s
        SET paid_amount=coalesce(s.paid_amount,0)+v_imp,
            status=CASE WHEN coalesce(s.paid_amount,0)+v_imp=s.amount THEN 'pagata' ELSE 'parziale' END,
            paid_date=CASE WHEN coalesce(s.paid_amount,0)+v_imp=s.amount THEN v_data END,
            payment_method=v_metodo, updated_at=now()
        FROM public.hr_cedolini h
        WHERE h.id=v_ced AND h.company_id=p_company AND h.stato='emesso' AND h.employee_id=v_id
          AND s.id=h.scadenza_id AND s.company_id=p_company AND s.auto_source='stipendio_cedolino'
          AND s.amount=h.netto AND s.status IN ('da_pagare','parziale')
          AND v_imp>0 AND coalesce(s.paid_amount,0)+v_imp<=s.amount;
        IF NOT FOUND THEN RAISE EXCEPTION 'Stipendio già saldato, importo eccedente o scadenza non disponibile'; END IF;
      END IF;$dopo$;
 prima1 constant text := $prima$gruppo_id, employee_id, cedolino_id)$prima$;
 dopo1 constant text := $dopo$gruppo_id, employee_id, cedolino_id, scadenza_id)$dopo$;
 prima2 constant text := $prima$v_gruppo, v_id, v_ced)$prima$;
 dopo2 constant text := $dopo$v_gruppo, v_id, v_ced, (SELECT h.scadenza_id FROM public.hr_cedolini h WHERE h.id=v_ced AND h.company_id=p_company))$dopo$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 -- Canonical history retains eight source comments omitted in the live copy.
 -- Both exact bodies execute the same SQL; unknown bodies still stop replay.
 IF body IS NULL THEN RAISE EXCEPTION 'Missing ledger source: %',target USING ERRCODE='55000'; END IF;
 originale:=body;
 IF strpos(body,dopo0)>0 THEN
  IF cardinality(string_to_array(originale,dopo0))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo0,prima0);
  IF cardinality(string_to_array(originale,dopo1))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo1,prima1);
  IF cardinality(string_to_array(originale,dopo2))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo2,prima2);
  mensilita:=strpos(body,dopo3)>0;
  IF mensilita THEN
   IF cardinality(string_to_array(originale,dopo3))<>2 OR strpos(originale,prima3)>0 THEN
    RAISE EXCEPTION 'Ambiguous ledger payroll selection' USING ERRCODE='55000'; END IF;
   originale:=replace(originale,dopo3,prima3);
  END IF;
  ricostruita:=originale;
  IF mensilita THEN ricostruita:=replace(ricostruita,prima3,dopo3); END IF;
  IF cardinality(string_to_array(ricostruita,prima0))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima0,dopo0);
  IF cardinality(string_to_array(ricostruita,prima1))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima1,dopo1);
  IF cardinality(string_to_array(ricostruita,prima2))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima2,dopo2);
  IF ricostruita IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Unexpected ledger source: %',target USING ERRCODE='55000'; END IF;
 END IF;
 IF md5(originale) NOT IN('422a82f3a6cb1ab0133aa77f891ac59b','89f34f4543219057630f50146a237f61') OR body IS NULL OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Split business source drift: %',md5(body) USING ERRCODE='55000';END IF;
 definition:=replace(pg_get_functiondef(target),old,$new$OR NOT coalesce(
       CASE WHEN current_user='eic_ledger_split_executor' THEN
        (public.authorization_ledger_context()->p_company::text->'can_view_prima_nota.2'->>'allowed')::boolean END,
       public.user_can_write_accountant_company(p_company)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (p_company = public.get_my_company_id() AND (public.e_amministratore_di(p_company)
        OR public.has_permission(auth.uid(), 'can_view_prima_nota'))),false)$new$);
 EXECUTE definition;
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Split business privileges changed' USING ERRCODE='55000';END IF;
 IF ricostruita IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM pg_proc WHERE oid=target AND strpos(prosrc,dopo0)>0 AND strpos(prosrc,dopo1)>0 AND strpos(prosrc,dopo2)>0
   AND (NOT mensilita OR strpos(prosrc,dopo3)>0)) THEN
   RAISE EXCEPTION 'Ledger patch not preserved: %',target USING ERRCODE='55000'; END IF;
END $patch$;

CREATE POLICY authorization_ledger_group_read ON public.prima_nota_gruppi AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.1'));
CREATE POLICY authorization_ledger_group_insert ON public.prima_nota_gruppi AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.2'));
CREATE POLICY authorization_ledger_group_explicit_read ON public.prima_nota_gruppi FOR SELECT TO authenticated
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.1'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_group_explicit_insert ON public.prima_nota_gruppi FOR INSERT TO eic_ledger_split_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.2'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_split_insert ON public.prima_nota_entries FOR INSERT TO eic_ledger_split_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.2'->>'granted')::boolean,false));
-- Attaching the freshly registered source payment to its group is part of
-- creation. The native source/ancestor policies still restrict that UPDATE.
CREATE POLICY authorization_ledger_split_update ON public.prima_nota_entries FOR UPDATE TO eic_ledger_split_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.2'->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.2'->>'granted')::boolean,false));
ALTER POLICY authorization_ledger_update ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE WHEN current_user='eic_ledger_split_executor' THEN 'can_view_prima_nota.2' ELSE 'can_view_prima_nota.3' END))
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE WHEN current_user='eic_ledger_split_executor' THEN 'can_view_prima_nota.2' ELSE 'can_view_prima_nota.3' END));

CREATE OR REPLACE FUNCTION private.authorization_ledger_row()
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
  WHEN 'INSERT' THEN 'can_view_prima_nota.2'
  WHEN 'UPDATE' THEN CASE WHEN current_user='eic_ledger_split_executor' THEN 'can_view_prima_nota.2' ELSE 'can_view_prima_nota.3' END
  ELSE 'can_view_prima_nota.5' END);
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;

CREATE FUNCTION public.authorization_ledger_split(p_company uuid,p_testata jsonb,p_quote jsonb,p_richiesta uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(p_company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(p_company,'can_view_prima_nota.2');
 RETURN public.prima_nota_registra_divisa(p_company,p_testata,p_quote,p_richiesta);
END $fn$;
CREATE FUNCTION public.authorization_ledger_recover_split(p_company uuid,p_richiesta uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE previous private.prima_nota_divisa_comandi%rowtype;
BEGIN
 PERFORM private.prima_nota_divisa_autorizza(p_company,NULL);
 IF p_richiesta IS NULL THEN RAISE EXCEPTION 'Richiesta mancante' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('prima-nota-divisa:'||p_company||':'||p_richiesta,0));
 PERFORM private.prima_nota_divisa_autorizza(p_company,NULL);
 SELECT * INTO previous FROM private.prima_nota_divisa_comandi WHERE company_id=p_company AND chiave=p_richiesta;
 IF FOUND THEN
  IF previous.utente<>auth.uid() OR previous.transazione IS NOT NULL THEN
   RAISE EXCEPTION 'Richiesta non disponibile' USING ERRCODE='42501';END IF;
  RETURN CASE WHEN previous.esito IS NULL THEN 'non_registrato' ELSE 'registrato' END;
 END IF;
 INSERT INTO private.prima_nota_divisa_comandi VALUES(p_company,p_richiesta,auth.uid(),NULL,NULL,NULL);
 RETURN 'non_registrato';
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_split_executor;
ALTER FUNCTION public.authorization_ledger_split(uuid,jsonb,jsonb,uuid) OWNER TO eic_ledger_split_executor;
ALTER FUNCTION public.authorization_ledger_recover_split(uuid,uuid) OWNER TO eic_ledger_split_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_split_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_split(uuid,jsonb,jsonb,uuid),public.authorization_ledger_recover_split(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_split(uuid,jsonb,jsonb,uuid),public.authorization_ledger_recover_split(uuid,uuid) TO authenticated;
COMMIT;
