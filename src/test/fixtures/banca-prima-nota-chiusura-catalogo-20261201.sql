-- SOURCE-ONLY SNAPSHOT, 2026-12-01. No tenant records, credentials, document payloads or data repair.
-- Five audited function bodies plus six real dependencies used by the local synthetic regression.
-- Function bodies are unchanged; schema/auth/data are explicitly separate fixture setup.

-- private.prima_nota_allinea_banca
CREATE OR REPLACE FUNCTION private.prima_nota_allinea_banca(p_transazione uuid, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE t public.bank_transactions; v_tot numeric; v_somma numeric; v_n integer; v_rec integer;
  v_candidati uuid[]; v_pn uuid; v_qualsiasi integer; v_collegato numeric; v_atteso numeric; v_quote uuid[];
BEGIN
  SELECT * INTO t FROM public.bank_transactions WHERE id=p_transazione;
  IF NOT FOUND THEN RETURN jsonb_build_object('esito','non_presente'); END IF;
  IF NOT p_anteprima THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(t.company_id::text,2810));
    SELECT * INTO t FROM public.bank_transactions WHERE id=p_transazione FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN jsonb_build_object('esito','in_aggiornamento','id',p_transazione); END IF;
  END IF;
  IF t.reconciliation_status<>'reconciled' THEN RETURN jsonb_build_object('esito','da_riconciliare'); END IF;
  v_tot:=round(CASE WHEN coalesce(t.currency,'EUR')='EUR' THEN t.amount ELSE t.amount_eur END,2);
  IF v_tot IS NULL OR v_tot=0 THEN RETURN jsonb_build_object('esito','da_verificare','motivo','Importo in euro non disponibile','id',t.id); END IF;
  IF coalesce(t.booking_date,t.value_date) IS NULL THEN RETURN jsonb_build_object('esito','da_verificare','motivo','Movimento bancario senza data effettiva','id',t.id); END IF;
  SELECT count(*),coalesce(sum(CASE WHEN direction='entrata' THEN amount ELSE -amount END),0)
    INTO v_n,v_somma FROM public.prima_nota_entries WHERE company_id=t.company_id AND bank_transaction_id=t.id;
  IF v_n>0 AND abs(v_somma-v_tot)<0.005 THEN RETURN jsonb_build_object('esito','allineato','id',t.id); END IF;
  v_collegato:=v_somma;
  IF v_n>0 AND (v_somma*v_tot<0 OR abs(v_somma)>=abs(v_tot)) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','Il totale in prima nota differisce dal movimento bancario');
  END IF;
  v_atteso:=abs(v_tot)-abs(v_collegato);
  SELECT count(*),coalesce(sum(matched_amount),0) INTO v_rec,v_somma FROM public.bank_reconciliations
    WHERE company_id=t.company_id AND transaction_id=t.id AND unmatched_at IS NULL;
  IF (v_rec=0 AND t.chiuso_senza_documento IS NULL) OR (v_rec>0 AND abs(v_somma-abs(t.amount))>=0.005) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','La riconciliazione non ha quote complete e verificabili');
  END IF;
  IF coalesce(t.currency,'EUR')<>'EUR' AND v_rec>0 THEN
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','Verifica il cambio e le quote dei documenti in valuta');
  END IF;
  SELECT array_agg(r.id) INTO v_quote FROM public.bank_reconciliations r
    WHERE r.company_id=t.company_id AND r.transaction_id=t.id AND r.unmatched_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries p WHERE p.company_id=t.company_id AND p.bank_transaction_id=t.id
        AND (p.id=r.prima_nota_id OR p.movimento_id=r.movimento_id OR p.invoice_id=r.invoice_id
             OR p.documento_fiscale_id=r.documento_id OR (p.payment_payload->'bank_reconciliation_ids') ? r.id::text));
  IF v_collegato<>0 AND (coalesce(cardinality(v_quote),0)=0 OR abs(v_atteso-(SELECT coalesce(sum(matched_amount),0)
        FROM public.bank_reconciliations WHERE id=ANY(v_quote)))>=0.005) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','Le quote già rappresentate in prima nota non corrispondono ai documenti collegati');
  END IF;
  IF v_collegato<>0 THEN v_rec:=cardinality(v_quote); END IF;
  -- Le prove di un pagamento già registrato si collegano, non si ricopiano.
  WITH candidati AS (
    SELECT DISTINCT p.id,p.amount,r.id AS quota
      FROM public.bank_reconciliations r JOIN public.prima_nota_entries p ON p.company_id=r.company_id
        AND (p.id=r.prima_nota_id OR p.invoice_id=r.invoice_id OR p.documento_fiscale_id=r.documento_id
          OR p.movimento_id=r.movimento_id OR p.scadenza_id=r.scadenza_id
          OR p.cost_id=(SELECT f.company_cost_id FROM public.fatture_ricevute f WHERE f.id=r.fattura_ricevuta_id AND f.company_id=r.company_id))
     WHERE r.company_id=t.company_id AND r.transaction_id=t.id AND r.unmatched_at IS NULL
       AND (v_collegato=0 OR r.id=ANY(v_quote))
       AND p.bank_transaction_id IS NULL AND p.reversal_of IS NULL
       AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries x WHERE x.company_id=p.company_id AND x.reversal_of=p.id)
       AND p.direction=CASE WHEN v_tot>0 THEN 'entrata' ELSE 'uscita' END
  ), esatti AS (
    SELECT c.* FROM candidati c JOIN public.prima_nota_entries p ON p.id=c.id
      JOIN public.bank_reconciliations r ON r.id=c.quota
     WHERE abs(p.amount-r.matched_amount)<0.005 AND abs(p.entry_date-t.booking_date)<=7
       AND (p.bank_account_id IS NOT NULL OR lower(coalesce(p.account_label,'')) NOT LIKE 'cassa%')
       AND lower(coalesce(p.payment_method,'')) NOT IN('contanti','cash','mp01')
       AND (nullif(to_jsonb(p)->>'bank_account_id','') IS NULL OR to_jsonb(p)->>'bank_account_id'=to_jsonb(t)->>'account_id')
  ), precisi AS (
    SELECT e.* FROM esatti e WHERE (SELECT count(*) FROM esatti x WHERE x.quota=e.quota)=1
  ) SELECT (SELECT count(*) FROM candidati),array_agg(DISTINCT id),count(DISTINCT quota),coalesce(sum(amount),0)
      INTO v_qualsiasi,v_candidati,v_n,v_somma FROM precisi;
  IF v_qualsiasi>0 THEN
    IF v_n=v_rec AND abs(v_somma-v_atteso)<0.005 AND cardinality(v_candidati)=v_n THEN
      IF NOT p_anteprima THEN
        UPDATE public.prima_nota_entries SET bank_transaction_id=t.id,account_label='banca'
          WHERE id=ANY(v_candidati) AND company_id=t.company_id AND bank_transaction_id IS NULL;
      END IF;
      RETURN jsonb_build_object('esito','collegabile','id',t.id,'registrazioni',v_candidati);
    END IF;
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','Esistono pagamenti del documento con importi, date o collegamenti da verificare');
  END IF;
  IF EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=t.company_id AND n.bank_transaction_id IS NULL
      -- fonti di cassa già esistenti: anche pagamenti automatici e quote separate
      AND n.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries rev WHERE rev.company_id=n.company_id AND rev.reversal_of=n.id)
      AND lower(coalesce(n.account_label,'banca')) NOT LIKE 'cassa%'
      AND (nullif(to_jsonb(n)->>'bank_account_id','') IS NULL OR to_jsonb(n)->>'bank_account_id'=to_jsonb(t)->>'account_id')
      AND (abs(n.amount-v_atteso)<0.005 OR EXISTS(SELECT 1 FROM public.bank_reconciliations q WHERE q.company_id=t.company_id
        AND q.transaction_id=t.id AND q.unmatched_at IS NULL AND abs(q.matched_amount-n.amount)<0.005))
      AND abs(n.entry_date-t.booking_date)<=3
      AND n.direction=CASE WHEN v_tot>0 THEN 'entrata' ELSE 'uscita' END) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',t.id,'motivo','Un movimento di cassa già presente potrebbe rappresentare questa operazione: verifica il collegamento');
  END IF;
  IF NOT p_anteprima THEN
    INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,
      bank_transaction_id,account_label,is_auto,auto_source,created_by,payment_payload)
    VALUES(t.company_id,CASE WHEN v_tot>0 THEN 'entrata' ELSE 'uscita' END,
      CASE WHEN t.chiuso_senza_documento IS NOT NULL THEN 'altro' WHEN v_tot>0 THEN 'incasso' ELSE 'fornitore' END,
      left(coalesce(nullif(btrim(t.description),''),'Movimento bancario'),255),v_atteso,coalesce(t.booking_date,t.value_date),
      CASE WHEN coalesce(t.description,'') ~* '\m(RID|SDD)\M|addebito diretto' THEN 'rid'
           WHEN coalesce(t.description,'') ~* '\m(POS|CARTA)\M' THEN 'carta'
           WHEN coalesce(t.description,'') ~* 'bonifico' THEN 'bonifico' ELSE 'altro' END,
      t.id,'banca',true,'bank_alignment',auth.uid(),jsonb_build_object('origine','bank_transactions','transaction_id',t.id,'bank_reconciliation_ids',to_jsonb(coalesce(v_quote,'{}'::uuid[])))) RETURNING id INTO v_pn;
  END IF;
  RETURN jsonb_build_object('esito','inseribile','id',t.id,'prima_nota_id',v_pn,'importo',v_atteso);
END $function$;


-- private.prima_nota_ponte_banca
CREATE OR REPLACE FUNCTION private.prima_nota_ponte_banca()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
BEGIN
  IF NEW.reconciliation_status='reconciled' THEN PERFORM private.prima_nota_allinea_banca(NEW.id,false); END IF;
  IF NEW.reconciliation_status<>'reconciled' AND NEW.chiuso_senza_documento IS NULL
     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE company_id=NEW.company_id AND transaction_id=NEW.id AND unmatched_at IS NULL) THEN
    DELETE FROM public.prima_nota_entries WHERE company_id=NEW.company_id AND bank_transaction_id=NEW.id AND auto_source='bank_alignment';
  END IF;
  RETURN NEW;
END $function$;


-- public.chiudi_movimento_senza_fattura
CREATE OR REPLACE FUNCTION public.chiudi_movimento_senza_fattura(p_transazione uuid, p_tipo text, p_categoria text, p_descrizione text DEFAULT NULL::text, p_categoria_costo text DEFAULT 'altro'::text, p_riferimento text DEFAULT NULL::text, p_commessa uuid DEFAULT NULL::uuid, p_mezzo uuid DEFAULT NULL::uuid, p_fornitore uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  t public.bank_transactions;
  v_company uuid; v_data date; v_costo uuid; v_rif text := nullif(btrim(coalesce(p_riferimento, '')), '');
  v_desc text := nullif(btrim(coalesce(p_descrizione, '')), '');
  v_cat text := nullif(btrim(coalesce(p_categoria, '')), '');
BEGIN
 PERFORM public.richiedi_riconciliazione_banca((SELECT company_id FROM public.bank_transactions WHERE id=p_transazione));
  SELECT company_id INTO v_company FROM public.bank_transactions WHERE id = p_transazione;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Movimento bancario non trovato' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR public.user_can_access_company(v_company) IS NOT TRUE
     OR public.utente_sola_lettura(v_company)
     OR NOT (public.puo_gestire_scadenze(v_company) OR public.puo_incassare_fatture(v_company)) THEN
    RAISE EXCEPTION 'Operazione non autorizzata' USING ERRCODE = '42501';
  END IF;
  IF p_tipo NOT IN ('spesa', 'nessun_costo') OR v_cat IS NULL OR length(v_cat) > 60 THEN
    RAISE EXCEPTION 'Scegli di cosa si tratta.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_company::text, 2810));
  SELECT * INTO t FROM public.bank_transactions WHERE id = p_transazione FOR UPDATE;

  IF t.chiuso_senza_documento IS NOT NULL OR t.reconciliation_status IN ('reconciled', 'parziale', 'ignored')
     OR t.linked_invoice_id IS NOT NULL OR t.linked_installment_id IS NOT NULL
     OR t.linked_scadenza_id IS NOT NULL OR t.linked_cost_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.bank_reconciliations x WHERE x.transaction_id = t.id AND x.unmatched_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.prima_nota_entries p WHERE p.bank_transaction_id = t.id) THEN
    RAISE EXCEPTION 'Questo movimento bancario è già abbinato.' USING ERRCODE = '23505';
  END IF;

  IF p_tipo = 'spesa' THEN
    IF t.transaction_type <> 'debit' THEN
      RAISE EXCEPTION 'Una spesa si registra su un''uscita.' USING ERRCODE = '22023';
    END IF;
    IF v_desc IS NULL THEN
      RAISE EXCEPTION 'Scrivi di cosa si tratta.' USING ERRCODE = '22023';
    END IF;
    IF p_commessa IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.orders WHERE id = p_commessa AND company_id = v_company AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Commessa non trovata' USING ERRCODE = 'P0002';
    END IF;
    IF p_fornitore IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.suppliers WHERE id = p_fornitore AND company_id = v_company) THEN
      RAISE EXCEPTION 'Fornitore non trovato' USING ERRCODE = 'P0002';
    END IF;
    v_data := coalesce(t.booking_date, (now() AT TIME ZONE 'Europe/Rome')::date);
    INSERT INTO public.company_costs (
      company_id, name, amount, vat_rate, cost_type, recurrence, category, senza_fattura, due_date,
      documento_data, documento_riferimento, mese_competenza, supplier_id, order_id, mezzo_id, payment_method, notes)
    VALUES (
      v_company, left(v_desc, 200), abs(t.amount), 0, 'variable', 'once',
      coalesce(nullif(btrim(p_categoria_costo), ''), 'altro'), true, v_data,
      v_data, v_rif, date_trunc('month', v_data)::date, p_fornitore, p_commessa, p_mezzo, 'bonifico',
      '[BANCA:' || t.id::text || ']')
    RETURNING id INTO v_costo;
    PERFORM public.registra_pagamento_costo(v_costo, md5(t.id::text)::uuid, abs(t.amount), v_data, 'bonifico', v_rif, t.id);
  ELSE
    UPDATE public.bank_transactions
       SET reconciliation_status = 'reconciled', reconciled_at = now()
     WHERE id = t.id;
  END IF;

  UPDATE public.bank_transactions
     SET chiuso_senza_documento = p_tipo, category = v_cat,
         note = coalesce(CASE WHEN p_tipo = 'nessun_costo' THEN v_desc END, note)
   WHERE id = t.id;

  RETURN jsonb_build_object('tipo', p_tipo, 'costo_id', v_costo);
END $function$;


-- private.tes_chiudi_senza_fattura
CREATE OR REPLACE FUNCTION private.tes_chiudi_senza_fattura(p_company uuid, p_limite integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 r record; cap numeric; intr numeric; spese numeric; cst uuid; cat text; rev int;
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
    INSERT INTO public.company_costs(company_id,name,amount,vat_rate,cost_type,recurrence,category,senza_fattura,due_date,documento_data,mese_competenza,
      is_paid,paid_date,payment_method,notes)
     VALUES(p_company,left(format('Interessi %s · rata del %s',CASE r.codice WHEN '17.01' THEN 'mutuo' ELSE 'prestito' END,to_char(r.booking_date,'DD/MM/YYYY')),200),
      round(intr+spese,2),0,'variable','once','interessi',true,r.booking_date,r.booking_date,date_trunc('month',r.booking_date)::date,
      true,r.booking_date,'rid','[RATA:'||r.id::text||']')
     RETURNING id INTO cst;
    INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,cost_id,is_auto,auto_source,reconciliation_method,bank_transaction_id,created_by)
     VALUES(p_company,'uscita','finanziamento',left('Quota capitale · '||regexp_replace(r.description,'\s+',' ','g'),300),cap,r.booking_date,'rid',NULL,true,'banca_senza_documento','generic_categorized',r.id,auth.uid()),
           (p_company,'uscita','fornitore',left('Interessi e spese · '||regexp_replace(r.description,'\s+',' ','g'),300),round(intr+spese,2),r.booking_date,'rid',cst,true,'banca_senza_documento','generic_categorized',r.id,auth.uid());
    n_rate:=n_rate+1;
   ELSIF (r.codice LIKE '12.%' AND r.codice<>'12.09') OR r.codice IN('06.01','16.04','17.04') THEN
    PERFORM public.chiudi_movimento_senza_fattura(r.id,'nessun_costo',r.nome,left(regexp_replace(r.description,'\s+',' ','g'),200));
    INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,is_auto,auto_source,reconciliation_method,bank_transaction_id,created_by)
     VALUES(p_company,CASE WHEN r.amount<0 THEN 'uscita' ELSE 'entrata' END,
      CASE WHEN r.codice LIKE '12.%' THEN 'fiscale' WHEN r.codice='06.01' THEN 'stipendi' ELSE 'finanziamento' END,
      left(regexp_replace(r.description,'\s+',' ','g'),300),abs(r.amount),r.booking_date,'bonifico',true,'banca_senza_documento','generic_categorized',r.id,auth.uid());
    n_chiusi:=n_chiusi+1;
   ELSE
    n_saltati:=n_saltati+1;
   END IF;
  EXCEPTION WHEN OTHERS THEN
   errori:=errori||jsonb_build_array(jsonb_build_object('transaction_id',r.id,'voce',r.codice,'errore',SQLERRM));
  END;
 END LOOP;
 RETURN jsonb_build_object('attiva',true,'costi',n_costi,'gia_in_prima_nota',0,'senza_costo',n_chiusi,'rate',n_rate,'saltati',n_saltati,'errori',errori);
END $function$;


-- public.prima_nota_riepilogo_filtrato
CREATE OR REPLACE FUNCTION public.prima_nota_riepilogo_filtrato(p_company_id uuid, p_from_date date DEFAULT NULL::date, p_to_date date DEFAULT NULL::date, p_direction text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_is_auto boolean DEFAULT NULL::boolean, p_auto_source text DEFAULT NULL::text, p_description_pattern text DEFAULT NULL::text, p_bank_account_id uuid DEFAULT NULL::uuid, p_conto_liquidita_id uuid DEFAULT NULL::uuid, p_account_label_pattern text DEFAULT NULL::text, p_monthly boolean DEFAULT false)
 RETURNS TABLE(mese date, entrate numeric, uscite numeric, saldo numeric, entry_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select t.mese, t.entrate, t.uscite, t.entrate - t.uscite, t.entry_count
  from (
    select
      case when p_monthly then date_trunc('month', e.entry_date::timestamp)::date end as mese,
      coalesce(sum(e.amount) filter (where e.direction = 'entrata'), 0) as entrate,
      coalesce(sum(e.amount) filter (where e.direction = 'uscita'), 0) as uscite,
      count(*) as entry_count
    from public.prima_nota_entries e
    where e.company_id = p_company_id
      and (p_from_date is null or e.entry_date >= p_from_date)
      and (p_to_date is null or e.entry_date <= p_to_date)
      and (p_direction is null or e.direction = p_direction)
      and (p_category is null or e.category = p_category)
      and (p_is_auto is null or e.is_auto = p_is_auto)
      and (p_auto_source is null or e.auto_source = p_auto_source)
      and (p_description_pattern is null or e.description ilike replace(p_description_pattern, '*', '%'))
      and (p_bank_account_id is null or e.bank_account_id = p_bank_account_id)
      and (p_conto_liquidita_id is null or e.conto_liquidita_id = p_conto_liquidita_id)
      and (p_account_label_pattern is null or e.account_label ilike replace(p_account_label_pattern, '*', '%'))
    group by 1
  ) t
  order by t.mese;
$function$;


-- bank_movimento_ripartizione
CREATE OR REPLACE FUNCTION public.bank_movimento_ripartizione(p_company uuid, p_tx uuid, p_quote jsonb, p_revision integer, p_motivo text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t record; e jsonb; v public.cassa_voci; principale public.cassa_voci; q jsonb := '[]'::jsonb;
  quota bigint; massima bigint := 0; totale bigint := 0; atteso bigint; n integer; rev integer;
begin
  perform private.bank_operativa_access(p_company, true);
  select id, amount, amount_eur into t from public.bank_transactions where id = p_tx and company_id = p_company;
  if t.id is null then raise exception 'Movimento non disponibile'; end if;
  if p_quote is not null and jsonb_typeof(p_quote) <> 'array' then raise exception 'Ripartizione non valida'; end if;
  n := coalesce(jsonb_array_length(p_quote), 0);
  if n = 1 then raise exception 'Una ripartizione ha almeno due voci: per una voce sola scegli la categoria'; end if;
  if n > 20 then raise exception 'Al massimo 20 voci in una ripartizione'; end if;

  if n > 0 then
    for e in select x from jsonb_array_elements(p_quote) x loop
      if jsonb_typeof(e->'cents') is distinct from 'number' or (e->>'cents') !~ '^[0-9]+$' then
        raise exception 'Ogni quota ha un importo in centesimi, intero';
      end if;
      quota := (e->>'cents')::bigint;
      if quota <= 0 then raise exception 'Ogni quota deve essere maggiore di zero'; end if;
      v := private.cassa_voce_per_movimento(p_company, (e->>'voce')::uuid, t.amount);
      if q @> jsonb_build_array(jsonb_build_object('voce_id', v.id)) then
        raise exception 'La voce «%» compare due volte', v.nome;
      end if;
      q := q || jsonb_build_object('voce_id', v.id, 'cents', quota);
      totale := totale + quota;
      if quota > massima then massima := quota; principale := v; end if;
    end loop;
    atteso := abs(round(coalesce(t.amount_eur, t.amount) * 100))::bigint;
    if totale <> atteso then
      raise exception 'Le quote sommano % €, il movimento è di % €',
        to_char(totale / 100.0, 'FM999999990.00'), to_char(atteso / 100.0, 'FM999999990.00');
    end if;
  end if;

  perform set_config('cassa.motivo', coalesce(p_motivo, ''), true);
  update public.bank_transactions set
    cassa_ripartizione = case when n = 0 then null else q end,
    cassa_voce_id = case when n = 0 then cassa_voce_id else principale.id end,
    cassa_voce_origine = case when n = 0 then cassa_voce_origine else 'manuale' end,
    cassa_voce_il = case when n = 0 then cassa_voce_il else now() end,
    cassa_voce_da = case when n = 0 then cassa_voce_da else auth.uid() end,
    category = case when n = 0 then category else principale.nome end,
    operativita_revision = operativita_revision + 1
  where id = p_tx and company_id = p_company and operativita_revision = p_revision
  returning operativita_revision into rev;
  if rev is null then
    raise exception 'Il movimento è stato modificato in un’altra finestra. Ricarica prima di salvare.' using errcode = 'PT409';
  end if;
  return rev;
end $function$;


-- private.prima_nota_conto_stessa_azienda__
CREATE OR REPLACE FUNCTION private.prima_nota_conto_stessa_azienda()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE v_bank uuid; v_nome text; v_attivo boolean; v_liquido boolean;
BEGIN
  IF NEW.bank_transaction_id IS NOT NULL THEN
    SELECT account_id INTO v_bank FROM public.bank_transactions WHERE id=NEW.bank_transaction_id AND company_id=NEW.company_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Movimento bancario non appartenente a questa azienda' USING ERRCODE='23514'; END IF;
    IF v_bank IS NOT NULL THEN
      IF NEW.bank_account_id IS NOT NULL AND NEW.bank_account_id<>v_bank THEN
        RAISE EXCEPTION 'Il conto non corrisponde alla banca del movimento' USING ERRCODE='23514';
      END IF;
      NEW.bank_account_id:=v_bank;
    END IF;
  END IF;
  IF NEW.bank_account_id IS NOT NULL THEN
    SELECT coalesce(nullif(display_name,''),nullif(account_name,''),'Conto bancario'),is_active INTO v_nome,v_attivo
      FROM public.bank_accounts WHERE id=NEW.bank_account_id AND company_id=NEW.company_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conto bancario non appartenente a questa azienda' USING ERRCODE='23514'; END IF;
    IF NOT coalesce(v_attivo,false) AND NEW.bank_transaction_id IS NULL AND (TG_OP='INSERT' OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id) THEN
      RAISE EXCEPTION 'Il conto bancario non è attivo' USING ERRCODE='23514';
    END IF;
    NEW.account_label:=v_nome;
  END IF;
  IF NEW.conto_liquidita_id IS NOT NULL THEN
    WITH RECURSIVE gerarchia AS (
      SELECT c.id,c.mastro_id,c.descrizione,c.codice,c.codice_standard,ARRAY[c.id] percorso
        FROM public.contabilita_conti c WHERE c.id=NEW.conto_liquidita_id AND c.company_id=NEW.company_id
          AND c.natura='attivo' AND c.movimentabile AND c.attivo
      UNION ALL
      SELECT c.id,c.mastro_id,c.descrizione,c.codice,c.codice_standard,g.percorso||c.id FROM public.contabilita_conti c
        JOIN gerarchia g ON c.id=g.mastro_id WHERE c.company_id=NEW.company_id AND NOT c.id=ANY(g.percorso)
    ) SELECT coalesce(bool_or(coalesce(codice_standard,codice) IN ('06.01','06.02') OR descrizione ~* '(banc|cassa|disponibilit.*liquid|conti correnti|depositi.*postal)'),false) INTO v_liquido FROM gerarchia;
    IF NOT v_liquido THEN RAISE EXCEPTION 'Scegli un conto di liquidità attivo del piano di questa azienda' USING ERRCODE='23514'; END IF;
    IF NEW.bank_account_id IS NULL THEN
      SELECT descrizione INTO NEW.account_label FROM public.contabilita_conti WHERE id=NEW.conto_liquidita_id;
    END IF;
  END IF;
  RETURN NEW;
END $function$;


-- private.prima_nota_pagamento_stessa_azienda__
CREATE OR REPLACE FUNCTION private.prima_nota_pagamento_stessa_azienda()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
BEGIN
  IF NEW.invoice_payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.invoice_payments p
       WHERE p.id=NEW.invoice_payment_id AND p.company_id=NEW.company_id AND p.invoice_id=NEW.invoice_id
         AND abs(p.amount)=NEW.amount AND p.payment_date=NEW.entry_date) THEN
    RAISE EXCEPTION 'Il pagamento non corrisponde a questa registrazione e azienda' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $function$;


-- private.bank_proof_payment_lifecycle__
CREATE OR REPLACE FUNCTION private.bank_proof_payment_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE original uuid; co uuid; source_tx uuid; reason text;
BEGIN
  IF TG_OP='INSERT' THEN
    original:=NEW.reversal_of; co:=NEW.company_id; reason:='Pagamento originario stornato';
    IF original IS NULL THEN RETURN NEW; END IF;
  ELSIF TG_OP='DELETE' THEN
    original:=OLD.id;co:=OLD.company_id;reason:='Pagamento originario rimosso';
  ELSE
    IF NEW.amount IS NOT DISTINCT FROM OLD.amount AND NEW.direction IS NOT DISTINCT FROM OLD.direction
       AND NEW.bank_transaction_id IS NOT DISTINCT FROM OLD.bank_transaction_id THEN RETURN NEW; END IF;
    original:=OLD.id;co:=OLD.company_id;reason:='Pagamento o prova bancaria modificati';
  END IF;
  SELECT transaction_id INTO source_tx FROM public.bank_reconciliations
    WHERE company_id=co AND prima_nota_id=original AND unmatched_at IS NULL LIMIT 1;
  IF source_tx IS NULL THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP='UPDATE' AND OLD.bank_transaction_id IS NULL AND NEW.bank_transaction_id=source_tx
     AND NEW.amount IS NOT DISTINCT FROM OLD.amount AND NEW.direction IS NOT DISTINCT FROM OLD.direction THEN
    RETURN NEW;
  END IF;
  UPDATE public.bank_reconciliations SET unmatched_at=now(),unmatch_reason=reason,
    prima_nota_id=CASE WHEN TG_OP='DELETE' THEN NULL ELSE prima_nota_id END
    WHERE company_id=co AND prima_nota_id=original AND unmatched_at IS NULL;
  IF TG_OP='INSERT' THEN
    UPDATE public.prima_nota_entries SET bank_transaction_id=NULL WHERE id=original AND company_id=co AND bank_transaction_id=source_tx;
  ELSIF TG_OP='UPDATE' AND NEW.bank_transaction_id=source_tx THEN NEW.bank_transaction_id:=NULL;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $function$;


-- costo_allinea_rate_fornitori__
CREATE OR REPLACE FUNCTION public.costo_allinea_rate_fornitori()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if current_setting('rate_fornitori.da_rata', true) = 'on' then
    return null;
  end if;
  if new.is_paid is not distinct from old.is_paid then
    return null;
  end if;

  if coalesce(new.is_paid, false) then
    update public.rate_fornitori
       set stato = 'pagata', pagata_il = coalesce(new.paid_date, pagata_il)
     where company_cost_id = new.id and stato not in ('pagata', 'stornata');
    if coalesce(new.amount, 0) > 0 then
      update public.fatture_ricevute
         set pagata_il = coalesce(new.paid_date, (now() at time zone 'Europe/Rome')::date),
             pagamento_segnato_da = coalesce(pagamento_segnato_da, auth.uid()),
             pagamento_segnato_at = coalesce(pagamento_segnato_at, now())
       where company_cost_id = new.id and company_id = new.company_id and pagata_il is null;
    end if;
  else
    update public.rate_fornitori
       set stato = 'da_pagare', pagata_il = null
     where company_cost_id = new.id and stato = 'pagata';
    update public.fatture_ricevute
       set pagata_il = null
     where company_cost_id = new.id and company_id = new.company_id and pagata_il is not null;
  end if;
  return null;
end
$function$;


-- private.costo_non_nasce_annullato__
CREATE OR REPLACE FUNCTION private.costo_non_nasce_annullato()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  new.annullato_il := NULL; new.annullato_da := NULL; new.annullato_motivo := NULL; new.annullato_dati := NULL;
  RETURN new;
END $function$;
