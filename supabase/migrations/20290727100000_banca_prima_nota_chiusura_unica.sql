-- Fix duplicate Prima nota in automatic bank closure. No historical data repair.
-- Preserves the canonical bridge, permissions and per-company configuration.
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE f regprocedure; h text; owner_before oid; acl_before aclitem[];
BEGIN
 f:=to_regprocedure('private.tes_chiudi_senza_fattura(uuid,integer)');
 IF f IS NULL THEN RAISE EXCEPTION 'Manca chiusura bancaria verificata' USING ERRCODE='55000';END IF;
 h:=md5(pg_get_functiondef(f));
 IF h NOT IN('9c34e02f66c8ed4c1524d77eb66cac6b','00e5ea1a885364bef9013ede253b617e') THEN RAISE EXCEPTION 'Chiusura bancaria diversa dal checkpoint: riesaminare' USING ERRCODE='55000';END IF;
 SELECT proowner,proacl INTO owner_before,acl_before FROM pg_proc WHERE oid=f;
 EXECUTE $definition$CREATE OR REPLACE FUNCTION private.tes_chiudi_senza_fattura(p_company uuid, p_limite integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 r record; v_ponte public.prima_nota_entries; v_pn_count integer; cap numeric; intr numeric; spese numeric; cst uuid; cat text; rev int;
 vcap uuid; vint uuid; vsp uuid; n_costi int:=0; n_chiusi int:=0; n_rate int:=0; n_saltati int:=0; errori jsonb:='[]';
 costi_banca constant text[]:=ARRAY['13.03','13.06','13.07','13.08','13.09','13.10','12.09','31.01','31.02'];
BEGIN
 IF NOT coalesce((SELECT g.chiusura_senza_fattura_automatica FROM public.company_governance_settings g WHERE g.company_id=p_company),false) THEN
  RETURN jsonb_build_object('attiva',false);
 END IF;
 FOR r IN
  SELECT t.id, t.amount, t.booking_date, t.description, t.operativita_revision rev, v.codice, v.nome
    FROM public.bank_transactions t JOIN public.cassa_voci v ON v.id=t.cassa_voce_id AND v.company_id=t.company_id
   WHERE t.company_id=p_company AND coalesce(t.status,'booked')='booked' AND coalesce(t.currency,'EUR')='EUR'
     AND coalesce(t.reconciliation_status,'pending') NOT IN('reconciled','ignored','parziale') AND t.chiuso_senza_documento IS NULL
     AND t.cassa_ripartizione IS NULL
     AND t.linked_invoice_id IS NULL AND t.linked_cost_id IS NULL AND t.linked_scadenza_id IS NULL AND t.linked_installment_id IS NULL
     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations x WHERE x.transaction_id=t.id AND x.unmatched_at IS NULL)
     AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries p WHERE p.bank_transaction_id=t.id)
     AND (v.codice=ANY(costi_banca) OR v.codice IN('17.01','17.02','17.04','16.04','06.01') OR v.codice LIKE '12.%')
     -- Importo e data non identificano una spesa. Un'uscita esplicitamente in
     -- contanti è distinta. Le corrispondenze dubbie restano aperte e non
     -- occupano uno dei posti del lotto automatico.
     AND NOT (v.codice=ANY(costi_banca) AND t.amount<0 AND EXISTS (
       SELECT 1 FROM public.prima_nota_entries p
        WHERE p.company_id=t.company_id AND p.bank_transaction_id IS NULL
          AND p.direction='uscita' AND abs(p.amount-abs(t.amount))<0.005
          AND abs(p.entry_date-t.booking_date)<=3
          AND coalesce(lower(btrim(p.payment_method)), '') NOT IN ('contanti','contante','cash')
     ))
   ORDER BY t.booking_date, t.id
   LIMIT greatest(coalesce(p_limite,200),1)
 LOOP
  BEGIN
   IF r.codice=ANY(costi_banca) AND r.amount<0 THEN
    cat:=CASE WHEN r.codice IN('13.03','13.05') THEN 'interessi' WHEN r.codice='12.09' THEN 'tasse' ELSE 'spese bancarie' END;
    PERFORM public.chiudi_movimento_senza_fattura(r.id,'spesa',r.nome,
      left(regexp_replace(r.description,'\s+',' ','g'),185)||' · '||left(r.id::text,8),cat);
    n_costi:=n_costi+1;
   ELSIF r.codice IN('17.01','17.02') AND r.amount<0 THEN
    IF r.codice='17.01' THEN
     cap:=replace(replace(substring(r.description FROM 'Cap\.: *([0-9.]+,[0-9]{2})'),'.',''),',','.')::numeric;
     intr:=replace(replace(substring(r.description FROM 'Int\.: *([0-9.]+,[0-9]{2})'),'.',''),',','.')::numeric;
    ELSE
     cap:=replace(replace(substring(r.description FROM 'Quota capitale *([0-9.]+,[0-9]{2})'),'.',''),',','.')::numeric;
     intr:=replace(replace(substring(r.description FROM 'Interessi *([0-9.]+,[0-9]{2})'),'.',''),',','.')::numeric;
    END IF;
    spese:=round(abs(r.amount)-coalesce(cap,0)-coalesce(intr,0),2);
    IF cap IS NULL OR intr IS NULL OR spese<0 OR spese>50 THEN n_saltati:=n_saltati+1; CONTINUE; END IF;
    SELECT id INTO vcap FROM public.cassa_voci WHERE company_id=p_company AND codice=r.codice;
    SELECT id INTO vint FROM public.cassa_voci WHERE company_id=p_company AND codice=CASE r.codice WHEN '17.01' THEN '13.01' ELSE '13.02' END;
    SELECT id INTO vsp FROM public.cassa_voci WHERE company_id=p_company AND codice='13.09';
    rev:=public.bank_movimento_ripartizione(p_company,r.id,
      jsonb_build_array(jsonb_build_object('voce',vcap,'cents',round(cap*100)::bigint),jsonb_build_object('voce',vint,'cents',round(intr*100)::bigint))
      ||CASE WHEN spese>0.004 THEN jsonb_build_array(jsonb_build_object('voce',vsp,'cents',round(spese*100)::bigint)) ELSE '[]'::jsonb END,
      r.rev,'Rata di finanziamento: capitale e interessi dalla causale');
    PERFORM public.chiudi_movimento_senza_fattura(r.id,'nessun_costo',CASE r.codice WHEN '17.01' THEN 'Rata mutuo' ELSE 'Rata prestito' END,
      format('Capitale %s €, interessi %s €, spese %s €',cap,intr,spese));
    -- Reuse only the fresh canonical bridge row. Any unexpected representation rolls back this item.
    SELECT count(*) INTO v_pn_count FROM public.prima_nota_entries WHERE company_id=p_company AND bank_transaction_id=r.id;
    SELECT * INTO v_ponte FROM public.prima_nota_entries WHERE company_id=p_company AND bank_transaction_id=r.id FOR UPDATE;
    IF v_pn_count<>1 OR v_ponte.id IS NULL OR v_ponte.auto_source IS DISTINCT FROM 'bank_alignment' OR v_ponte.is_auto IS DISTINCT FROM true
       OR v_ponte.direction IS DISTINCT FROM (CASE WHEN r.amount<0 THEN 'uscita' ELSE 'entrata' END)
       OR abs(v_ponte.amount-abs(r.amount))>=0.005 OR v_ponte.entry_date IS DISTINCT FROM r.booking_date
       OR v_ponte.invoice_id IS NOT NULL OR v_ponte.documento_fiscale_id IS NOT NULL OR v_ponte.cost_id IS NOT NULL
       OR v_ponte.scadenza_id IS NOT NULL OR v_ponte.movimento_id IS NOT NULL OR v_ponte.reversal_of IS NOT NULL
       OR nullif(to_jsonb(v_ponte)->>'invoice_payment_id','') IS NOT NULL OR nullif(to_jsonb(v_ponte)->>'gruppo_id','') IS NOT NULL
       OR v_ponte.payment_payload->>'origine' IS DISTINCT FROM 'bank_transactions'
       OR v_ponte.payment_payload->>'transaction_id' IS DISTINCT FROM r.id::text
       OR coalesce(v_ponte.payment_payload->'bank_reconciliation_ids','[]'::jsonb) IS DISTINCT FROM '[]'::jsonb
       OR EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE company_id=p_company AND transaction_id=r.id AND unmatched_at IS NULL) THEN
      RAISE EXCEPTION 'Prima nota della chiusura da verificare: nessuna nuova registrazione' USING ERRCODE='PT409';
    END IF;
    INSERT INTO public.company_costs(company_id,name,amount,vat_rate,cost_type,recurrence,category,senza_fattura,due_date,documento_data,mese_competenza,
      is_paid,paid_date,payment_method,notes)
     VALUES(p_company,left(format('Interessi %s · rata del %s',CASE r.codice WHEN '17.01' THEN 'mutuo' ELSE 'prestito' END,to_char(r.booking_date,'DD/MM/YYYY')),200),
      round(intr+spese,2),0,'variable','once','interessi',true,r.booking_date,r.booking_date,date_trunc('month',r.booking_date)::date,
      true,r.booking_date,'rid','[RATA:'||r.id::text||']')
     RETURNING id INTO cst;
    UPDATE public.prima_nota_entries SET category='finanziamento',description=left('Quota capitale · '||regexp_replace(r.description,'\s+',' ','g'),300),
      amount=cap,payment_method='rid',auto_source='banca_senza_documento',reconciliation_method='generic_categorized'
      WHERE id=v_ponte.id AND company_id=p_company AND bank_transaction_id=r.id;
    INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,cost_id,is_auto,auto_source,reconciliation_method,bank_transaction_id,created_by)
     VALUES(p_company,'uscita','fornitore',left('Interessi e spese · '||regexp_replace(r.description,'\s+',' ','g'),300),round(intr+spese,2),r.booking_date,'rid',cst,true,'banca_senza_documento','generic_categorized',r.id,auth.uid());
    IF (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=p_company AND cost_id=cst)<>1
       OR (SELECT round(sum(CASE WHEN direction='uscita' THEN amount ELSE -amount END),2) FROM public.prima_nota_entries WHERE company_id=p_company AND bank_transaction_id=r.id) IS DISTINCT FROM round(abs(r.amount),2) THEN
      RAISE EXCEPTION 'Quote della rata da verificare: nessuna nuova registrazione' USING ERRCODE='PT409';
    END IF;
    n_rate:=n_rate+1;
   ELSIF (r.codice LIKE '12.%' AND r.codice<>'12.09') OR r.codice IN('06.01','16.04','17.04') THEN
    PERFORM public.chiudi_movimento_senza_fattura(r.id,'nessun_costo',r.nome,left(regexp_replace(r.description,'\s+',' ','g'),200));
    -- Reuse only the fresh canonical bridge row. Any unexpected representation rolls back this item.
    SELECT count(*) INTO v_pn_count FROM public.prima_nota_entries WHERE company_id=p_company AND bank_transaction_id=r.id;
    SELECT * INTO v_ponte FROM public.prima_nota_entries WHERE company_id=p_company AND bank_transaction_id=r.id FOR UPDATE;
    IF v_pn_count<>1 OR v_ponte.id IS NULL OR v_ponte.auto_source IS DISTINCT FROM 'bank_alignment' OR v_ponte.is_auto IS DISTINCT FROM true
       OR v_ponte.direction IS DISTINCT FROM (CASE WHEN r.amount<0 THEN 'uscita' ELSE 'entrata' END)
       OR abs(v_ponte.amount-abs(r.amount))>=0.005 OR v_ponte.entry_date IS DISTINCT FROM r.booking_date
       OR v_ponte.invoice_id IS NOT NULL OR v_ponte.documento_fiscale_id IS NOT NULL OR v_ponte.cost_id IS NOT NULL
       OR v_ponte.scadenza_id IS NOT NULL OR v_ponte.movimento_id IS NOT NULL OR v_ponte.reversal_of IS NOT NULL
       OR nullif(to_jsonb(v_ponte)->>'invoice_payment_id','') IS NOT NULL OR nullif(to_jsonb(v_ponte)->>'gruppo_id','') IS NOT NULL
       OR v_ponte.payment_payload->>'origine' IS DISTINCT FROM 'bank_transactions'
       OR v_ponte.payment_payload->>'transaction_id' IS DISTINCT FROM r.id::text
       OR coalesce(v_ponte.payment_payload->'bank_reconciliation_ids','[]'::jsonb) IS DISTINCT FROM '[]'::jsonb
       OR EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE company_id=p_company AND transaction_id=r.id AND unmatched_at IS NULL) THEN
      RAISE EXCEPTION 'Prima nota della chiusura da verificare: nessuna nuova registrazione' USING ERRCODE='PT409';
    END IF;
    UPDATE public.prima_nota_entries SET category=CASE WHEN r.codice LIKE '12.%' THEN 'fiscale' WHEN r.codice='06.01' THEN 'stipendi' ELSE 'finanziamento' END,
      description=left(regexp_replace(r.description,'\s+',' ','g'),300),payment_method='bonifico',auto_source='banca_senza_documento',reconciliation_method='generic_categorized'
      WHERE id=v_ponte.id AND company_id=p_company AND bank_transaction_id=r.id;
    n_chiusi:=n_chiusi+1;
   ELSE
    n_saltati:=n_saltati+1;
   END IF;
  EXCEPTION WHEN OTHERS THEN
   errori:=errori||jsonb_build_array(jsonb_build_object('transaction_id',r.id,'voce',r.codice,'errore',SQLERRM));
  END;
 END LOOP;
 RETURN jsonb_build_object('attiva',true,'costi',n_costi,'gia_in_prima_nota',0,'senza_costo',n_chiusi,'rate',n_rate,'saltati',n_saltati,'errori',errori);
END $function$

$definition$;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND (proowner IS DISTINCT FROM owner_before OR proacl IS DISTINCT FROM acl_before)) THEN RAISE EXCEPTION 'Permessi della chiusura modificati' USING ERRCODE='55000';END IF;
END $guard$;
COMMIT;
