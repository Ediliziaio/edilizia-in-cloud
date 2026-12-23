-- Le funzioni di pagamento com'erano in produzione il 23/12/2026, prima di 20300117131500_pagamenti_oggi_in_italia:
-- testo preso da pg_get_functiondef, non dalle vecchie migrazioni. Serve a pagamentiOggiInItalia.test.ts e non va aggiornato.
-- Dietro gli involucri commerciali il numero delle copie cambia da un database all'altro; qui sono 1 (scadenza),
-- 2 (SAL della ditta), 3 (saldo di una fattura ricevuta), 4 (esito di un assegno).

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1(p_scadenza_id uuid, p_amount numeric, p_payment_method text DEFAULT 'bonifico'::text, p_payment_date date DEFAULT CURRENT_DATE, p_notes text DEFAULT NULL::text, p_account_label text DEFAULT 'banca'::text, p_request uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
 IF EXISTS(SELECT 1 FROM public.scadenze s JOIN public.invoices i ON i.id=s.invoice_id WHERE s.id=$1 AND i.external_provider IS NOT NULL)THEN RAISE EXCEPTION 'Usa il comando canonico della fattura importata'USING ERRCODE='42501';END IF;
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
$function$
;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_2(p_sal uuid, p_richiesta uuid, p_importo numeric, p_data date, p_metodo text DEFAULT 'bonifico'::text, p_riferimento text DEFAULT NULL::text, p_costo uuid DEFAULT NULL::uuid, p_esistente uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.sal_subappaltatori; pn public.prima_nota_entries; pagato numeric; usato numeric; costo uuid; num integer; idpn uuid; r jsonb; v_payload jsonb;
begin
 select * into s from public.sal_subappaltatori where id=p_sal;
 if s.id is null then raise exception 'SAL non disponibile'; end if;
 perform public.spesa_pagamento_autorizza(s.company_id);
 if not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',s.company_id),false)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',s.company_id),false) then raise exception 'Gestione SAL non autorizzata' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(s.company_id::text,2810));
 select * into s from public.sal_subappaltatori where id=p_sal for update;
 if p_richiesta is null or p_importo is null or p_importo<=0 or p_importo>9999999999.99 or p_importo<>round(p_importo,2)
 or p_data is null or p_data>current_date or length(coalesce(p_riferimento,''))>500 then raise exception 'Dati pagamento non validi'; end if;
 v_payload:=jsonb_build_object('sal',p_sal,'importo',p_importo,'data',p_data,'metodo',p_metodo,'riferimento',p_riferimento,'costo',p_costo,'esistente',p_esistente);
 select p.* into pn from public.sal_sub_pagamenti q join public.prima_nota_entries p on p.id=q.prima_nota_id where q.company_id=s.company_id and q.request_id=p_richiesta;
 if pn.id is not null then
  if not exists(select 1 from public.sal_sub_pagamenti where company_id=s.company_id and request_id=p_richiesta and sal_id=s.id and payload=v_payload) then raise exception 'Richiesta già usata con dati diversi'; end if;
  return jsonb_build_object('prima_nota_id',pn.id,'gia_registrato',true);
 end if;
 if s.stato not in ('verificato','pagato') then raise exception 'Approva il SAL prima di registrare il pagamento'; end if;
 if s.stato='pagato' and s.pagato_registrato is null then raise exception 'Pagamento SAL storico da riconciliare'; end if;
 select coalesce(sum(q.importo),0) into pagato from public.sal_sub_pagamenti q where q.sal_id=s.id;
 if pagato+p_importo>s.importo_netto then raise exception 'Importo superiore al residuo SAL'; end if;
 select count(distinct f.company_cost_id),min(f.company_cost_id::text)::uuid into num,costo from public.fatture_ricevute f
 where f.company_id=s.company_id and f.contratto_subappalto_id=s.contratto_id and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata');
 if p_costo is not null then
  if not exists(select 1 from public.fatture_ricevute where company_id=s.company_id and contratto_subappalto_id=s.contratto_id and company_cost_id=p_costo) then raise exception 'Fattura non appartenente al contratto'; end if;
  costo:=p_costo;
 elsif num>1 and p_esistente is null then raise exception 'Più fatture presenti: seleziona il costo della fattura da pagare'; end if;
 if p_esistente is not null then
  select * into pn from public.prima_nota_entries where id=p_esistente and company_id=s.company_id and direction='uscita' for update;
  if pn.id is null or exists(select 1 from public.prima_nota_entries where reversal_of=pn.id)
   or not (exists(select 1 from public.fatture_ricevute where company_id=s.company_id and contratto_subappalto_id=s.contratto_id and company_cost_id=pn.cost_id)
    or exists(select 1 from public.sal_subappaltatori a where a.id=pn.sal_sub_id and a.contratto_id=s.contratto_id and a.company_id=s.company_id)) then raise exception 'Pagamento non appartenente al contratto'; end if;
  select coalesce(sum(importo),0) into usato from public.sal_sub_pagamenti where prima_nota_id=pn.id;
  if usato+p_importo>pn.amount then raise exception 'Pagamento già interamente attribuito'; end if;
  idpn:=pn.id;
 elsif costo is not null then
  r:=public.registra_pagamento_costo(costo,p_richiesta,p_importo,p_data,p_metodo,p_riferimento);
  idpn:=(r->>'prima_nota_id')::uuid;
  if idpn is null then raise exception 'Fattura già pagata: collega il pagamento esistente'; end if;
 else
  if exists(select 1 from public.fatture_ricevute where company_id=s.company_id and contratto_subappalto_id=s.contratto_id) then raise exception 'Contabilizza o riconcilia le fatture del contratto prima del pagamento'; end if;
  insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,reference_number,order_id,sal_sub_id,is_auto,auto_source,created_by,payment_request_id,payment_payload)
  values(s.company_id,'uscita','subappalto','Pagamento SAL n. '||s.numero_sal,p_importo,p_data,p_metodo,p_riferimento,s.order_id,s.id,true,'sal_sub_payment',auth.uid(),p_richiesta,v_payload) returning id into idpn;
 end if;
 insert into public.sal_sub_pagamenti(company_id,sal_id,prima_nota_id,importo,request_id,payload) values(s.company_id,s.id,idpn,p_importo,p_richiesta,v_payload);
 update public.sal_subappaltatori set pagato_registrato=pagato+p_importo,stato=case when pagato+p_importo>=importo_netto then 'pagato' else 'verificato' end,
 data_pagamento=p_data,payment_method=p_metodo,payment_reference=p_riferimento where id=s.id;
 return jsonb_build_object('prima_nota_id',idpn,'pagato',pagato+p_importo,'residuo',s.importo_netto-pagato-p_importo);
end $function$
;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_3(p_id uuid, p_richiesta uuid, p_data date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  f public.fatture_ricevute := private.blocca_saldo_rapido_ricevuta(p_id);
  prova private.saldi_rapidi_fatture_ricevute;
  giorno date := coalesce(p_data, (now() at time zone 'Europe/Rome')::date);
  esito jsonb;
  movimento uuid;
  importo_movimento numeric;
  rate_toccate jsonb := '[]'::jsonb;
  scadenze_precedenti jsonb := '[]'::jsonb;
  istante timestamptz := clock_timestamp();
  segnale text := current_setting('rate_fornitori.da_rata', true);
begin
  if p_richiesta is null or giorno > (now() at time zone 'Europe/Rome')::date or giorno < date '2000-01-01' then
    raise exception 'Data o identificativo del pagamento non validi.' using errcode = '22023';
  end if;
  if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
     or f.stato in ('annullata', 'scartata', 'rifiutata') then
    raise exception 'Questo documento non si può segnare pagato.' using errcode = '22023';
  end if;
  select * into prova from private.saldi_rapidi_fatture_ricevute where id = p_richiesta;
  if found then
    if (prova.company_id, prova.fattura_id) is distinct from (f.company_id, f.id)
       or (p_data is not null and prova.data_saldo is distinct from p_data) then
      raise exception 'Richiesta di pagamento non valida.' using errcode = '22023';
    end if;
    return jsonb_build_object('annullamento', case when prova.annullato_at is null and f.pagamento_segnato_at = prova.segnato_at then prova.id end,
      'data', f.pagata_il, 'gia_registrato', true);
  end if;
  if f.pagata_il is not null then
    return jsonb_build_object('annullamento', null, 'data', f.pagata_il, 'gia_registrato', true);
  end if;
  if exists (select 1 from private.saldi_rapidi_fatture_ricevute s where s.fattura_id = f.id and s.annullato_at is null) then
    raise exception 'La fattura ha un saldo da verificare. Apri il pagamento di origine.' using errcode = 'PT409';
  end if;

  if f.company_cost_id is not null then
    perform public.spesa_pagamento_autorizza(f.company_id);
    if exists (select 1 from public.fatture_ricevute altra where altra.company_id = f.company_id
      and altra.company_cost_id = f.company_cost_id and altra.id <> f.id
      and altra.stato not in ('annullata', 'scartata', 'rifiutata')
      and not public.e_nota_credito_ricevuta(altra.tipo_documento)
      and not public.e_autofattura_ricevuta(altra.tipo_documento)) then
      raise exception 'Questa fattura condivide il costo con altri documenti. Usa il pagamento del costo o della rata.' using errcode = 'PT409';
    end if;

    select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into scadenze_precedenti from (
      select id, paid_amount, paid_date from public.scadenze
      where company_id = f.company_id and cost_id = f.company_cost_id and direction = 'uscita'
        and status <> 'annullata' and paid_amount > 0
      order by due_date, id for update
    ) s;

    -- Le scadenze seguono la prima nota. Le rate della fattura vengono aggiornate
    -- qui sotto, per conservarne la versione precisa e lasciare intatti gli acconti.
    perform set_config('rate_fornitori.da_rata', 'on', true);
    esito := public.registra_pagamento_costo(f.company_cost_id, p_richiesta, null, least(giorno, current_date),
      'bonifico', 'Segnata pagata dalla fattura ricevuta');
    perform set_config('rate_fornitori.da_rata', coalesce(segnale, ''), true);
    movimento := (esito->>'prima_nota_id')::uuid;
    if coalesce((esito->>'gia_registrato')::boolean, false) then
      return jsonb_build_object('annullamento', null, 'data', f.pagata_il, 'gia_registrato', true);
    end if;
    if movimento is null or (esito->>'residuo')::numeric is distinct from 0::numeric then
      raise exception 'Il saldo non è stato confermato.' using errcode = 'PT409';
    end if;

    select amount into importo_movimento from public.prima_nota_entries
     where id = movimento and company_id = f.company_id and payment_request_id = p_richiesta;
    if not found then
      raise exception 'Il movimento del saldo non è stato confermato.' using errcode = 'PT409';
    end if;
    perform private.conserva_date_scadenze_saldo_rapido(f.company_id, f.company_cost_id, scadenze_precedenti);

    with prima as materialized (
      select r.id, r.stato, r.pagata_il from public.rate_fornitori r
      where r.company_id = f.company_id and r.company_cost_id = f.company_cost_id
        and (r.fattura_ricevuta_id = f.id or r.fattura_ricevuta_id is null)
        and r.stato not in ('pagata', 'stornata')
      order by r.id for update
    ), dopo as (
      update public.rate_fornitori r set stato = 'pagata', pagata_il = giorno from prima p
      where r.id = p.id returning r.id, r.updated_at, p.stato, p.pagata_il
    )
    select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) into rate_toccate from dopo d;
  end if;

  update public.fatture_ricevute set pagata_il = giorno, pagamento_segnato_da = auth.uid(), pagamento_segnato_at = istante
  where id = f.id and company_id = f.company_id;
  insert into private.saldi_rapidi_fatture_ricevute(id, company_id, fattura_id, costo_id, movimento_id, importo_movimento,
    data_saldo, segnato_at, segnato_da, rate, scadenze_precedenti)
  values (p_richiesta, f.company_id, f.id, f.company_cost_id, movimento, importo_movimento, giorno, istante,
    auth.uid(), rate_toccate, scadenze_precedenti);
  return jsonb_build_object('annullamento', p_richiesta, 'data', giorno, 'gia_registrato', false);
end $function$
;

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_4(p_effetto uuid, p_esito text, p_data date, p_richiesta uuid, p_pn_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_e public.effetti_pagamento;
begin
  if p_esito not in ('pagato','insoluto','annullato') then raise exception 'Esito non valido'; end if;
  v_e := public.effetto_blocca(p_effetto);
  if v_e.stato <> 'in_attesa' then raise exception 'L''effetto è già chiuso (%)', v_e.stato; end if;
  if p_richiesta is null then raise exception 'Richiesta mancante'; end if;
  if p_esito = 'pagato' then
    if p_data is null or p_data > current_date then raise exception 'Data di pagamento non valida'; end if;
    -- La prima nota deve essere QUELLA della fonte dell'effetto (non una qualsiasi riga di pari importo),
    -- alla data dell'esito, e non già legata a un altro effetto.
    if p_pn_id is null or not exists (select 1 from public.prima_nota_entries p
        where p.id = p_pn_id
          and p.company_id = v_e.company_id
          and p.amount = v_e.importo
          and p.entry_date = p_data
          and (p.payment_request_id = p_richiesta or p.movimento_id is not null)
          and ((v_e.scadenza_id is not null and p.scadenza_id = v_e.scadenza_id)
            or (v_e.company_cost_id is not null and p.cost_id = v_e.company_cost_id)
            or (v_e.documento_id is not null and p.documento_fiscale_id = v_e.documento_id)))
       or exists (select 1 from public.effetti_pagamento x where x.prima_nota_entry_id = p_pn_id and x.id <> v_e.id) then
      raise exception 'Prima nota del pagamento non trovata per questo effetto'; end if;
  end if;
  update public.effetti_pagamento set stato = p_esito,
    data_esito = case when p_esito = 'pagato' then p_data else coalesce(p_data, current_date) end,
    richiesta_chiusura = p_richiesta,
    prima_nota_entry_id = case when p_esito = 'pagato' then p_pn_id end,
    chiuso_da = auth.uid(), chiuso_il = now(), updated_at = now()
  where id = p_effetto;
end $function$
;

CREATE OR REPLACE FUNCTION private.storna_pagamenti_costo_autorizzato(p_costo uuid, p_data date DEFAULT CURRENT_DATE)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.company_costs; movimento record; pagato numeric; scaduto numeric;
begin
  select * into c from public.company_costs where id = p_costo;
  if not found then raise exception 'Costo non disponibile' using errcode = '42501'; end if;
  perform public.spesa_pagamento_autorizza(c.company_id);
  if not private.puo_gestire_pagamenti_costi(c.company_id,true) then
    raise exception 'Non hai il permesso di gestire i pagamenti.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.company_id::text, 2810));
  select * into c from public.company_costs where id = p_costo and company_id = c.company_id for update;
  if not found then raise exception 'Costo non disponibile' using errcode = '42501'; end if;
  perform 1 from public.prima_nota_entries where cost_id = c.id and company_id = c.company_id order by id for update;
  if p_data is null or p_data > current_date then raise exception 'Data storno non valida'; end if;
  if exists (select 1 from public.prima_nota_entries p where p.cost_id = c.id and p.company_id = c.company_id
     and (p.bank_transaction_id is not null or p.sal_sub_id is not null or p.unita_movimento_id is not null
       or p.documento_fiscale_id is not null or p.movimento_id is not null))
    or exists (select 1 from public.sal_sub_pagamenti q join public.prima_nota_entries p on p.id = q.prima_nota_id where p.cost_id = c.id and p.company_id = c.company_id)
    or exists (select 1 from public.bank_reconciliations b join public.prima_nota_entries p on p.id = b.prima_nota_id where p.cost_id = c.id and p.company_id = c.company_id and b.unmatched_at is null)
    or exists (select 1 from public.unita_movimenti u join public.prima_nota_entries p on p.id = u.prima_nota_id or p.id = u.storno_prima_nota_id where p.cost_id = c.id and p.company_id = c.company_id)
    or exists (select 1 from private.saldi_rapidi_fatture_ricevute s join public.prima_nota_entries p on p.id = s.movimento_id where p.cost_id = c.id and p.company_id = c.company_id and s.annullato_at is null)
  then raise exception 'Pagamento collegato a banca, SAL, unità o saldo rapido: gestisci prima il collegamento di origine'; end if;
  if c.is_paid and not exists (select 1 from public.prima_nota_entries where cost_id = c.id and company_id = c.company_id) then
    raise exception 'Pagamento storico da verificare';
  end if;
  select coalesce(sum(case when p.direction = 'uscita' then p.amount else -p.amount end),0)
    into pagato from public.prima_nota_entries p where p.company_id = c.company_id and
      (p.cost_id = c.id or exists (select 1 from public.scadenze d where d.id = p.scadenza_id and d.cost_id = c.id and d.company_id = c.company_id));
  pagato := pagato + public.anticipi_compensati_costo(c.company_id,c.id,current_date);
  select coalesce(sum(paid_amount),0) into scaduto from public.scadenze
    where cost_id = c.id and company_id = c.company_id and direction = 'uscita' and status <> 'annullata';
  if scaduto > pagato + 0.01 then raise exception 'Pagamento storico da riconciliare prima dello storno'; end if;
  for movimento in select * from public.prima_nota_entries x where x.cost_id = c.id and x.company_id = c.company_id and x.direction = 'uscita'
    and not exists (select 1 from public.prima_nota_entries r where r.reversal_of = x.id) for update loop
    insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,cost_id,order_id,is_auto,auto_source,created_by,reversal_of)
      values(c.company_id,'entrata','storno','Storno pagamento: '||c.name,movimento.amount,p_data,c.id,c.order_id,true,'storno_pagamento',auth.uid(),movimento.id);
  end loop;
  perform public.spesa_pagamento_sincronizza(c.id);
end $function$
;

CREATE OR REPLACE FUNCTION public.storna_pagamenti_costo(p_costo uuid, p_data date DEFAULT CURRENT_DATE)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.storna_pagamenti_costo_autorizzato(p_costo,p_data)
$function$
;

CREATE OR REPLACE FUNCTION private.registra_pagamenti_costi_autorizzato(p_ids uuid[], p_data date DEFAULT CURRENT_DATE, p_storno boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cid uuid; azienda uuid;
begin
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 100 or array_position(p_ids,null) is not null then
    raise exception 'Seleziona da 1 a 100 costi';
  end if;
  select company_id into azienda from public.company_costs where id = any(p_ids) limit 1;
  if azienda is null or (select count(*) from public.company_costs where id = any(p_ids) and company_id = azienda)
      <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'Seleziona costi disponibili della stessa azienda';
  end if;
  perform public.spesa_pagamento_autorizza(azienda);
  if not private.puo_gestire_pagamenti_costi(azienda,true) then
    raise exception 'Non hai il permesso di gestire i pagamenti.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(azienda::text, 2810));
  for cid in select distinct unnest(p_ids) order by 1 loop
    if p_storno then perform public.storna_pagamenti_costo(cid,p_data);
    else perform public.registra_pagamento_costo(cid,gen_random_uuid(),null,p_data); end if;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.registra_pagamenti_costi(p_ids uuid[], p_data date DEFAULT CURRENT_DATE, p_storno boolean DEFAULT false)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.registra_pagamenti_costi_autorizzato(p_ids,p_data,p_storno)
$function$
;

CREATE OR REPLACE FUNCTION public.registra_pagamento_costo(p_costo uuid, p_richiesta uuid, p_importo numeric DEFAULT NULL::numeric, p_data date DEFAULT CURRENT_DATE, p_metodo text DEFAULT 'bonifico'::text, p_riferimento text DEFAULT NULL::text, p_banca uuid DEFAULT NULL::uuid, p_esistente uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.company_costs; pn public.prima_nota_entries; tx public.bank_transactions;
 totale numeric; pagato numeric; v_compensato numeric; importo numeric; payload jsonb; risultato jsonb; idpn uuid; altra numeric; v_esistente uuid := p_esistente;
begin
 select * into c from public.company_costs where id=p_costo;
 if c.id is null then raise exception 'Costo non disponibile'; end if;
 perform public.spesa_pagamento_autorizza(c.company_id);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.company_id::text,2810));
 select * into c from public.company_costs where id=p_costo for update;
 if p_richiesta is null or p_data is null or p_data>current_date or length(coalesce(p_riferimento,''))>500
 or p_importo::text in ('NaN','Infinity','-Infinity') or (p_importo is not null and (p_importo<=0 or p_importo<>round(p_importo,2))) then raise exception 'Dati pagamento non validi'; end if;
 payload:=jsonb_build_object('costo',p_costo,'importo',p_importo,'data',p_data,'metodo',p_metodo,'riferimento',p_riferimento,'banca',p_banca,'esistente',p_esistente);
 select * into pn from public.prima_nota_entries where company_id=c.company_id and payment_request_id=p_richiesta;
 if pn.id is not null then
  if pn.payment_payload is distinct from payload then raise exception 'Richiesta già usata con dati diversi'; end if;
  return public.spesa_pagamento_sincronizza(c.id)||jsonb_build_object('prima_nota_id',pn.id,'gia_registrato',true);
 end if;
 totale:=public.spesa_pagamento_totale(c.id);
 select coalesce(sum(case when p.direction='uscita' then p.amount else -p.amount end),0) into pagato
 from public.prima_nota_entries p where p.company_id=c.company_id and (p.cost_id=c.id or exists(select 1 from public.scadenze d where d.id=p.scadenza_id and d.cost_id=c.id and d.company_id=c.company_id));
 v_compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);
 pagato:=pagato+v_compensato;
pagato:=pagato+(select q.importo from private.quote_rate_autonome(c.company_id,c.id) q);
 select coalesce(sum(paid_amount),0) into altra from public.scadenze where cost_id=c.id and company_id=c.company_id and direction='uscita' and status<>'annullata';
 -- L'addebito della banca è la prova che i soldi sono usciti: chiude anche un costo segnato pagato senza cassa.
 if p_banca is null and ((c.is_paid and pagato=0) or altra>pagato+0.01) then raise exception 'Pagamento storico da riconciliare: nessuna nuova uscita creata'; end if;
 -- Pagamento già registrato dello stesso importo: si aggancia quello, non se ne crea un altro.
 if v_esistente is null and p_banca is not null and pagato>v_compensato then
  select x.id into v_esistente from public.prima_nota_entries x
   where x.company_id=c.company_id and x.cost_id=c.id and x.direction='uscita' and x.bank_transaction_id is null
     and x.amount=(select abs(b.amount) from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id)
     and not exists(select 1 from public.prima_nota_entries r where r.reversal_of=x.id)
   order by x.entry_date desc, x.id limit 1;
 end if;
 if v_esistente is not null then
  select * into pn from public.prima_nota_entries where id=v_esistente and company_id=c.company_id and direction='uscita' for update;
  if pn.id is null or pn.cost_id is distinct from c.id or exists(select 1 from public.prima_nota_entries where reversal_of=pn.id) then raise exception 'Pagamento esistente non valido per questo costo'; end if;
  if lower(coalesce(pn.payment_method,'')) in ('contanti','cash','mp01') or (pn.bank_account_id is null and lower(coalesce(pn.account_label,'')) like 'cassa%') then
   raise exception 'Questo pagamento è in contanti: collega la banca alla quota pagata tramite conto.' using errcode='23514';
  end if;
  if p_banca is null then raise exception 'Scegli il movimento bancario da collegare'; end if;
  idpn:=pn.id; importo:=pn.amount;
 else
  if p_banca is not null and pagato>v_compensato then raise exception 'Sono già presenti pagamenti: collega quello esistente o registra separatamente il nuovo acconto'; end if;
  importo:=coalesce(p_importo,totale-pagato);
  if importo is null or importo<=0 or pagato+importo>totale then
   if p_importo is null and pagato>=totale and p_banca is null then return jsonb_build_object('gia_registrato',true,'pagato',pagato,'residuo',0); end if;
   raise exception 'Importo superiore al residuo o documento già pagato';
  end if;
 end if;
 if p_banca is not null then
  select b.id,b.transaction_type,b.currency,b.amount,b.linked_invoice_id,b.linked_installment_id,
         b.linked_scadenza_id,b.reconciliation_status,b.linked_cost_id
    into tx.id,tx.transaction_type,tx.currency,tx.amount,tx.linked_invoice_id,tx.linked_installment_id,
         tx.linked_scadenza_id,tx.reconciliation_status,tx.linked_cost_id
    from public.bank_transactions b where b.id=p_banca and b.company_id=c.company_id for update;
  if tx.id is null or tx.transaction_type<>'debit' or coalesce(tx.currency,'EUR')<>'EUR' or abs(tx.amount)<>importo then raise exception 'Movimento non compatibile: importo o azienda diversi'; end if;
  if (pn.bank_transaction_id is not null and pn.bank_transaction_id<>tx.id)
   or exists(select 1 from public.prima_nota_entries where bank_transaction_id=tx.id and id is distinct from idpn)
   or exists(select 1 from public.bank_reconciliations where transaction_id=tx.id and unmatched_at is null)
   or tx.linked_invoice_id is not null or tx.linked_installment_id is not null or tx.linked_scadenza_id is not null
   or (tx.reconciliation_status='reconciled' and (tx.linked_cost_id is distinct from c.id or idpn is null))
   or (tx.linked_cost_id is not null and tx.linked_cost_id<>c.id) then raise exception 'Movimento bancario già abbinato'; end if;
 end if;
 if idpn is null then
  insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,reference_number,cost_id,order_id,supplier_id,is_auto,auto_source,created_by,payment_request_id,payment_payload,bank_transaction_id)
  values(c.company_id,'uscita','fornitore','Pagamento: '||c.name,importo,p_data,p_metodo,p_riferimento,c.id,c.order_id,c.supplier_id,true,'company_cost_payment',auth.uid(),p_richiesta,payload,p_banca) returning id into idpn;
 elsif p_banca is not null then
  update public.prima_nota_entries set bank_transaction_id=p_banca where id=idpn;
 end if;
 if p_banca is not null then
  update public.bank_transactions set linked_cost_id=c.id,reconciliation_status='reconciled',reconciled_at=now() where id=p_banca;
 end if;
 risultato:=public.spesa_pagamento_sincronizza(c.id);
 return risultato||jsonb_build_object('prima_nota_id',idpn,'gia_registrato',v_esistente is not null);
end $function$
;

CREATE OR REPLACE FUNCTION public.chiudi_effetto(p_effetto uuid, p_esito text, p_data date, p_richiesta uuid, p_conto_banca uuid DEFAULT NULL::uuid, p_conto_liquidita uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_e public.effetti_pagamento; v_pn uuid; v_r json; v_rj jsonb; v_mov uuid;
  v_metodo text; v_rif text; v_nome text; v_payload jsonb; v_precedente jsonb;
begin
  if p_esito not in ('pagato','insoluto','annullato') or p_richiesta is null then
    raise exception 'Esito o richiesta non validi'; end if;
  v_payload := jsonb_build_object('effetto',p_effetto,'esito',p_esito,'data',p_data,'conto_banca',p_conto_banca,'conto_liquidita',p_conto_liquidita);
  v_precedente := private.effetto_chiusura_prepara(p_effetto,p_richiesta,v_payload);
  if v_precedente is not null then return v_precedente; end if;
  v_e := public.effetto_blocca(p_effetto);
  if v_e.stato <> 'in_attesa' then raise exception 'L''effetto è già chiuso (%)',v_e.stato; end if;

  if p_esito = 'pagato' then
    if p_data is null or p_data > current_date then
      raise exception 'La data di pagamento non può essere futura'; end if;
    -- Una rata fornitore non si può pagare da qui: non esiste una RPC di pagamento per rata
    -- (registra_pagamento_costo riceve solo il costo e alloca il pagato in ordine di scadenza),
    -- quindi il pagamento finirebbe su un'altra rata. Si rifiuta finché la RPC non c'è.
    -- Si rifiuta anche per un costo che HA rate non stornate, non solo se l'effetto ha la rata:
    -- rate_fornitori_da_fattura cancella e ricrea le rate a ogni rilettura della fattura, e la FK
    -- (on delete set null) azzererebbe rata_fornitore_id, riaprendo la chiusura «pagato» sulla rata sbagliata.
    -- Scelta preferita a `on delete restrict`, che bloccherebbe la rilettura delle fatture.
    if v_e.rata_fornitore_id is not null
       or (v_e.company_cost_id is not null and exists (select 1 from public.rate_fornitori r
             where r.company_cost_id = v_e.company_cost_id and r.stato <> 'stornata')) then
      raise exception 'Paga questa rata dalla fattura fornitore (l''effetto resta in attesa, oppure segnalo insoluto/annullato).'; end if;
    v_metodo := v_e.tipo;
    v_nome := case v_e.tipo when 'assegno' then 'Assegno' when 'riba' then 'Ri.Ba.' else 'RID' end;
    v_rif := v_nome || coalesce(' n. ' || v_e.numero, '') || coalesce(' – ' || v_e.banca, '');

    -- Se nel frattempo la fonte e' stata saldata a mano, le funzioni di pagamento dicono
    -- «Importo non valido. Residuo: 0», non «gia' pagata». L'interfaccia deve poter proporre
    -- «Annulla assegno» invece di insistere: le diamo un codice stabile, FONTE_GIA_PAGATA.
    begin
      if v_e.scadenza_id is not null then
        v_r := public.mark_scadenza_paid_con_richiesta(v_e.scadenza_id, v_e.importo, v_metodo, p_data, v_rif, 'banca', p_richiesta);
        if v_r->>'error' is not null then raise exception '%', v_r->>'error'; end if;
        v_pn := (v_r->>'prima_nota_entry_id')::uuid;
      elsif v_e.company_cost_id is not null then
        v_rj := public.registra_pagamento_costo_con_conto(v_e.company_cost_id, p_richiesta, v_e.importo, p_data,
          v_metodo, v_rif, p_conto_banca, p_conto_liquidita);
        v_pn := nullif(v_rj->>'prima_nota_id','')::uuid;
        if v_pn is null then
          select id into v_pn from public.prima_nota_entries
            where company_id = v_e.company_id and payment_request_id = p_richiesta; end if;
      else
        v_mov := public.registra_incasso_singolo_idempotente(v_e.company_id, v_e.documento_id, p_richiesta, v_e.importo, v_metodo, p_data, v_rif, v_e.note);
        select id into v_pn from public.prima_nota_entries where company_id = v_e.company_id and movimento_id = v_mov;
      end if;
    exception when others then
      if sqlerrm ~* '(importo non valido|residuo|gi. pagat|gi. sald|gi. incass)' then
        raise exception 'FONTE_GIA_PAGATA: la scadenza non e'' piu'' da pagare (%). Annulla l''assegno.', sqlerrm;
      end if;
      raise;
    end;
    if v_pn is null then raise exception 'Pagamento registrato senza riga di prima nota'; end if;
    return private.effetto_chiusura_concludi(p_effetto,'pagato',p_data,p_richiesta,v_pn,v_payload);
  end if;

  -- insoluto / annullato: nessuna prima nota, il residuo si riapre da solo (conta solo in_attesa)
  return private.effetto_chiusura_concludi(p_effetto,p_esito,coalesce(p_data,current_date),p_richiesta,null,v_payload);
end $function$
;

CREATE OR REPLACE FUNCTION public.chiudi_effetto_quote_commesse(p_effetto uuid, p_data date, p_richiesta uuid, p_quote jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.effetti_pagamento; c uuid; payload jsonb; mov uuid; pn uuid; rif text; nome text; risultato jsonb;
begin
 select company_id into c from public.effetti_pagamento where id=p_effetto;
 perform public.effetti_autorizza(c,true);
 if auth.uid() is null or p_richiesta is null or p_data is null or p_data>current_date or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Richiesta non valida' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_quote) q where q->>'ordine_id' is not null and (not private.office_visible_order((q->>'ordine_id')::uuid) or not (coalesce((private.office_order_rights((q->>'ordine_id')::uuid)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(c,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 payload:=jsonb_build_object('effetto',p_effetto,'esito','pagato','data',p_data,'quote',p_quote);
 risultato:=private.effetto_chiusura_prepara(p_effetto,p_richiesta,payload);
 if risultato is not null then return risultato;end if;
 e:=public.effetto_blocca(p_effetto);
 if e.stato<>'in_attesa' or e.documento_id is null or e.scadenza_id is not null or e.company_cost_id is not null or e.rata_fornitore_id is not null then raise exception 'Effetto non disponibile per questo incasso';end if;
 nome:=case e.tipo when 'assegno' then 'Assegno' when 'riba' then 'Ri.Ba.' else 'RID' end;
 rif:=nome||coalesce(' n. '||e.numero,'')||coalesce(' – '||e.banca,'');
 mov:=public.registra_incasso_quote_commesse(c,e.documento_id,p_richiesta,e.importo,e.tipo,p_data,rif,e.note,p_quote);
 select id into strict pn from public.prima_nota_entries where company_id=c and movimento_id=mov;
 return private.effetto_chiusura_concludi(p_effetto,'pagato',p_data,p_richiesta,pn,payload);
end$function$
;

CREATE OR REPLACE FUNCTION public.proposta_sal_invia(p_id uuid, p_contratto uuid, p_data date, p_lordo numeric, p_lavori text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ditta uuid;
begin
 if to_regprocedure('private.commercial_rpc_assert_legacy(uuid,uuid[])') is not null then
   perform private.commercial_rpc_assert_legacy(null::uuid,array[]::uuid[]);
 end if;
 select d.id into v_ditta from public.contratti_subappalto c
 join public.subappaltatori_sicurezza s on s.id=c.subappaltatore_id and s.company_id=c.company_id
 join public.subappaltatori d on d.id=s.campo_subappaltatore_id and d.company_id=c.company_id
 where c.id=p_contratto and c.stato='attivo' and d.user_id=auth.uid() and d.is_active is true
 and not public.utente_bloccato() and coalesce((select a.sub_vede_pagamenti from public.campo_avvisi_azienda a where a.company_id=c.company_id),true)
 for share of c,s,d;
 if not found then raise exception 'Contratto non disponibile' using errcode='42501'; end if;
 if p_data>current_date or p_data<date '2000-01-01' or p_lordo<>round(p_lordo,2) or p_lordo::text in ('NaN','Infinity','-Infinity') then raise exception 'Data o importo non valido'; end if;
 insert into public.proposte_sal_ditta(id,contratto,ditta,autore,periodo,lordo,lavori)
 values(p_id,p_contratto,v_ditta,auth.uid(),p_data,p_lordo,btrim(p_lavori));
end $function$
;
