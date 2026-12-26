-- Positive PN grants cannot disclose or cancel the visible part of a group
-- while other source rows remain hidden. Historical native grants are intact.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE INDEX IF NOT EXISTS authorization_ledger_cancellazioni_group ON public.prima_nota_cancellazioni((snapshot->>'gruppo_id')) WHERE(snapshot->>'gruppo_id') IS NOT NULL;
CREATE INDEX IF NOT EXISTS authorization_ledger_receipts_group ON private.prima_nota_divisa_comandi((esito->>'gruppo_id')) WHERE(esito->>'gruppo_id') IS NOT NULL;
CREATE FUNCTION public.authorization_ledger_group_sources_visible(_company uuid,_group uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();receipt record;quota jsonb;source jsonb;credit uuid;
BEGIN
 IF actor IS NULL OR public.utente_bloccato() OR NOT public.user_can_access_company(_company)
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_gruppi g WHERE g.id=_group AND g.company_id=_company) THEN RETURN false;END IF;
 IF NOT(coalesce(public.has_permission_for_company(actor,'can_view_prima_nota',_company),false)
  OR coalesce(public.user_can_read_accountant_company(_company),false))
  AND NOT coalesce((public.authorization_ledger_context()->_company::text->'can_view_prima_nota.1'->>'allowed')::boolean,false) THEN RETURN false;END IF;
 -- Read every child as owner only to return a boolean. Each source decision
 -- still uses the real request actor and the same native ancestor predicate.
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries e WHERE e.gruppo_id=_group
  AND(e.company_id IS DISTINCT FROM _company OR public.commercial_ancestor_access(_company,to_jsonb(e),'view') IS NOT TRUE)) THEN RETURN false;END IF;
 -- A completed reversal must not erase the visibility conditions for history.
 IF EXISTS(SELECT 1 FROM public.prima_nota_cancellazioni e WHERE e.snapshot->>'gruppo_id'=_group::text
  AND(e.company_id IS DISTINCT FROM _company OR e.snapshot->>'company_id' IS DISTINCT FROM _company::text
   OR public.commercial_ancestor_access(_company,e.snapshot,'view') IS NOT TRUE)) THEN RETURN false;END IF;
 FOR credit IN SELECT unnest(g.note_credito) FROM public.prima_nota_gruppi g WHERE g.id=_group LOOP
  IF public.commercial_ancestor_access(_company,jsonb_build_object('company_id',_company,'fattura_ricevuta_id',credit),'view') IS NOT TRUE THEN RETURN false;END IF;
 END LOOP;
 FOR receipt IN SELECT c.company_id,c.payload FROM private.prima_nota_divisa_comandi c
  WHERE c.esito->>'gruppo_id'=_group::text LOOP
  IF receipt.company_id IS DISTINCT FROM _company THEN RETURN false;END IF;
  FOR quota IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(receipt.payload->'quote')='array' THEN receipt.payload->'quote' ELSE '[]'::jsonb END) LOOP
   source:=jsonb_build_object('company_id',_company,'order_id',quota->>'order_id');
   source:=source||CASE quota->>'tipo'
    WHEN 'invoice' THEN jsonb_build_object('invoice_id',quota->>'id')
    WHEN 'documento' THEN jsonb_build_object('documento_fiscale_id',quota->>'id')
    WHEN 'costo' THEN jsonb_build_object('cost_id',quota->>'id')
    WHEN 'fattura_ricevuta' THEN jsonb_build_object('fattura_ricevuta_id',quota->>'id')
    WHEN 'nota_credito' THEN jsonb_build_object('fattura_ricevuta_id',quota->>'id')
    WHEN 'dipendente' THEN jsonb_build_object('employee_id',quota->>'id')
    WHEN 'f24' THEN jsonb_build_object('f24_id',quota->>'id') ELSE '{}'::jsonb END;
   IF public.commercial_ancestor_access(_company,source,'view') IS NOT TRUE THEN RETURN false;END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_group_sources_visible(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_group_sources_visible(uuid,uuid) TO authenticated;

ALTER POLICY authorization_ledger_group_explicit_read ON public.prima_nota_gruppi
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.1'->>'granted')::boolean,false)
  AND public.authorization_ledger_group_sources_visible(company_id,id));
-- INSERT RETURNING checks visibility before the new header is visible to an
-- owner lookup. Only the finite split executor can read its new native header;
-- authenticated never inherits this role or its exceptional read policy.
CREATE POLICY authorization_ledger_group_split_receipt_read ON public.prima_nota_gruppi FOR SELECT TO eic_ledger_split_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.1'->>'granted')::boolean,false));

CREATE FUNCTION private.authorization_ledger_group_reversal_allowed(_snapshot jsonb,_company uuid,_group uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();source_ids uuid[];
BEGIN
 IF actor IS NULL OR (_snapshot->>'user_id')::uuid IS DISTINCT FROM actor
  OR NOT private.authorization_ledger_allowed(_snapshot,_company,'can_view_prima_nota.1')
  OR NOT private.authorization_ledger_allowed(_snapshot,_company,'can_view_prima_nota.4')
  OR NOT public.authorization_ledger_group_sources_visible(_company,_group) THEN
  RETURN '{"allowed":false}'::jsonb;END IF;
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE gruppo_id=_group AND bank_transaction_id IS NOT NULL)
  AND NOT(coalesce(public.puo_riconciliare_banca(_company),false)
   AND coalesce(public.has_permission_for_company(actor,'can_view_prima_nota',_company),false)
   AND(coalesce(public.has_permission_for_company(actor,'can_view_tesoreria',_company),false)
    OR public.user_can_read_accountant_company(_company))
   AND coalesce(public.has_permission_for_company(actor,'can_reconcile_bank_transactions',_company),false)) THEN
  RETURN '{"allowed":false,"source":"bank"}'::jsonb;END IF;
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE gruppo_id=_group AND bank_transaction_id IS NOT NULL)
  AND private.commercial_rpc_restricted(_company,ARRAY(SELECT DISTINCT e.bank_transaction_id FROM public.prima_nota_entries e
    WHERE e.gruppo_id=_group AND e.bank_transaction_id IS NOT NULL)) THEN
  RETURN '{"allowed":false,"source":"bank"}'::jsonb;END IF;
 SELECT array_agg(DISTINCT id) INTO source_ids FROM(SELECT e.documento_fiscale_id AS id FROM public.prima_nota_entries e
  WHERE e.gruppo_id=_group AND e.documento_fiscale_id IS NOT NULL AND e.movimento_id IS NOT NULL
  UNION SELECT e.movimento_id FROM public.prima_nota_entries e WHERE e.gruppo_id=_group AND e.documento_fiscale_id IS NOT NULL AND e.movimento_id IS NOT NULL) s;
 IF cardinality(source_ids)>0 AND(public.puo_incassare_fatture(_company) IS NOT TRUE
  OR private.commercial_rpc_restricted(_company,source_ids)) THEN
  RETURN '{"allowed":false,"source":"invoice"}'::jsonb;END IF;
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE gruppo_id=_group AND cost_id IS NOT NULL)
  AND(private.puo_gestire_pagamenti_costi(_company,true) IS NOT TRUE
   OR NOT(coalesce(public.puo_vedere_costi(actor,_company),false) OR public.user_can_write_accountant_company(_company))
   OR EXISTS(SELECT 1 FROM public.company_costs c JOIN public.prima_nota_entries e ON e.cost_id=c.id AND e.company_id=c.company_id
    WHERE e.gruppo_id=_group AND public.commercial_ancestor_access(_company,to_jsonb(c),'edit') IS NOT TRUE)) THEN
  RETURN '{"allowed":false,"source":"payment"}'::jsonb;END IF;
 -- Exact native hr_cedolini UPDATE authority. A staff PN grant must not
 -- delete its ledger payment while silently leaving the payslip paid.
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE gruppo_id=_group AND cedolino_id IS NOT NULL)
  AND NOT((public.has_role(actor,'company_admin'::public.app_role) OR public.has_role(actor,'super_admin'::public.app_role))
    AND EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND company_id=_company)) THEN
  RETURN '{"allowed":false,"source":"payroll"}'::jsonb;END IF;
 RETURN '{"allowed":true}'::jsonb;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_group_reversal_allowed(jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- One trusted snapshot and one bounded batch for every displayed group.
CREATE FUNCTION public.authorization_ledger_group_reversal_access(p_groups uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;g record;id uuid;result jsonb:='{}';
BEGIN
 IF cardinality(p_groups)>100 THEN RAISE EXCEPTION 'At most 100 groups' USING ERRCODE='22023';END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 FOREACH id IN ARRAY coalesce(p_groups,'{}'::uuid[]) LOOP result:=result||jsonb_build_object(id::text,'{"allowed":false}'::jsonb);END LOOP;
 FOR g IN SELECT x.id,x.company_id FROM public.prima_nota_gruppi x WHERE x.id=ANY(p_groups) LOOP
  result:=result||jsonb_build_object(g.id::text,private.authorization_ledger_group_reversal_allowed(snapshot,g.company_id,g.id));
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_group_reversal_access(uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_group_reversal_access(uuid[]) TO authenticated;

-- Only the finite reversal executor may count/lock the complete native set.
-- It cannot expose hidden rows or obtain a raw mutation capability.
CREATE FUNCTION private.authorization_ledger_group_rows(_company uuid,_group uuid,_after boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE total integer;cost record;schedule record;paid numeric;native_total numeric;remaining numeric;allocation numeric;status text;
BEGIN
 IF auth.uid() IS NULL OR public.authorization_ledger_group_sources_visible(_company,_group) IS NOT TRUE THEN
  RAISE EXCEPTION 'Ledger group source unavailable' USING ERRCODE='42501';END IF;
 IF NOT _after THEN
  PERFORM 1 FROM public.prima_nota_entries WHERE gruppo_id=_group ORDER BY id FOR UPDATE;
  -- Fresh decision after every row lock; a waiting operation cannot retain
  -- a source assignment which changed while it was waiting.
  IF public.authorization_ledger_group_sources_visible(_company,_group) IS NOT TRUE THEN
   RAISE EXCEPTION 'Ledger group source unavailable' USING ERRCODE='42501';END IF;
  IF (private.authorization_ledger_group_reversal_allowed(private.authorization_build_snapshot(auth.uid(),_company),_company,_group)->>'allowed')::boolean IS NOT TRUE THEN
   RAISE EXCEPTION 'Ledger group source authority required' USING ERRCODE='42501';END IF;
 END IF;
 SELECT count(*) INTO total FROM public.prima_nota_entries WHERE gruppo_id=_group;
 IF _after AND(total<>0 OR NOT EXISTS(SELECT 1 FROM public.prima_nota_gruppi
  WHERE id=_group AND company_id=_company AND annullato_il IS NOT NULL)) THEN
  RAISE EXCEPTION 'Ledger group reversal incomplete' USING ERRCODE='42501';END IF;
 IF _after THEN
  FOR cost IN SELECT c.id,c.company_id,c.is_paid FROM public.company_costs c WHERE c.company_id=_company
   AND EXISTS(SELECT 1 FROM public.prima_nota_cancellazioni a WHERE a.snapshot->>'cost_id'=c.id::text
    AND a.company_id=c.company_id AND a.snapshot->>'gruppo_id'=_group::text) LOOP
   native_total:=public.spesa_pagamento_totale(cost.id);
   SELECT coalesce(sum(CASE WHEN e.direction='uscita' THEN e.amount ELSE -e.amount END),0) INTO paid
    FROM public.prima_nota_entries e WHERE e.company_id=_company AND(e.cost_id=cost.id
      OR EXISTS(SELECT 1 FROM public.scadenze d WHERE d.id=e.scadenza_id AND d.cost_id=cost.id AND d.company_id=_company));
   paid:=paid+public.anticipi_compensati_costo(_company,cost.id,(now() at time zone 'Europe/Rome')::date);
   IF cost.is_paid IS DISTINCT FROM(paid>=native_total) THEN RAISE EXCEPTION 'Ledger cost callback incomplete' USING ERRCODE='42501';END IF;
   remaining:=paid;
   FOR schedule IN SELECT * FROM public.scadenze WHERE cost_id=cost.id AND company_id=_company
     AND direction='uscita' AND public.scadenze.status<>'annullata' ORDER BY due_date,id LOOP
    allocation:=least(schedule.amount,greatest(0,remaining));remaining:=remaining-allocation;
    status:=CASE WHEN allocation>=schedule.amount THEN 'pagata' WHEN allocation>0 THEN 'parziale' ELSE 'da_pagare' END;
    IF schedule.paid_amount IS DISTINCT FROM allocation OR schedule.status IS DISTINCT FROM status THEN
     RAISE EXCEPTION 'Ledger deadline callback incomplete' USING ERRCODE='42501';END IF;
   END LOOP;
   IF(SELECT count(*) FROM public.rate_fornitori WHERE company_cost_id=cost.id AND company_id=_company AND stato<>'stornata')=1
    AND EXISTS(SELECT 1 FROM public.rate_fornitori WHERE company_cost_id=cost.id AND company_id=_company
      AND stato='pagata' AND importo>paid+0.01) THEN RAISE EXCEPTION 'Ledger installment callback incomplete' USING ERRCODE='42501';END IF;
  END LOOP;
 END IF;
 RETURN total;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_group_rows(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_ledger_group_rows(uuid,uuid,boolean) TO eic_ledger_reversal_executor;

DO $guard$
DECLARE target regprocedure:='public.authorization_ledger_reverse_group(uuid,text)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=target AND prosecdef
  AND pg_get_userbyid(proowner)='eic_ledger_reversal_executor'
  AND md5(prosrc)='97f88ef5a25051666f8f7efd8e507175') THEN
  RAISE EXCEPTION 'Ledger reversal wrapper source drift' USING ERRCODE='55000';END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.authorization_ledger_reverse_group(p_gruppo uuid,p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;expected integer;reversed integer;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_gruppi WHERE id=p_gruppo;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger group unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.4');
 -- Same financial lock order as source commands: company before group/rows.
 PERFORM pg_advisory_xact_lock(hashtextextended(company::text,2810));
 PERFORM 1 FROM public.prima_nota_gruppi WHERE id=p_gruppo AND company_id=company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ledger group unavailable' USING ERRCODE='42501';END IF;
 expected:=private.authorization_ledger_group_rows(company,p_gruppo,false);
 reversed:=private.authorization_ledger_reverse_group_native(p_gruppo,p_motivo);
 IF reversed IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Ledger group reversal incomplete' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_ledger_group_rows(company,p_gruppo,true);
 RETURN reversed;
END $fn$;
-- CREATE OR REPLACE preserves the executor owner and exact public ACL.
COMMIT;
