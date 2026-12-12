-- Enforcement follows persisted money/evidence effects, not a client header,
-- GUC command marker or caller-supplied authorization decision.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_payments_money_row()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE before_row jsonb:=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
 after_row jsonb:=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
 row_data jsonb;company uuid;incoming boolean:=true;reversal boolean:=false;financial boolean:=true;n integer;
BEGIN
 IF auth.uid() IS NULL THEN IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;END IF;
 row_data:=CASE WHEN TG_OP='DELETE' THEN before_row ELSE after_row END;company:=(row_data->>'company_id')::uuid;
 IF NOT(public.authorization_payments_context()?company::text) THEN IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;END IF;
 IF TG_OP='UPDATE' AND before_row->'company_id' IS DISTINCT FROM after_row->'company_id' THEN RAISE EXCEPTION 'Payment tenant cannot change' USING ERRCODE='42501';END IF;
 IF TG_TABLE_NAME='bank_reconciliations' THEN
  IF TG_OP IN('INSERT','DELETE') OR before_row->'unmatched_at' IS DISTINCT FROM after_row->'unmatched_at' OR EXISTS(SELECT 1 FROM unnest(ARRAY['transaction_id','invoice_id','documento_id','movimento_id','scadenza_id','prima_nota_id','fattura_ricevuta_id'])k WHERE before_row->k IS DISTINCT FROM after_row->k) THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.5');END IF;
 ELSIF TG_TABLE_NAME='bank_transactions' THEN
  IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM unnest(ARRAY['linked_invoice_id','linked_installment_id','linked_scadenza_id','linked_cost_id'])k WHERE before_row->k IS DISTINCT FROM after_row->k) THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.5');END IF;
 ELSIF TG_TABLE_NAME IN('invoice_payments','movimenti_cassa_native','prima_nota_entries') THEN
  IF TG_TABLE_NAME='prima_nota_entries' THEN
   financial:=coalesce(row_data->>'cost_id',row_data->>'invoice_id',row_data->>'invoice_payment_id',row_data->>'documento_fiscale_id',row_data->>'movimento_id',row_data->>'scadenza_id',row_data->>'sal_sub_id',row_data->>'unita_movimento_id',row_data->>'bank_transaction_id') IS NOT NULL;
   incoming:=coalesce(row_data->>'cost_id',row_data->>'sal_sub_id') IS NULL AND row_data->>'direction'='entrata';
   reversal:=nullif(row_data->>'reversal_of','') IS NOT NULL;
   IF reversal THEN incoming:=CASE WHEN coalesce(row_data->>'cost_id',row_data->>'sal_sub_id') IS NOT NULL THEN false WHEN coalesce(row_data->>'invoice_id',row_data->>'invoice_payment_id',row_data->>'documento_fiscale_id',row_data->>'movimento_id') IS NOT NULL THEN true ELSE row_data->>'direction'<>'entrata' END;END IF;
  ELSIF TG_TABLE_NAME='movimenti_cassa_native' THEN incoming:=row_data->>'tipo'='incasso';END IF;
  IF financial THEN
   IF TG_OP='UPDATE'AND TG_TABLE_NAME='prima_nota_entries'AND EXISTS(SELECT 1 FROM unnest(ARRAY['cost_id','invoice_id','invoice_payment_id','documento_fiscale_id','scadenza_id','sal_sub_id','bank_transaction_id','order_id'])k WHERE before_row->k IS DISTINCT FROM after_row->k)THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.5');END IF;
   IF TG_OP='UPDATE'AND TG_TABLE_NAME='movimenti_cassa_native'AND before_row->'documento_id'IS DISTINCT FROM after_row->'documento_id'THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.5');END IF;
   IF TG_OP='UPDATE' AND TG_TABLE_NAME='invoice_payments' AND before_row->'invoice_id' IS DISTINCT FROM after_row->'invoice_id' THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.5');END IF;
   n:=CASE WHEN TG_OP='DELETE' OR reversal THEN CASE WHEN incoming THEN 3 ELSE 4 END ELSE CASE WHEN incoming THEN 1 ELSE 2 END END;
   IF TG_OP IN('INSERT','DELETE') THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.'||n);
   ELSIF EXISTS(SELECT 1 FROM unnest(CASE TG_TABLE_NAME WHEN 'invoice_payments' THEN ARRAY['amount','payment_date','payment_method'] WHEN 'movimenti_cassa_native' THEN ARRAY['importo','tipo','metodo','data_movimento'] ELSE ARRAY['amount','direction','entry_date','payment_method'] END)k WHERE before_row->k IS DISTINCT FROM after_row->k) THEN
    PERFORM public.authorization_payments_write_check(company,CASE WHEN incoming THEN 'can_manage_payments.1' ELSE 'can_manage_payments.2' END);
    PERFORM public.authorization_payments_write_check(company,CASE WHEN incoming THEN 'can_manage_payments.3' ELSE 'can_manage_payments.4' END);
   END IF;
  END IF;
 ELSE
  -- Derived balances changed by native accounting callbacks are consequences
  -- of the guarded money rows. Direct client balance overrides are guarded too.
  IF current_user IN('authenticated','eic_payments_executor') AND TG_OP='UPDATE' THEN
   IF TG_TABLE_NAME='documenti_fiscali' AND before_row->'importo_pagato' IS DISTINCT FROM after_row->'importo_pagato' THEN n:=CASE WHEN coalesce((after_row->>'importo_pagato')::numeric,0)>coalesce((before_row->>'importo_pagato')::numeric,0) THEN 1 ELSE 3 END;
   ELSIF TG_TABLE_NAME='invoices' AND before_row->'paid_amount' IS DISTINCT FROM after_row->'paid_amount' THEN n:=CASE WHEN coalesce((after_row->>'paid_amount')::numeric,0)>coalesce((before_row->>'paid_amount')::numeric,0) THEN 1 ELSE 3 END;
   ELSIF TG_TABLE_NAME='company_costs' AND before_row->'is_paid' IS DISTINCT FROM after_row->'is_paid' THEN n:=CASE WHEN coalesce((after_row->>'is_paid')::boolean,false) THEN 2 ELSE 4 END;
   ELSIF TG_TABLE_NAME IN('scadenze','order_installments') AND before_row->'paid_amount' IS DISTINCT FROM after_row->'paid_amount' THEN
    incoming:=TG_TABLE_NAME='order_installments' OR row_data->>'direction'='entrata';
    n:=CASE WHEN coalesce((after_row->>'paid_amount')::numeric,0)>coalesce((before_row->>'paid_amount')::numeric,0) THEN CASE WHEN incoming THEN 1 ELSE 2 END ELSE CASE WHEN incoming THEN 3 ELSE 4 END END;
   END IF;
   IF n IS NOT NULL THEN PERFORM public.authorization_payments_write_check(company,'can_manage_payments.'||n);END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_money_row() FROM PUBLIC,anon,authenticated,service_role;
DO $tables$
DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['invoice_payments','movimenti_cassa_native','prima_nota_entries','bank_reconciliations','bank_transactions','documenti_fiscali','invoices','company_costs','scadenze','order_installments'] LOOP
  EXECUTE format('CREATE TRIGGER authorization_payments_effect BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_payments_money_row()',relation);
 END LOOP;
END $tables$;
COMMIT;
