-- A committed wallet movement and its attempt receipt are one transaction.
-- Transport failures cannot turn a repeated debit/refund into a second movement.
CREATE TABLE private.commercial_email_billing_receipts(
 outbox_id uuid NOT NULL REFERENCES public.email_outbox(id) ON DELETE RESTRICT,
 attempt_id uuid NOT NULL,company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 queue_id uuid NOT NULL,amount numeric NOT NULL CHECK(amount>0),debit_result jsonb NOT NULL,
 charged_at timestamptz NOT NULL DEFAULT now(),refunded_at timestamptz,refund_result jsonb,
 PRIMARY KEY(outbox_id,attempt_id)
);
ALTER TABLE private.commercial_email_billing_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_email_billing_receipts FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.commercial_automation_email_charge(p_company_id uuid,p_queue_id uuid,p_outbox_id uuid,p_attempt_id uuid,p_cost numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.email_outbox;r private.commercial_email_billing_receipts;price_text text;price numeric;result jsonb;
BEGIN
 SELECT * INTO o FROM public.email_outbox WHERE company_id=p_company_id AND id=p_outbox_id AND commercial_source_queue_id=p_queue_id FOR UPDATE;
 IF NOT FOUND OR o.commercial_delivery_channel<>'platform' OR p_attempt_id IS NULL OR o.commercial_email_attempt_id IS DISTINCT FROM p_attempt_id THEN RAISE EXCEPTION 'Actual email billing attempt required' USING ERRCODE='42501';END IF;
 IF NOT public.commercial_automation_email_preflight(p_company_id,p_queue_id,p_outbox_id,p_attempt_id,o.commercial_render_fence) THEN RAISE EXCEPTION 'Email billing source revoked' USING ERRCODE='42501';END IF;
 IF o.commercial_platform_message->>'stream' IS DISTINCT FROM 'marketing' THEN RAISE EXCEPTION 'No marketing debit for this message' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM private.commercial_email_billing_receipts WHERE outbox_id=p_outbox_id AND attempt_id=p_attempt_id;
 IF FOUND THEN RETURN jsonb_build_object('charged',r.refunded_at IS NULL,'refunded',r.refunded_at IS NOT NULL,'amount',r.amount,'duplicate',true);END IF;
 SELECT to_jsonb(s)->>'value' INTO price_text FROM public.platform_settings s WHERE s.key='credits_email_price_per_email';
 IF price_text IS NULL OR price_text !~ '^[0-9]+([.][0-9]+)?$' THEN RAISE EXCEPTION 'Verified email price unavailable' USING ERRCODE='22023';END IF;
 price:=price_text::numeric;
 IF price<=0 OR p_cost IS NULL OR p_cost IS DISTINCT FROM price THEN RAISE EXCEPTION 'Email price does not match server configuration' USING ERRCODE='22023';END IF;
 result:=public.deduct_email_credits_with_log(p_company_id,price,'Email automazione riservata',NULL,jsonb_build_object('commercial_source_queue_id',p_queue_id,'outbox_id',p_outbox_id,'attempt_id',p_attempt_id));
 INSERT INTO private.commercial_email_billing_receipts(outbox_id,attempt_id,company_id,queue_id,amount,debit_result)VALUES(p_outbox_id,p_attempt_id,p_company_id,p_queue_id,price,coalesce(result,'{}'::jsonb));
 RETURN jsonb_build_object('charged',true,'refunded',false,'amount',price,'duplicate',false);
END $$;
CREATE FUNCTION public.commercial_automation_email_refund(p_company_id uuid,p_queue_id uuid,p_outbox_id uuid,p_attempt_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.email_outbox;r private.commercial_email_billing_receipts;result jsonb;
BEGIN
 -- This status-only callback also works after actor revocation. A real immutable
 -- charged receipt, its source queue and its attempt token are still mandatory.
 SELECT * INTO o FROM public.email_outbox WHERE company_id=p_company_id AND id=p_outbox_id AND commercial_source_queue_id=p_queue_id FOR UPDATE;
 IF NOT FOUND OR o.commercial_delivery_channel<>'platform' OR p_attempt_id IS NULL THEN RAISE EXCEPTION 'Actual email refund source required' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM private.commercial_email_billing_receipts WHERE outbox_id=p_outbox_id AND attempt_id=p_attempt_id AND company_id=p_company_id AND queue_id=p_queue_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('refunded',false,'amount',0,'duplicate',false,'charged',false);END IF;
 IF r.refunded_at IS NOT NULL THEN RETURN jsonb_build_object('refunded',true,'amount',r.amount,'duplicate',true);END IF;
 -- A provider-accepted or uncertain message is not a failed send. Do not refund
 -- it by replaying a token that was once visible to its sender.
 IF o.status<>'failed' OR o.commercial_delivery_unknown THEN RAISE EXCEPTION 'Confirmed failed email required for refund' USING ERRCODE='42501';END IF;
 result:=public.add_email_credits_with_log(p_company_id,r.amount,'refund','Rimborso email automazione riservata',jsonb_build_object('commercial_source_queue_id',p_queue_id,'outbox_id',p_outbox_id,'attempt_id',p_attempt_id));
 UPDATE private.commercial_email_billing_receipts SET refunded_at=now(),refund_result=coalesce(result,'{}'::jsonb) WHERE outbox_id=p_outbox_id AND attempt_id=p_attempt_id;
 RETURN jsonb_build_object('refunded',true,'amount',r.amount,'duplicate',false);
END $$;
-- Keep the authoritative existing completion path; attach compensation to the
-- same transaction so a lost debit response does not depend on a JS local var.
ALTER FUNCTION public.commercial_automation_email_finish(uuid,uuid,uuid,text,text,text,uuid) RENAME TO commercial_automation_email_finish_without_billing;
REVOKE ALL ON FUNCTION public.commercial_automation_email_finish_without_billing(uuid,uuid,uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.commercial_automation_email_finish(p_company_id uuid,p_queue_id uuid,p_outbox_id uuid,p_outcome text,p_provider_id text,p_error text,p_attempt_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 result:=public.commercial_automation_email_finish_without_billing(p_company_id,p_queue_id,p_outbox_id,p_outcome,p_provider_id,p_error,p_attempt_id);
 IF p_outcome='failed' AND result->>'status'='failed' THEN PERFORM public.commercial_automation_email_refund(p_company_id,p_queue_id,p_outbox_id,p_attempt_id);END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_email_charge(uuid,uuid,uuid,uuid,numeric),public.commercial_automation_email_refund(uuid,uuid,uuid,uuid),public.commercial_automation_email_finish(uuid,uuid,uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_email_charge(uuid,uuid,uuid,uuid,numeric),public.commercial_automation_email_refund(uuid,uuid,uuid,uuid),public.commercial_automation_email_finish(uuid,uuid,uuid,text,text,text,uuid) TO service_role;
-- A human confirmation that an uncertain attempt was not sent is also a
-- confirmed failure. Compensation belongs in that same audited transaction.
ALTER FUNCTION public.commercial_reconcile_email(uuid,uuid,text,text) RENAME TO commercial_reconcile_email_without_billing;
REVOKE ALL ON FUNCTION public.commercial_reconcile_email_without_billing(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.commercial_reconcile_email(p_company_id uuid,p_outbox_id uuid,p_outcome text,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;o public.email_outbox;
BEGIN
 result:=public.commercial_reconcile_email_without_billing(p_company_id,p_outbox_id,p_outcome,p_note);
 IF p_outcome='not_sent' THEN
  SELECT * INTO o FROM public.email_outbox WHERE company_id=p_company_id AND id=p_outbox_id;
  IF o.commercial_delivery_channel='platform' AND o.commercial_email_attempt_id IS NOT NULL THEN PERFORM public.commercial_automation_email_refund(p_company_id,o.commercial_source_queue_id,o.id,o.commercial_email_attempt_id);END IF;
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_reconcile_email(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_reconcile_email(uuid,uuid,text,text) TO authenticated;
