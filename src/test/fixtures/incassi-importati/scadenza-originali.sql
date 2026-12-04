CREATE OR REPLACE FUNCTION public.mark_scadenza_paid_con_richiesta(p_scadenza_id uuid,p_amount numeric,p_payment_method text DEFAULT 'bonifico',p_payment_date date DEFAULT CURRENT_DATE,p_notes text DEFAULT NULL,p_account_label text DEFAULT 'banca',p_request uuid DEFAULT NULL) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $function$
DECLARE
  v_scadenza RECORD;
  v_remaining NUMERIC;
  v_new_paid NUMERIC;
  v_new_status TEXT;
  v_pn_id UUID;
  v_direction TEXT;
  v_category TEXT;
  v_payload jsonb;
  v_cost_total numeric;
  v_cost_paid numeric;
  v_previous public.prima_nota_entries;
BEGIN
  SELECT * INTO v_scadenza FROM scadenze WHERE id = p_scadenza_id;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'Scadenza non trovata');
  END IF;

  -- SICUREZZA (P0): la funzione è SECURITY DEFINER (bypassa RLS). Senza questo
  -- assert un utente di un'altra azienda (o anon con la key pubblica) poteva
  -- marcare pagata una scadenza altrui creando prima nota nella cassa altrui.
  IF coalesce(auth.jwt()->>'role','')<>'service_role' THEN PERFORM public.assert_company_access(v_scadenza.company_id); END IF;
  IF auth.uid() IS NOT NULL AND NOT public.puo_gestire_scadenze(v_scadenza.company_id) THEN
    RAISE EXCEPTION 'Non hai il permesso di registrare pagamenti.' USING ERRCODE = '42501';
  END IF;

  if coalesce(auth.jwt()->>'role','')<>'service_role' and (public.utente_sola_lettura(v_scadenza.company_id) or auth.uid() is null) then raise exception 'Pagamento non autorizzato' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_scadenza.company_id::text,2810));
  select * into v_scadenza from public.scadenze where id=p_scadenza_id for update;
  if p_request is null or p_amount is null or p_amount<=0 or p_amount>9999999999.99 or p_amount<>round(p_amount,2)
  or p_payment_date is null or p_payment_date>current_date then raise exception 'Dati pagamento non validi'; end if;
  v_payload:=jsonb_build_object('scadenza',p_scadenza_id,'importo',p_amount,'data',p_payment_date,'metodo',p_payment_method,'notes',p_notes,'conto',p_account_label);
  select * into v_previous from public.prima_nota_entries where company_id=v_scadenza.company_id and payment_request_id=p_request;
  if v_previous.id is not null then
   if v_previous.payment_payload is distinct from v_payload then raise exception 'Richiesta già usata con dati diversi'; end if;
   return json_build_object('success',true,'gia_registrato',true,'prima_nota_entry_id',v_previous.id);
  end if;
  if v_scadenza.status='annullata' then raise exception 'Scadenza annullata'; end if;
  if v_scadenza.cost_id is not null then
   perform public.spesa_pagamento_autorizza(v_scadenza.company_id);
   perform 1 from public.company_costs where id=v_scadenza.cost_id and company_id=v_scadenza.company_id for update;
   if not found then raise exception 'Costo non appartenente alla scadenza'; end if;
   v_cost_total:=public.spesa_pagamento_totale(v_scadenza.cost_id);
   select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0) into v_cost_paid from public.prima_nota_entries p
    where p.company_id=v_scadenza.company_id and (p.cost_id=v_scadenza.cost_id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=v_scadenza.cost_id));
   if exists(select 1 from public.company_costs where id=v_scadenza.cost_id and is_paid and v_cost_paid=0) then raise exception 'Pagamento storico da riconciliare'; end if;
   if v_cost_total is null or v_cost_paid+p_amount>v_cost_total then raise exception 'Importo superiore al residuo del costo'; end if;
  end if;

  -- La scadenza di una fattura emessa si incassa dalla fattura: così l'incasso entra una volta sola
  -- (movimento, prima nota, rata).
  IF coalesce(v_scadenza.notes, '') LIKE '%[DOC:%' THEN
    RETURN json_build_object('error', 'Questa scadenza è di una fattura: registra l''incasso dalla fattura.');
  END IF;

  v_remaining := v_scadenza.amount - v_scadenza.paid_amount;
  IF p_amount <= 0 OR p_amount > v_remaining THEN
    RETURN json_build_object('error', 'Importo non valido. Residuo: ' || v_remaining);
  END IF;

  v_new_paid := v_scadenza.paid_amount + p_amount;
  IF v_new_paid >= v_scadenza.amount THEN
    v_new_status := 'pagata';
  ELSE
    v_new_status := 'parziale';
  END IF;

  IF v_scadenza.direction = 'entrata' THEN
    v_direction := 'entrata';
    v_category := 'incasso';
  ELSE
    v_direction := 'uscita';
    v_category := CASE v_scadenza.tipo
      WHEN 'pagamento_fornitore' THEN 'fornitore'
      WHEN 'costo_aziendale' THEN 'costo'
      WHEN 'scadenza_fiscale' THEN 'fiscale'
      ELSE 'altro'
    END;
  END IF;

  INSERT INTO prima_nota_entries (
    company_id, direction, category, description, amount, entry_date,
    payment_method, supplier_id, invoice_id, order_id, scadenza_id,
    order_item_id, account_label, is_auto, auto_source, notes, created_by, cost_id, payment_request_id, payment_payload
  ) VALUES (
    v_scadenza.company_id, v_direction, v_category,
    'Pagamento: ' || v_scadenza.description,
    p_amount, p_payment_date, p_payment_method,
    v_scadenza.supplier_id, v_scadenza.invoice_id, v_scadenza.order_id,
    p_scadenza_id, v_scadenza.order_item_id, p_account_label,
    true, 'scadenzario', p_notes,
    (SELECT auth.uid()), v_scadenza.cost_id, p_request, v_payload
  )
  RETURNING id INTO v_pn_id;

  UPDATE scadenze SET
    paid_amount = v_new_paid,
    status = v_new_status,
    paid_date = p_payment_date,
    payment_method = p_payment_method,
    prima_nota_entry_id = v_pn_id,
    updated_at = NOW()
  WHERE id = p_scadenza_id;

  if v_scadenza.cost_id is not null then
   update public.company_costs set is_paid=(v_cost_paid+p_amount>=v_cost_total),paid_date=case when v_cost_paid+p_amount>=v_cost_total then p_payment_date else null end where id=v_scadenza.cost_id and company_id=v_scadenza.company_id;
  end if;
  IF v_scadenza.invoice_id IS NOT NULL AND v_scadenza.direction = 'entrata' THEN
    UPDATE invoices SET
      paid_amount = COALESCE(paid_amount, 0) + p_amount,
      payment_date = p_payment_date,
      status = CASE WHEN status NOT IN ('cancelled', 'credited') AND COALESCE(paid_amount, 0) + p_amount >= total - 0.01 THEN 'paid' ELSE status END,
      updated_at = now()
    WHERE id = v_scadenza.invoice_id AND external_provider = 'xml_import';
  END IF;

  RETURN json_build_object(
    'success', true,
    'new_status', v_new_status,
    'paid_amount', v_new_paid,
    'prima_nota_entry_id', v_pn_id
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.annulla_incasso_scadenza_esegui(p_scadenza_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $function$
declare
  s public.scadenze%rowtype;
  v_movimenti uuid[];
  v_importo numeric;
  v_pagato numeric;
  v_totale numeric;
begin
  select * into s from public.scadenze where id = p_scadenza_id;
  if not found then
    raise exception 'Scadenza non trovata' using errcode = 'P0002';
  end if;

  -- Stesso lucchetto di mark_scadenza_paid_con_richiesta: un pagamento e il suo annullo in fila.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(s.company_id::text, 2810));
  select * into s from public.scadenze where id = p_scadenza_id for update;

  if s.direction <> 'entrata' or s.cost_id is not null then
    raise exception 'Qui si annullano solo gli incassi dei clienti.' using errcode = '23514';
  end if;
  if coalesce(s.notes, '') like '%[DOC:%' then
    raise exception 'Questa scadenza è di una fattura: annulla l''incasso dalla fattura.' using errcode = '23514';
  end if;
  if s.status not in ('pagata', 'parziale') or s.prima_nota_entry_id is null then
    raise exception 'Su questa scadenza non c''è un incasso da annullare.' using errcode = '23514';
  end if;

  -- Una fattura chiusa non ha più niente da incassare: la scadenza riaperta sarebbe un credito finto.
  if s.invoice_id is not null and exists (
       select 1 from public.invoices i
        where i.id = s.invoice_id
          and (i.deleted_at is not null or i.status in ('cancelled', 'credited', 'draft'))) then
    raise exception 'Questa fattura è eliminata, annullata o stornata: l''incasso non si riapre da qui.' using errcode = '23514';
  end if;

  select array_agg(p.id), coalesce(sum(p.amount), 0) into v_movimenti, v_importo
    from public.prima_nota_entries p
   where p.scadenza_id = s.id and p.company_id = s.company_id
     and p.is_auto and p.auto_source = 'scadenzario';
  if v_movimenti is null or not (s.prima_nota_entry_id = any (v_movimenti)) then
    raise exception 'Questo incasso non è stato registrato dallo scadenzario.' using errcode = '23514';
  end if;
  -- Il pagato deve venire tutto da questi movimenti: azzerarlo cancellerebbe anche il resto.
  if abs(coalesce(s.paid_amount, 0) - v_importo) > 0.01 then
    raise exception 'Il pagato della scadenza (% €) non corrisponde ai movimenti di prima nota (% €): va controllata a mano.',
      s.paid_amount, v_importo using errcode = '23514';
  end if;

  if exists (select 1 from public.prima_nota_entries p
              where p.id = any (v_movimenti) and p.bank_transaction_id is not null)
     or exists (select 1 from public.bank_transactions t
                 where t.company_id = s.company_id and t.linked_scadenza_id = s.id)
     or exists (select 1 from public.bank_reconciliations r
                 where r.scadenza_id = s.id and r.unmatched_at is null)
     or (s.invoice_id is not null and exists (
           select 1 from public.bank_transactions t
             join public.order_installments r on r.id = t.linked_installment_id
            where t.company_id = s.company_id and r.invoice_id = s.invoice_id)) then
    raise exception 'Un bonifico è agganciato a questo incasso: sgancialo prima dalla Tesoreria.' using errcode = '23514';
  end if;
  if exists (select 1 from public.prima_nota_entries p where p.reversal_of = any (v_movimenti)) then
    raise exception 'Questo incasso ha già uno storno in prima nota: va controllato a mano.' using errcode = '23514';
  end if;

  -- Prima la scadenza, poi la fattura: il trigger della fattura riapre le rate senza prima nota
  -- per la differenza tra il pagato delle scadenze e quello della fattura, che così torna a zero.
  update public.scadenze
     set paid_amount = 0,
         status = 'da_pagare',
         paid_date = null,
         prima_nota_entry_id = null,
         updated_at = now()
   where id = s.id;

  delete from public.prima_nota_entries where id = any (v_movimenti);

  -- Come mark_scadenza_paid_con_richiesta: solo le fatture da XML seguono lo scadenzario.
  if s.invoice_id is not null then
    update public.invoices
       set paid_amount = greatest(0, coalesce(paid_amount, 0) - v_importo),
           payment_date = case when coalesce(paid_amount, 0) - v_importo > 0.01 then payment_date end,
           status = case when status = 'paid' and coalesce(paid_amount, 0) - v_importo < coalesce(total, 0) - 0.01
                         then 'issued' else status end,
           updated_at = now()
     where id = s.invoice_id and company_id = s.company_id and external_provider = 'xml_import'
     returning paid_amount, total into v_pagato, v_totale;

    -- Anche qui e non solo nel trigger della fattura, che ingoia gli errori.
    if found and coalesce(v_pagato, 0) < coalesce(v_totale, 0) - 0.01 then
      update public.order_installments
         set is_paid = false, paid_date = null
       where invoice_id = s.invoice_id and is_paid;
    end if;
  end if;

  return jsonb_build_object('scadenza_id', s.id, 'importo', v_importo, 'movimenti_tolti', cardinality(v_movimenti));
end;
$function$;

CREATE OR REPLACE FUNCTION public.annulla_pagamento_importata(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  p record;
  v_rec uuid;
  v_tx uuid;
BEGIN
  SELECT ip.id, ip.invoice_id, ip.company_id, ip.amount, ip.reference, i.external_provider
    INTO p
    FROM public.invoice_payments ip
    JOIN public.invoices i ON i.id = ip.invoice_id
   WHERE ip.id = p_payment_id
   FOR UPDATE OF ip;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pagamento non trovato' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND (
       public.user_can_access_company(p.company_id) IS NOT TRUE
       OR NOT public.puo_incassare_fatture(p.company_id)) THEN
    RAISE EXCEPTION 'Non hai il permesso di annullare incassi.' USING ERRCODE = '42501';
  END IF;

  -- Veniva da un bonifico: la riconciliazione si chiude e il bonifico torna libero.
  IF p.reference LIKE 'recon:%' THEN
    UPDATE public.bank_reconciliations
       SET unmatched_at = now(), unmatch_reason = 'Incasso annullato dalla fattura'
     WHERE id::text = substr(p.reference, 7) AND unmatched_at IS NULL
    RETURNING id, transaction_id INTO v_rec, v_tx;
    IF v_tx IS NOT NULL THEN
      UPDATE public.bank_transactions
         SET linked_invoice_id = NULL, reconciliation_status = 'pending', reconciled_at = NULL
       WHERE id = v_tx AND linked_invoice_id = p.invoice_id;
    END IF;
  END IF;

  DELETE FROM public.invoice_payments WHERE id = p.id;

  RETURN jsonb_build_object(
    'invoice_id', p.invoice_id,
    'importo', p.amount,
    'esterna', p.external_provider IS NOT NULL,
    'provider', p.external_provider,
    'bonifico_liberato', v_tx
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.annulla_pagamento_importata(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.annulla_pagamento_importata(uuid) TO authenticated, service_role;
