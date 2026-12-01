-- SOURCE ONLY: function definitions read from the catalog on 2026-12-01.
-- No business rows, secrets or production invocation. Fixture auth remains synthetic.
-- Original application-role execute ACLs are replayed; fixture owner is local qa.

-- contabilita_puo_scrivere(uuid); pg_get_functiondef MD5 7d730d2d96535d8b714891aa24d1ddd7
CREATE OR REPLACE FUNCTION public.contabilita_puo_scrivere(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND public.user_can_access_company(p_company) IS TRUE
     AND NOT public.utente_sola_lettura(p_company)
     AND (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
          OR public.user_can_write_accountant_company(p_company));
$function$;
REVOKE ALL ON FUNCTION contabilita_puo_scrivere(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION contabilita_puo_scrivere(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION contabilita_puo_scrivere(uuid) TO service_role;

-- fn_update_invoice_on_payment(); pg_get_functiondef MD5 aab2edd58b3ab5b9a45761bd5106a609
CREATE OR REPLACE FUNCTION public.fn_update_invoice_on_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_invoice_id uuid;
  v_total_paid numeric;
  v_invoice_total numeric;
  v_last_payment_date date;
  v_esterna boolean;
  v_provider text;
  v_differenza numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_invoice_id := OLD.invoice_id;
  ELSE
    v_invoice_id := NEW.invoice_id;
  END IF;

  SELECT total, external_provider IS NOT NULL, external_provider
    INTO v_invoice_total, v_esterna, v_provider
    FROM public.invoices
   WHERE id = v_invoice_id;

  -- Fattura importata: il pagato e lo stato arrivano dal gestionale esterno.
  -- L'incasso registrato in app viene spinto là da billing-payment-push e
  -- torna indietro col prossimo allineamento: qui non si tocca niente,
  -- altrimenti si sovrascrive il dato buono con una somma parziale.
  -- Da XML il gestionale non torna mai: si applica la sola differenza.
  IF v_esterna THEN
    IF v_provider = 'xml_import' THEN
      v_differenza := CASE TG_OP
        WHEN 'INSERT' THEN NEW.amount
        WHEN 'DELETE' THEN -OLD.amount
        ELSE NEW.amount - OLD.amount
      END;
      SELECT MAX(payment_date) INTO v_last_payment_date FROM public.invoice_payments WHERE invoice_id = v_invoice_id;
      UPDATE public.invoices SET
        paid_amount = GREATEST(0, COALESCE(paid_amount, 0) + v_differenza),
        payment_date = COALESCE(v_last_payment_date, payment_date),
        status = CASE
          WHEN status IN ('cancelled', 'credited', 'draft') THEN status
          WHEN COALESCE(paid_amount, 0) + v_differenza >= v_invoice_total - 0.01 THEN 'paid'
          WHEN status = 'paid' AND v_differenza < 0 THEN 'issued'
          ELSE status
        END,
        updated_at = now()
      WHERE id = v_invoice_id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(amount), 0), MAX(payment_date)
    INTO v_total_paid, v_last_payment_date
    FROM public.invoice_payments
   WHERE invoice_id = v_invoice_id;

  UPDATE public.invoices
     SET paid_amount = v_total_paid,
         payment_date = v_last_payment_date,
         updated_at = now()
   WHERE id = v_invoice_id;

  IF v_total_paid >= v_invoice_total THEN
    UPDATE public.invoices SET status = 'paid'
     WHERE id = v_invoice_id AND status <> 'cancelled';
  ELSIF v_total_paid = 0 THEN
    UPDATE public.invoices SET status = 'issued'
     WHERE id = v_invoice_id AND status = 'paid';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION fn_update_invoice_on_payment() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fn_update_invoice_on_payment() TO service_role;

-- prima_nota_elimina_registrazione(uuid,timestamp with time zone); pg_get_functiondef MD5 030c249dc2276f2cc33e3db3a2031b7b
CREATE OR REPLACE FUNCTION public.prima_nota_elimina_registrazione(p_id uuid, p_versione timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  p public.prima_nota_entries; c public.company_costs; r public.prima_nota_entries;
  ids uuid[]; esito jsonb; motivo text; prima numeric; dopo numeric; totale numeric;
  rate_n integer; rate_chiuse numeric; n integer;
begin
  select * into p from public.prima_nota_entries where id=p_id;
  if not found then
    select x.esito into esito from public.prima_nota_cancellazioni x where x.entry_id=p_id;
    if found then return esito||jsonb_build_object('gia_eliminata',true); end if;
    raise exception 'Registrazione non trovata o non visibile.' using errcode='P0002';
  end if;
  if auth.uid() is null or public.utente_bloccato() or not public.user_can_access_company(p.company_id)
     or public.utente_sola_lettura(p.company_id) or not (
       public.e_amministratore_di(p.company_id) or public.has_role(auth.uid(),'super_admin')
       or public.user_can_write_accountant_company(p.company_id)) then
    raise exception 'Non hai il permesso di eliminare questa registrazione.' using errcode='42501';
  end if;
  -- Stesso ordine dei lock di registra_pagamento_costo: azienda, costo, movimenti.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p.company_id::text,2810));
  if p.cost_id is not null then
    select * into c from public.company_costs where id=p.cost_id and company_id=p.company_id for update;
    if not found then raise exception 'Il costo di origine non è visibile.' using errcode='42501'; end if;
    perform public.spesa_pagamento_autorizza(p.company_id);
    perform 1 from public.prima_nota_entries where cost_id=c.id and company_id=c.company_id order by id for update;
  end if;
  select * into p from public.prima_nota_entries where id=p_id for update;
  if not found then
    select x.esito into esito from public.prima_nota_cancellazioni x where x.entry_id=p_id;
    if found then return esito||jsonb_build_object('gia_eliminata',true); end if;
    raise exception 'La registrazione è stata eliminata. Ricarica la pagina.' using errcode='P0002';
  end if;
  if p_versione is null or p.updated_at is distinct from p_versione then
    raise exception 'La registrazione è cambiata. Ricaricala prima di eliminarla.' using errcode='PT409';
  end if;
  motivo:=public.prima_nota_cancellabile(p);
  if motivo is not null then raise exception '%',motivo using errcode='P0001'; end if;
  ids:=array[p.id];
  if exists(select 1 from public.sal_sub_pagamenti s where s.prima_nota_id=p.id)
    or exists(select 1 from public.bank_reconciliations b where b.prima_nota_id=p.id and b.unmatched_at is null)
    or exists(select 1 from public.unita_movimenti u where u.prima_nota_id=p.id or u.storno_prima_nota_id=p.id) then
    raise exception 'Il pagamento ha un collegamento a banca, SAL o unità: gestisci prima il collegamento di origine.' using errcode='P0001';
  end if;
  if p.cost_id is null then
    -- Mantiene il percorso delle registrazioni manuali e degli incassi importati.
    esito:=jsonb_build_object('eliminata',true,'eliminati_ids',ids,'invoice_id',p.invoice_id);
    insert into public.prima_nota_cancellazioni(entry_id,company_id,payment_request_id,snapshot,esito,deleted_by)
      values(p.id,p.company_id,p.payment_request_id,to_jsonb(p),esito,auth.uid());
    return public.prima_nota_elimina(p.id)||esito;
  end if;
  -- Un originale e la propria contropartita sono un solo pagamento annullato.
  for r in select * from public.prima_nota_entries where reversal_of=p.id for update loop
    if (r.company_id,r.cost_id,r.amount) is distinct from (p.company_id,p.cost_id,p.amount)
       or r.direction=p.direction or r.auto_source is distinct from 'storno_pagamento'
       or public.prima_nota_cancellabile(r) is not null then
      raise exception 'La contropartita della registrazione deve essere verificata prima dell’eliminazione.' using errcode='P0001';
    end if;
    ids:=array_append(ids,r.id);
  end loop;
  if exists(select 1 from public.sal_sub_pagamenti s where s.prima_nota_id=any(ids))
    or exists(select 1 from public.bank_reconciliations b where b.prima_nota_id=any(ids) and b.unmatched_at is null)
    or exists(select 1 from public.unita_movimenti u where u.prima_nota_id=any(ids) or u.storno_prima_nota_id=any(ids)) then
    raise exception 'Il pagamento ha un collegamento a banca, SAL o unità: gestisci prima il collegamento di origine.' using errcode='P0001';
  end if;
  select coalesce(sum(case when x.direction='uscita' then x.amount else -x.amount end),0),
         coalesce(sum(case when x.direction='uscita' then x.amount else -x.amount end) filter(where not(x.id=any(ids))),0)
    into prima,dopo from public.prima_nota_entries x where x.company_id=c.company_id
      and (x.cost_id=c.id or exists(select 1 from public.scadenze s where s.id=x.scadenza_id and s.cost_id=c.id and s.company_id=c.company_id));
  if prima is distinct from dopo then
    if c.annullato_il is not null then
      raise exception 'Il costo è annullato: elimina il pagamento originale insieme al relativo storno.' using errcode='P0001';
    end if;
    totale:=public.spesa_pagamento_totale(c.id);
    if totale is null or totale<=0 or dopo<0 or dopo>totale+0.01 then
      raise exception 'L’eliminazione lascerebbe importi incoerenti sul costo: verifica le registrazioni collegate.' using errcode='P0001';
    end if;
    if c.is_paid and prima<totale-0.01 then
      raise exception 'Il costo risulta pagato anche con importi storici: verifica il documento prima di eliminarne i pagamenti.' using errcode='P0001';
    end if;
    perform 1 from public.rate_fornitori where company_cost_id=c.id and company_id=c.company_id order by id for update;
    select count(*),coalesce(sum(importo) filter(where stato='pagata'),0) into rate_n,rate_chiuse
      from public.rate_fornitori where company_cost_id=c.id and company_id=c.company_id and stato<>'stornata';
    if rate_n>1 and dopo<rate_chiuse-0.01 then
      raise exception 'Il pagamento copre più rate: riapri la rata corretta dal documento prima di eliminare la registrazione.' using errcode='P0001';
    end if;
  end if;
  esito:=jsonb_build_object('eliminata',true,'eliminati_ids',ids,'cost_id',c.id,'residuo',case when totale is not null then greatest(0,totale-dopo) end);
  insert into public.prima_nota_cancellazioni(entry_id,company_id,payment_request_id,snapshot,esito,deleted_by)
    select x.id,x.company_id,x.payment_request_id,to_jsonb(x),esito,auth.uid() from public.prima_nota_entries x where x.id=any(ids);
  delete from public.prima_nota_entries where id=any(ids) and reversal_of is not null;
  get diagnostics n=row_count;
  delete from public.prima_nota_entries where id=any(ids) and reversal_of is null;
  get diagnostics rate_n=row_count;
  if n+rate_n<>cardinality(ids) then
    raise exception 'Non hai il permesso di eliminare tutte le righe del pagamento.' using errcode='42501';
  end if;
  if prima is distinct from dopo then
    -- Il pagamento cancellato era documentato: il suo azzeramento non è un
    -- «pagato storico senza prima nota» da proteggere con il vecchio flag.
    if dopo=0 and c.is_paid then update public.company_costs set is_paid=false,paid_date=null where id=c.id; end if;
    perform public.spesa_pagamento_sincronizza(c.id);
    if (select count(*) from public.rate_fornitori where company_cost_id=c.id and stato<>'stornata')=1 then
      update public.rate_fornitori set stato='da_pagare',pagata_il=null
        where company_cost_id=c.id and company_id=c.company_id and stato='pagata' and importo>dopo+0.01;
    end if;
  end if;
  return esito;
end;
$function$;
REVOKE ALL ON FUNCTION prima_nota_elimina_registrazione(uuid,timestamp with time zone) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION prima_nota_elimina_registrazione(uuid,timestamp with time zone) TO authenticated;
GRANT EXECUTE ON FUNCTION prima_nota_elimina_registrazione(uuid,timestamp with time zone) TO service_role;

-- prima_nota_modifica(uuid,jsonb); pg_get_functiondef MD5 0b6dfd57d581b82e6dbcfc10d1680822
CREATE OR REPLACE FUNCTION public.prima_nota_modifica(p_id uuid, p_dati jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.prima_nota_entries; v_motivo text; v_pag public.invoice_payments; v_inv record;
  v_fattura uuid := nullif(p_dati->>'invoice_id', '')::uuid;
  v_importo numeric := round((p_dati->>'amount')::numeric, 2);
  v_data date := (p_dati->>'entry_date')::date;
  v_verso text := coalesce(p_dati->>'direction', 'uscita');
  v_n int; v_esito text := 'modificata'; v_gia numeric := 0;
BEGIN
  SELECT * INTO p FROM public.prima_nota_entries WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registrazione non trovata o non visibile.' USING ERRCODE = 'P0002'; END IF;
  IF (SELECT count(*) FROM public.invoice_payments ip WHERE ip.company_id=p.company_id AND ip.reference='prima_nota:'||p.id)>1 THEN
    RAISE EXCEPTION 'Questo movimento salda più fatture: modifica le singole quote dai pagamenti delle fatture, poi verifica il totale.' USING ERRCODE='PT409';
  END IF;

  IF p_dati ? 'versione' AND p.updated_at IS DISTINCT FROM (p_dati->>'versione')::timestamptz THEN
    RAISE EXCEPTION 'La registrazione è cambiata. Ricarica la Prima Nota e riprova.' USING ERRCODE = 'PT409';
  END IF;
  v_motivo := public.prima_nota_modificabile(p);
  IF v_motivo IS NOT NULL THEN RAISE EXCEPTION '%', v_motivo USING ERRCODE = 'P0001'; END IF;
  IF v_importo IS NULL OR v_importo <= 0 THEN RAISE EXCEPTION 'L''importo deve essere maggiore di zero.' USING ERRCODE = '22023'; END IF;
  IF v_data IS NULL THEN RAISE EXCEPTION 'Manca la data.' USING ERRCODE = '22023'; END IF;
  IF btrim(coalesce(p_dati->>'description', '')) = '' THEN RAISE EXCEPTION 'Manca la descrizione.' USING ERRCODE = '22023'; END IF;
  IF v_verso NOT IN ('entrata', 'uscita') THEN RAISE EXCEPTION 'Direzione non valida.' USING ERRCODE = '22023'; END IF;
  IF v_fattura IS NOT NULL AND v_verso <> 'entrata' THEN
    RAISE EXCEPTION 'L''incasso di una fattura è un''entrata.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pag FROM public.invoice_payments
   WHERE reference = 'prima_nota:' || p.id AND company_id = p.company_id ORDER BY created_at LIMIT 1 FOR UPDATE;

  IF v_fattura IS NOT NULL THEN
    SELECT id, total, paid_amount, document_type, deleted_at INTO v_inv
      FROM public.invoices WHERE id = v_fattura AND company_id = p.company_id;
    IF NOT FOUND OR v_inv.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Fattura non trovata.' USING ERRCODE = 'P0002'; END IF;
    -- Più del residuo non si incassa (contando quello che questa registrazione aveva già messo sulla stessa fattura).
    v_gia := CASE WHEN v_pag.invoice_id = v_fattura THEN v_pag.amount ELSE 0 END;
    IF v_importo > coalesce(v_inv.total, 0) - coalesce(v_inv.paid_amount, 0) + v_gia + 0.005 THEN
      RAISE EXCEPTION 'L''importo supera quanto resta da incassare sulla fattura.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.prima_nota_entries SET
    direction = v_verso,
    category = coalesce(nullif(p_dati->>'category', ''), category),
    description = btrim(p_dati->>'description'),
    amount = v_importo,
    entry_date = v_data,
    payment_method = nullif(p_dati->>'payment_method', ''),
    reference_number = nullif(btrim(coalesce(p_dati->>'reference_number', '')), ''),
    account_label = coalesce(nullif(p_dati->>'account_label', ''), account_label),
    bank_account_id = CASE WHEN p_dati ? 'bank_account_id' THEN nullif(p_dati->>'bank_account_id','')::uuid ELSE bank_account_id END,
    conto_liquidita_id = CASE WHEN p_dati ? 'conto_liquidita_id' THEN nullif(p_dati->>'conto_liquidita_id','')::uuid ELSE conto_liquidita_id END,
    supplier_id = nullif(p_dati->>'supplier_id', '')::uuid,
    order_id = nullif(p_dati->>'order_id', '')::uuid,
    invoice_id = v_fattura,
    notes = CASE WHEN p_dati ? 'notes' THEN nullif(p_dati->>'notes', '') ELSE notes END,
    attachment_url = CASE WHEN p_dati ? 'attachment_url' THEN nullif(p_dati->>'attachment_url', '') ELSE attachment_url END,
    attachment_name = CASE WHEN p_dati ? 'attachment_name' THEN nullif(p_dati->>'attachment_name', '') ELSE attachment_name END,
    updated_at = now()
  WHERE id = p.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'Non hai il permesso di modificare questa registrazione.' USING ERRCODE = '42501'; END IF;

  -- Il pagamento della fattura segue la registrazione.
  IF v_pag.id IS NOT NULL AND (v_fattura IS NULL OR v_pag.invoice_id <> v_fattura) THEN
    DELETE FROM public.invoice_payments WHERE id = v_pag.id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN RAISE EXCEPTION 'Non hai il permesso di cambiare l''incasso della fattura.' USING ERRCODE = '42501'; END IF;
    v_esito := CASE WHEN v_fattura IS NULL THEN 'fattura_tolta' ELSE 'fattura_cambiata' END;
    v_pag.id := NULL;
  END IF;
  IF v_fattura IS NOT NULL THEN
    IF v_pag.id IS NOT NULL THEN
      UPDATE public.invoice_payments
         SET amount = v_importo, payment_date = v_data, payment_method = nullif(p_dati->>'payment_method', '')
       WHERE id = v_pag.id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN RAISE EXCEPTION 'Non hai il permesso di cambiare l''incasso della fattura.' USING ERRCODE = '42501'; END IF;
    ELSE
      INSERT INTO public.invoice_payments (invoice_id, company_id, amount, payment_date, payment_method, reference, notes, created_by)
      VALUES (v_fattura, p.company_id, v_importo, v_data, nullif(p_dati->>'payment_method', ''), 'prima_nota:' || p.id,
              'Incasso registrato dalla Prima nota', auth.uid());
      IF v_esito = 'modificata' THEN v_esito := 'fattura_collegata'; END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('esito', v_esito, 'invoice_id', v_fattura, 'invoice_id_prima', v_pag.invoice_id);
END $function$;
REVOKE ALL ON FUNCTION prima_nota_modifica(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION prima_nota_modifica(uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION prima_nota_modifica(uuid,jsonb) TO service_role;

-- private.prima_nota_allinea_incasso(uuid,boolean); pg_get_functiondef MD5 a11b0b532c0dd70c8957f6235bcc6ec2
CREATE OR REPLACE FUNCTION private.prima_nota_allinea_incasso(p_pagamento uuid, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE p public.invoice_payments; i public.invoices; v_pn uuid; v_n integer; v_rec uuid; v_direzione text; v_somma numeric;
BEGIN
  SELECT * INTO p FROM public.invoice_payments WHERE id=p_pagamento;
  IF NOT FOUND THEN RETURN jsonb_build_object('esito','non_presente'); END IF;
  SELECT * INTO i FROM public.invoices WHERE id=p.invoice_id AND company_id=p.company_id;
  IF NOT FOUND OR i.deleted_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=i.id AND company_id=p.company_id) THEN
    RETURN jsonb_build_object('esito','altra_fonte');
  END IF;
  IF NOT p_anteprima THEN
    SELECT * INTO p FROM public.invoice_payments WHERE id=p_pagamento FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN jsonb_build_object('esito','in_aggiornamento','id',p_pagamento); END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p.company_id::text,2810));
  END IF;
  IF coalesce(p.amount,0)=0 THEN RETURN jsonb_build_object('esito','altra_fonte'); END IF;
  IF p.payment_date IS NULL THEN RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Data effettiva del pagamento non disponibile'); END IF;
  IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE company_id=p.company_id AND invoice_payment_id=p.id) THEN
    RETURN jsonb_build_object('esito','allineato');
  END IF;
  IF p.reference LIKE 'prima_nota:%' THEN
    -- quote di un incasso cumulativo: stesso riferimento, data e totale di cassa
    IF EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=p.company_id AND n.id::text=substring(p.reference FROM 12)
        AND n.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries r WHERE r.company_id=n.company_id AND r.reversal_of=n.id)
        AND abs((CASE WHEN n.direction='entrata' THEN n.amount ELSE -n.amount END)-
          (SELECT sum(CASE WHEN q.amount<0 OR d.document_type IN('credit_note','TD04','TD08') THEN -abs(q.amount) ELSE abs(q.amount) END)
             FROM public.invoice_payments q JOIN public.invoices d ON d.id=q.invoice_id AND d.company_id=q.company_id
            WHERE q.company_id=p.company_id AND q.reference=p.reference))<0.005
        AND NOT EXISTS(SELECT 1 FROM public.invoice_payments q WHERE q.company_id=p.company_id AND q.reference=p.reference
          AND (q.payment_date IS NULL OR q.payment_date<>n.entry_date))) THEN
      RETURN jsonb_build_object('esito','allineato','id',p.id);
    END IF;
    IF EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=p.company_id AND n.id::text=substring(p.reference FROM 12)
              AND n.invoice_id=p.invoice_id AND abs(n.amount-abs(p.amount))<0.005) THEN RETURN jsonb_build_object('esito','allineato'); END IF;
    RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Il pagamento indica una prima nota non più corrispondente');
  END IF;
  IF p.reference LIKE 'recon:%' THEN
    SELECT transaction_id INTO v_rec FROM public.bank_reconciliations WHERE company_id=p.company_id AND id::text=substring(p.reference FROM 7) AND unmatched_at IS NULL;
    IF v_rec IS NULL THEN RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Riconciliazione del pagamento non più attiva'); END IF;
    RETURN private.prima_nota_allinea_banca(v_rec,p_anteprima)||jsonb_build_object('origine','banca');
  END IF;
  v_direzione:=CASE WHEN p.amount<0 OR i.document_type IN('credit_note','TD04','TD08') THEN 'uscita' ELSE 'entrata' END;
  SELECT count(*),min(n.id::text)::uuid INTO v_n,v_pn FROM public.prima_nota_entries n
    WHERE n.company_id=p.company_id AND n.invoice_id=p.invoice_id AND n.invoice_payment_id IS NULL
      AND n.direction=v_direzione AND n.entry_date=p.payment_date AND abs(n.amount-abs(p.amount))<0.005
      AND n.reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries x WHERE x.reversal_of=n.id AND x.company_id=p.company_id);
  IF v_n=1 THEN
    -- Una corrispondenza di data/importo non identifica una rata se ne esistono
    -- altre uguali: in quel caso serve il riferimento esplicito.
    IF (SELECT count(*) FROM public.invoice_payments x WHERE x.invoice_id=p.invoice_id AND x.company_id=p.company_id
         AND x.payment_date=p.payment_date AND x.amount=p.amount)>1 THEN
      RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Più pagamenti con la stessa data e lo stesso importo');
    END IF;
    IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=v_pn AND bank_transaction_id IS NOT NULL) THEN
      RETURN jsonb_build_object('esito','allineato','id',p.id);
    END IF;
    IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=v_pn AND cost_id IS NULL AND documento_fiscale_id IS NULL) THEN
      IF NOT p_anteprima THEN
        UPDATE public.prima_nota_entries SET invoice_payment_id=p.id,is_auto=true,auto_source='invoice_payment' WHERE id=v_pn;
      END IF;
      RETURN jsonb_build_object('esito','collegabile','id',p.id,'prima_nota_id',v_pn);
    END IF;
    RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','La prima nota corrispondente ha un’altra fonte da verificare');
  ELSIF v_n>1 THEN RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Più registrazioni di prima nota corrispondono al pagamento'); END IF;
  IF EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=p.company_id AND NOT n.is_auto
      AND n.invoice_id IS NULL AND n.documento_fiscale_id IS NULL AND n.cost_id IS NULL AND n.reversal_of IS NULL
      AND n.direction=v_direzione AND abs(n.amount-abs(p.amount))<0.005 AND (abs(n.entry_date-p.payment_date)<=3 OR (abs(n.entry_date-p.payment_date)<=31
        AND strip(to_tsvector('simple',n.description))=strip(to_tsvector('simple',i.client_company_name))))
      AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries r WHERE r.company_id=n.company_id AND r.reversal_of=n.id)) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Pagamento possibile già nella prima nota manuale: verifica il collegamento');
  END IF;
  IF EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p.company_id AND r.unmatched_at IS NULL
        AND (r.invoice_id=p.invoice_id OR to_jsonb(r)->'payment_source'->>'invoice_id'=p.invoice_id::text
          OR to_jsonb(r)->'payment_source'->>'payment_id'=p.id::text)) THEN
    RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','La fattura ha una riconciliazione bancaria: verifica quote e date prima di aggiungere un incasso');
  END IF;
  IF EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=p.company_id AND NOT n.is_auto
        AND to_jsonb(n)->>'reconciliation_method'='imported' AND n.invoice_payment_id IS NULL
        AND n.reversal_of IS NULL AND n.direction=v_direzione AND abs(n.amount-abs(p.amount))<0.005
        AND abs(n.entry_date-p.payment_date)<=31 AND nullif(btrim(i.client_company_name),'') IS NOT NULL
        AND strip(to_tsvector('simple',n.description))=strip(to_tsvector('simple',i.client_company_name))
        AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries r WHERE r.company_id=n.company_id AND r.reversal_of=n.id)) THEN
      RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Incasso importato per la stessa controparte e importo: confronta le fatture e le date prima di aggiungere un movimento');
    END IF;
  SELECT coalesce(sum(n.amount),0) INTO v_somma FROM public.prima_nota_entries n WHERE n.company_id=p.company_id AND n.invoice_id=p.invoice_id
    AND n.auto_source='invoice' AND n.reversal_of IS NULL;
  IF v_somma>0 THEN
    IF abs(v_somma-(SELECT coalesce(sum(abs(x.amount)),0) FROM public.invoice_payments x WHERE x.company_id=p.company_id AND x.invoice_id=p.invoice_id))<0.005 THEN
      RETURN jsonb_build_object('esito','allineato');
    END IF;
    RETURN jsonb_build_object('esito','da_verificare','id',p.id,'motivo','Incasso storico riepilogativo da confrontare con le singole rate');
  END IF;
  IF NOT p_anteprima THEN
    INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,
      invoice_id,invoice_payment_id,account_label,is_auto,auto_source,created_by,reference_number)
    VALUES(p.company_id,v_direzione,CASE WHEN v_direzione='entrata' THEN 'incasso' ELSE 'altro' END,
      left((CASE WHEN v_direzione='entrata' THEN 'Incasso fattura ' ELSE 'Rimborso nota di credito ' END)||coalesce(i.invoice_number,'')
        ||coalesce(' · '||nullif(i.client_company_name,''),''),255),abs(p.amount),p.payment_date,p.payment_method,
      p.invoice_id,p.id,CASE WHEN p.payment_method IN('contanti','cash','MP01') THEN 'cassa' ELSE 'banca' END,true,'invoice_payment',p.created_by,p.reference);
  END IF;
  RETURN jsonb_build_object('esito','inseribile','id',p.id);
END $function$;
REVOKE ALL ON FUNCTION private.prima_nota_allinea_incasso(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- private.prima_nota_conto_stessa_azienda(); pg_get_functiondef MD5 55ac7d3b321220186e733b0f35ae5637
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
REVOKE ALL ON FUNCTION private.prima_nota_conto_stessa_azienda() FROM PUBLIC,anon,authenticated,service_role;

-- private.prima_nota_pagamento_stessa_azienda(); pg_get_functiondef MD5 169f7c76550027e1b6e3016c6b5321e0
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
REVOKE ALL ON FUNCTION private.prima_nota_pagamento_stessa_azienda() FROM PUBLIC,anon,authenticated,service_role;

-- private.prima_nota_ponte_pagamento(); pg_get_functiondef MD5 0eb8d643eaaab7438a8a94cb12505edf
CREATE OR REPLACE FUNCTION private.prima_nota_ponte_pagamento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE i public.invoices;
BEGIN
  IF TG_OP='DELETE' THEN
    DELETE FROM public.prima_nota_entries WHERE company_id=OLD.company_id AND invoice_payment_id=OLD.id AND auto_source='invoice_payment';
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    SELECT * INTO i FROM public.invoices WHERE id=NEW.invoice_id AND company_id=NEW.company_id;
    IF FOUND AND i.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=i.id AND company_id=i.company_id) AND NEW.amount<>0 THEN
      UPDATE public.prima_nota_entries SET invoice_id=NEW.invoice_id,amount=abs(NEW.amount),entry_date=NEW.payment_date,
        payment_method=NEW.payment_method,reference_number=NEW.reference,
        direction=CASE WHEN NEW.amount<0 OR i.document_type IN('credit_note','TD04','TD08') THEN 'uscita' ELSE 'entrata' END
        WHERE company_id=NEW.company_id AND invoice_payment_id=NEW.id AND auto_source='invoice_payment';
      IF FOUND THEN RETURN NEW; END IF;
    ELSE
      DELETE FROM public.prima_nota_entries WHERE company_id=OLD.company_id AND invoice_payment_id=OLD.id AND auto_source='invoice_payment';
    END IF;
  END IF;
  PERFORM private.prima_nota_allinea_incasso(NEW.id,false);
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION private.prima_nota_ponte_pagamento() FROM PUBLIC,anon,authenticated,service_role;

-- private.prima_nota_richiesta_non_cancellata(); pg_get_functiondef MD5 59b60d4ae9ed6307cb5cef38c7bdca9a
CREATE OR REPLACE FUNCTION private.prima_nota_richiesta_non_cancellata()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.payment_request_id is not null and exists(select 1 from public.prima_nota_cancellazioni c
      where c.company_id=new.company_id and c.payment_request_id=new.payment_request_id) then
    raise exception 'Questa richiesta di pagamento è stata eliminata. Avvia una nuova registrazione.' using errcode='P0001';
  end if;
  return new;
end;
$function$;
REVOKE ALL ON FUNCTION private.prima_nota_richiesta_non_cancellata() FROM PUBLIC,anon,authenticated,service_role;

-- puo_incassare_fatture(uuid); pg_get_functiondef MD5 10e99845ae00ce72af734633dd5e6dc0
CREATE OR REPLACE FUNCTION public.puo_incassare_fatture(_company_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    auth.uid() is not null
    and _company_id is not null
    and not public.utente_bloccato()
    and not public.utente_e_cliente_esterno()
    and (
      public.has_role(auth.uid(), 'super_admin'::public.app_role)
      or public.user_can_write_accountant_company(_company_id)
      or _company_id = any (public.aziende_con_uno_dei_permessi(array[
           'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments']))
    ),
    false);
$function$;
REVOKE ALL ON FUNCTION puo_incassare_fatture(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION puo_incassare_fatture(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION puo_incassare_fatture(uuid) TO service_role;

-- trg_update_paid_amount(); pg_get_functiondef MD5 b64ca2b0c31772baf1ca6adf988c70a0
CREATE OR REPLACE FUNCTION public.trg_update_paid_amount()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_invoice_id UUID;
BEGIN
  v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);

  -- Fattura importata: il pagato è quello del gestionale esterno.
  IF EXISTS (SELECT 1 FROM invoices WHERE id = v_invoice_id AND external_provider IS NOT NULL) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  UPDATE invoices SET
    paid_amount = COALESCE(
      (SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = v_invoice_id), 0
    ),
    status = CASE
      WHEN COALESCE(
        (SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = v_invoice_id), 0
      ) >= total THEN 'paid'
      ELSE status
    END,
    updated_at = NOW()
  WHERE id = v_invoice_id;
  RETURN COALESCE(NEW, OLD);
END;
$function$;
REVOKE ALL ON FUNCTION trg_update_paid_amount() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION trg_update_paid_amount() TO service_role;
