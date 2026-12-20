-- Definizioni precedenti alla migrazione, solo per test locali su dati sintetici.
CREATE OR REPLACE FUNCTION private.fornitore_quote_banca(p_company uuid, p_fattura uuid, p_rata uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(sum(r.matched_amount),0)
  from public.bank_reconciliations r
  where r.company_id=p_company and r.unmatched_at is null
    and r.payment_source->>'tipo'='quota_fornitore'
    and ((p_rata is not null and r.rata_fornitore_id=p_rata)
      or (p_rata is null and r.rata_fornitore_id is null and r.fattura_ricevuta_id=p_fattura))
$function$;
CREATE OR REPLACE FUNCTION private.fornitore_residuo_rata_con_anticipi(p_rata rate_fornitori, p_anticipi numeric)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with rate as (
    select r.*, private.fornitore_quote_banca(r.company_id,null,r.id) banca
    from public.rate_fornitori r
    where r.company_id=p_rata.company_id and r.company_cost_id=p_rata.company_cost_id
      and r.stato<>'stornata' and r.id<>p_rata.id
  ), base as (
    select coalesce(sum(greatest(0,r.importo-r.banca)) filter(where r.stato='pagata'),0) chiuse,
      coalesce(sum(greatest(0,r.importo-r.banca)) filter(where r.stato<>'pagata'
        and (coalesce(nullif(r.scadenza,date '9999-12-31'),date 'infinity'),r.numero,r.id) <
          (coalesce(nullif(p_rata.scadenza,date '9999-12-31'),date 'infinity'),p_rata.numero,p_rata.id)),0) precedenti,
      (select coalesce(sum(case when pn.direction='uscita' then pn.amount else -pn.amount end),0)
       from public.prima_nota_entries pn where pn.company_id=p_rata.company_id and pn.cost_id=p_rata.company_cost_id)
        +coalesce(p_anticipi,0) versato
    from rate r
  )
  select round(greatest(0,p_rata.importo-private.fornitore_quote_banca(p_rata.company_id,null,p_rata.id)
    -greatest(0,b.versato-b.chiuse-b.precedenti)),2)
  from base b where p_rata.importo is not null
$function$;
CREATE OR REPLACE FUNCTION private.bank_movimento_links(p_company uuid, p_tx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE t public.bank_transactions; r record; doc public.documenti_fiscali; inv public.invoices; s public.scadenze; pn public.prima_nota_entries; c public.company_costs;
 v_doc uuid; v_inv uuid; j jsonb; target jsonb; job uuid; jobs jsonb; financial jsonb:='[]'; contexts jsonb:='[]'; history jsonb:='[]'; matched numeric:=0; restricted boolean:=false; titolo text; url text; tipo text;
 billing boolean:=public.has_permission_for_company(auth.uid(),'can_view_billing',p_company); costs boolean:=public.puo_vedere_costi(auth.uid(), p_company);
BEGIN
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF t.metadata->>'provider'='saltedge' AND t.metadata->>'currency_code'=t.currency AND jsonb_typeof(t.metadata->'amount')='number' THEN t.amount:=(t.metadata->>'amount')::numeric; END IF;
 FOR r IN SELECT * FROM public.bank_reconciliations WHERE transaction_id=t.id AND company_id=p_company ORDER BY matched_at,id LOOP
  doc:=NULL;inv:=NULL;s:=NULL;pn:=NULL;c:=NULL;jobs:='[]';v_doc:=coalesce(r.documento_id,(r.payment_source->>'documento_id')::uuid);v_inv:=coalesce(r.invoice_id,(r.payment_source->>'invoice_id')::uuid);url:=NULL;
  IF r.prima_nota_id IS NOT NULL THEN SELECT * INTO pn FROM public.prima_nota_entries WHERE id=r.prima_nota_id AND company_id=p_company;v_doc:=coalesce(v_doc,pn.documento_fiscale_id);v_inv:=coalesce(v_inv,pn.invoice_id);END IF;
  IF r.movimento_id IS NOT NULL THEN SELECT documento_id INTO v_doc FROM public.movimenti_cassa_native WHERE id=r.movimento_id AND company_id=p_company;END IF;
  IF coalesce(r.scadenza_id,(r.payment_source->>'scadenza_id')::uuid) IS NOT NULL THEN SELECT * INTO s FROM public.scadenze WHERE id=coalesce(r.scadenza_id,(r.payment_source->>'scadenza_id')::uuid) AND company_id=p_company;v_inv:=coalesce(v_inv,s.invoice_id);END IF;
  IF v_doc IS NOT NULL THEN SELECT * INTO doc FROM public.documenti_fiscali WHERE id=v_doc AND company_id=p_company;END IF;
  IF v_inv IS NOT NULL THEN SELECT * INTO inv FROM public.invoices WHERE id=v_inv AND company_id=p_company;END IF;
  IF coalesce(s.cost_id,pn.cost_id,(r.payment_source->>'cost_id')::uuid) IS NOT NULL THEN SELECT * INTO c FROM public.company_costs WHERE id=coalesce(s.cost_id,pn.cost_id,(r.payment_source->>'cost_id')::uuid) AND company_id=p_company;END IF;
  tipo:=CASE WHEN r.prima_nota_id IS NOT NULL OR r.payment_source IS NOT NULL THEN 'pagamento' WHEN v_doc IS NOT NULL THEN 'documento' WHEN v_inv IS NOT NULL THEN 'invoice' ELSE 'scadenza' END;
  titolo:=CASE WHEN doc.id IS NOT NULL AND billing THEN 'Fattura '||doc.numero WHEN inv.id IS NOT NULL AND billing THEN 'Fattura '||inv.invoice_number WHEN r.prima_nota_id IS NOT NULL AND public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) THEN pn.description WHEN costs THEN coalesce(s.description,c.name,'Pagamento') ELSE 'Documento riservato' END;
  IF billing AND doc.id IS NOT NULL THEN url:='/azienda/documenti/'||v_doc||'/dettaglio';ELSIF billing AND inv.id IS NOT NULL THEN url:='/azienda/documenti/importata/'||v_inv;ELSIF costs AND r.scadenza_id IS NOT NULL THEN url:='/azienda/scadenzario';END IF;
  FOR job IN SELECT x FROM (
    SELECT lq.ordine_id AS x FROM private.fattura_ledger_eventi le JOIN private.fattura_ledger_quote lq ON lq.evento_id=le.id
     WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso'
       AND NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi rev WHERE rev.company_id=p_company AND rev.storna_evento_id=le.id)
    UNION
    SELECT legacy.x FROM (SELECT doc.ordine_id x UNION SELECT inv.order_id UNION SELECT s.order_id UNION SELECT c.order_id UNION SELECT pn.order_id UNION SELECT (r.payment_source->>'order_id')::uuid UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) legacy
     WHERE NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi le WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso')
       AND (v_doc IS NULL OR (NOT EXISTS(SELECT 1 FROM private.fattura_commessa_ripartizioni fr WHERE fr.company_id=p_company AND fr.fattura_id=v_doc)
         AND (SELECT count(DISTINCT id) FROM (SELECT doc.ordine_id AS id UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) linked WHERE id IS NOT NULL)<=1))
  ) q WHERE x IS NOT NULL LOOP
   target:=private.bank_target(p_company,'commessa',job);IF target IS NOT NULL THEN jobs:=jobs||target;END IF;
  END LOOP;
  IF r.payment_source->>'tipo'='quota_fornitore' THEN
    tipo:='quota_fornitore';
    IF billing OR costs THEN
      titolo:=CASE WHEN r.rata_fornitore_id IS NULL THEN 'Fattura fornitore' ELSE 'Rata fornitore' END;
      IF r.fattura_ricevuta_id IS NOT NULL AND billing THEN
        SELECT titolo||' n. '||f.numero_fattura INTO titolo FROM public.fatture_ricevute f
        WHERE f.id=r.fattura_ricevuta_id AND f.company_id=p_company;
        url:='/azienda/documenti/fatture-ricevute';
      END IF;
    END IF;
  END IF;
  j:=jsonb_build_object('id',r.id,'kind',tipo,'label',coalesce(titolo,'Documento non disponibile'),'amount',r.matched_amount,'url',url,'jobs',jobs,'note',r.notes,'matched_at',r.matched_at,'unmatched_at',r.unmatched_at,'split',r.ripartita,'match_type',r.match_type,'adjustment',EXISTS(SELECT 1 FROM private.bank_adjustment_payments a WHERE a.prima_nota_id=r.prima_nota_id AND a.company_id=p_company),'existing_payment',r.prima_nota_id IS NOT NULL OR
    (r.payment_source IS NOT NULL AND r.payment_source->>'tipo' IS DISTINCT FROM 'quota_fornitore'));
  IF r.unmatched_at IS NULL THEN financial:=financial||j;matched:=matched+r.matched_amount;ELSE history:=history||j;END IF;
 END LOOP;
 -- Preserve visibility of legacy direct links that predate reconciliation rows.
 IF financial='[]'::jsonb AND (t.linked_invoice_id IS NOT NULL OR t.linked_cost_id IS NOT NULL OR t.linked_installment_id IS NOT NULL OR t.linked_scadenza_id IS NOT NULL) THEN
  titolo:='Collegamento storico';url:=NULL;jobs:='[]';
  IF t.linked_invoice_id IS NOT NULL AND billing THEN SELECT 'Fattura '||invoice_number,'/azienda/documenti/importata/'||id INTO titolo,url FROM public.invoices WHERE id=t.linked_invoice_id AND company_id=p_company;END IF;
  IF t.linked_cost_id IS NOT NULL AND costs THEN SELECT * INTO c FROM public.company_costs WHERE id=t.linked_cost_id AND company_id=p_company;titolo:=coalesce(c.name,titolo);target:=private.bank_target(p_company,'commessa',c.order_id);IF target IS NOT NULL THEN jobs:=jobs||target;END IF;END IF;
  financial:=jsonb_build_array(jsonb_build_object('id',NULL,'kind','storico','label',titolo,'amount',abs(t.amount),'url',url,'jobs',jobs,'split',false));matched:=abs(t.amount);
 END IF;
 FOR r IN SELECT * FROM public.bank_transaction_contexts WHERE transaction_id=t.id AND company_id=p_company AND removed_at IS NULL ORDER BY created_at,id LOOP
  target:=private.bank_target(p_company,r.kind,r.target_id);
  IF target IS NULL THEN
   IF (r.kind IN('dipendente','cedolino') AND (public.e_amministratore_di(p_company) OR public.is_super_admin(auth.uid())) IS NOT TRUE) OR (r.kind='commessa' AND public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) IS NOT TRUE) OR (r.kind='mezzo' AND public.has_permission_for_company(auth.uid(),'can_view_mezzi',p_company) IS NOT TRUE) OR (r.kind='fornitore' AND (billing OR costs) IS NOT TRUE) OR (r.kind IN('oda','f24','cespite') AND private.bank_tipo_visibile(p_company,r.kind) IS NOT TRUE) THEN restricted:=true;
   ELSE target:=jsonb_build_object('id',r.target_id,'kind',r.kind,'label','Riferimento non più disponibile','url',NULL); END IF;
  END IF;
  IF target IS NOT NULL THEN contexts:=contexts||(target||jsonb_build_object('context_id',r.id,'amount',r.amount,'note',r.note));END IF;
 END LOOP;
 RETURN jsonb_build_object('financial',financial,'contexts',contexts,'restricted_contexts',restricted,'history',history,'matched',least(abs(t.amount),matched),'remaining',CASE WHEN t.chiuso_senza_documento IS NOT NULL THEN 0 ELSE greatest(0,abs(t.amount)-matched) END,'revision',t.operativita_revision);
END $function$;
CREATE OR REPLACE FUNCTION private.fatture_ricevute_calcola_saldi(p_company_id uuid, p_anno integer, p_fattura uuid)
 RETURNS TABLE(id uuid, dovuto numeric, pagato numeric, residuo numeric, iva_split numeric, pagata_il date, data_saldo date, rate_pagate integer, rate_totali integer, stornata boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  return query
  with fatture as materialized (
    select f.id, f.company_cost_id, f.pagata_il, f.netto_a_pagare, f.totale_documento,
      f.imponibile_totale, f.iva_totale, f.ritenuta_importo, f.riepilogo_iva, f.piano_pagamento,
      (not public.e_nota_credito_ricevuta(f.tipo_documento)
        and not public.e_autofattura_ricevuta(f.tipo_documento)
        and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile
    from public.fatture_ricevute f
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura)
      and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
        and f.data_fattura < make_date(p_anno + 1, 1, 1)))
  ), costi as materialized (
    select c.id, c.is_paid, c.paid_date, c.annullato_il
    from public.company_costs c
    join (select distinct f.company_cost_id from fatture f where f.pagabile) f on f.company_cost_id = c.id
    where c.company_id = p_company_id
  ), intestazioni as (
    -- Il costo può essere condiviso con fatture di un altro anno.
    select f.company_cost_id, count(*) n
    from public.fatture_ricevute f join costi c on c.id = f.company_cost_id
    where f.company_id = p_company_id and f.stato not in ('rifiutata', 'scartata', 'annullata')
      and not public.e_nota_credito_ricevuta(f.tipo_documento) and not public.e_autofattura_ricevuta(f.tipo_documento)
    group by f.company_cost_id
  ), scadenze_costo as materialized (
    select s.id, s.cost_id, s.amount, s.paid_amount, s.status
    from public.scadenze s join costi c on c.id = s.cost_id
    where s.company_id = p_company_id and s.direction = 'uscita' and s.status <> 'annullata'
  ), scritture as (
    select p.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join costi c on c.id = p.cost_id
    where p.company_id = p_company_id
    union all
    select s.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join scadenze_costo s on s.id = p.scadenza_id
    where p.company_id = p_company_id and p.cost_id is null
  ), versamenti as (
    select s.cost_id, sum(case when s.direction = 'uscita' then s.amount else -s.amount end) saldo
    from scritture s group by s.cost_id
  ), anticipi as (
    select a.costo_id, sum(a.importo) saldo
    from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id
    group by a.costo_id
  ), versamenti_scadenze as (
    select s.cost_id, sum(s.paid_amount) saldo
    from scadenze_costo s group by s.cost_id
  ), rate as (
    select r.fattura_ricevuta_id, count(*)::integer totali,
      count(*) filter (where r.stato = 'pagata')::integer pagate,
      count(*) filter (where r.stato = 'pagata' and r.importo is null) senza_importo,
      sum(greatest(0,r.importo-b.versato)) filter (where r.stato = 'pagata') pagato,
      sum(b.versato) versato_banca,
      max(r.pagata_il) filter (where r.stato = 'pagata') ultima
    from public.rate_fornitori r join fatture f on f.id = r.fattura_ricevuta_id
    cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b
    where r.company_id = p_company_id and r.stato <> 'stornata'
    group by r.fattura_ricevuta_id
  ), storni as (
    select s.fattura_id, sum(s.importo) importo
    from public.note_credito_storni s join fatture f on f.id = s.fattura_id
    where s.company_id = p_company_id
    group by s.fattura_id
  ), importi as (
    select f.*, coalesce(r.totali, 0) totali, coalesce(r.pagate, 0) pagate, r.ultima,
      coalesce(r.senza_importo, 0) rate_senza_importo,
      coalesce(r.pagato, case when r.totali is null then piano.pagato end, 0) rate_pagato,
      coalesce(r.versato_banca,0)+private.fornitore_quote_banca(p_company_id,f.id,null) versato_banca,
      coalesce(s.importo, 0) stornato, coalesce(iva.split, 0) split,
      c.is_paid as costo_pagato, c.paid_date as data_costo, c.annullato_il as costo_annullato,
      coalesce(i.n, 0) fatture_costo,
      -- Le rate e le scadenze possono registrare gli stessi versamenti della prima nota.
      greatest(coalesce(v.saldo, 0) + coalesce(a.saldo, 0), coalesce(sc.saldo, 0), 0) versato_costo,
      coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
    from fatture f
    left join costi c on c.id = f.company_cost_id
    left join intestazioni i on i.company_cost_id = c.id
    left join versamenti v on v.cost_id = c.id
    left join anticipi a on a.costo_id = c.id
    left join versamenti_scadenze sc on sc.cost_id = c.id
    left join rate r on r.fattura_ricevuta_id = f.id
    left join storni s on s.fattura_id = f.id
    left join lateral (
      select sum((x->>'imposta')::numeric) split
      from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
      where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
    ) iva on true
    left join lateral (
      select sum((x->>'importo')::numeric) pagato
      from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end) x
      where nullif(x->>'pagata_il', '') is not null and x->>'importo' ~ '^[0-9]+(\.[0-9]+)?$'
    ) piano on r.totali is null
  ), netti as (
    select t.*, case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        -- Alcuni documenti riportano già il totale al netto della sola IVA split.
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from importi t
  ), saldi as (
    select n.*, case when n.netto is not null then greatest(0, round(n.netto - n.stornato, 2)) end debito,
      n.versato_banca + case when n.fatture_costo = 1 then greatest(0, n.versato_costo)
        else 0::numeric end versato,
      (n.pagata_il is not null or (n.fatture_costo = 1 and coalesce(n.costo_pagato, false))) segnato
    from netti n
  ), riscontro_banca as materialized (
    -- Un solo addebito confermato per l'intera fattura, senza importi da sommare.
    -- Non usare il semplice flag pagata_il come prova del pagamento.
    select b.fattura_ricevuta_id id, b.matched_amount importo
    from fatture f
    join public.bank_reconciliations b on b.fattura_ricevuta_id=f.id
      and b.company_id=p_company_id and b.unmatched_at is null
    join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
    join public.rate_fornitori rf on rf.fattura_ricevuta_id=f.id and rf.company_id=b.company_id
      and rf.company_cost_id=f.company_cost_id and rf.stato='pagata'
      and rf.importo=b.matched_amount
    where f.pagabile and not exists (select 1 from public.rate_fornitori other_r where other_r.company_id=b.company_id and other_r.fattura_ricevuta_id=f.id and other_r.id<>rf.id and other_r.stato<>'stornata') and f.pagata_il is not null
      and b.payment_source->>'tipo' in ('ricevuta','prova','rata_fornitore')
      and (b.rata_fornitore_id is null or b.rata_fornitore_id=rf.id)
      and b.matched_amount>0 and t.amount=-b.matched_amount and t.currency='EUR' and t.status='booked'
      and t.reconciliation_status='reconciled' and t.booking_date<=current_date
      and not exists (select 1 from public.bank_reconciliations x where x.company_id=b.company_id
        and x.unmatched_at is null and x.id<>b.id
        and (x.transaction_id=t.id or x.fattura_ricevuta_id=f.id or x.rata_fornitore_id=rf.id))
      and not exists (select 1 from public.prima_nota_entries p where p.company_id=b.company_id
        and (p.cost_id=f.company_cost_id or (p.bank_transaction_id=t.id and (p.cost_id is not null or p.scadenza_id is not null or p.direction<>'uscita'))))
      and private.fornitore_residuo_rata(rf)=0
  ), calcolati as (
    select s.*, case
      when not s.pagabile or s.costo_annullato is not null then null
      -- Una quota del costo condiviso senza addebito alla singola fattura resta da verificare.
      when s.fatture_costo > 1 and (s.versato_costo > 0 or s.costo_pagato)
        and (s.debito is null or s.versato < s.debito) then null
      when s.rate_senza_importo > 0 then null
      when s.versato=0 and s.totali=1 and s.pagate=1 and s.fatture_costo=1
        and s.costo_pagato is true and s.debito=rb.importo then rb.importo
      else s.versato
    end effettivo
    from saldi s left join riscontro_banca rb on rb.id=s.id
  )
  select c.id, round(c.debito, 2), round(c.effettivo, 2),
    case when c.debito = 0 then 0::numeric
      when c.debito is not null and c.effettivo is not null then greatest(0, round(c.debito - c.effettivo, 2)) end,
    c.split, case when c.debito is not null and c.effettivo >= c.debito
      then coalesce(c.pagata_il, case when c.totali > 0 and c.pagate = c.totali then c.ultima end) end,
    case when c.fatture_costo = 1 and c.costo_pagato and c.effettivo >= c.debito then c.data_costo end,
    c.pagate, c.totali, coalesce(c.netto > 0 and c.stornato >= c.netto - 0.005, false)
  from calcolati c;
end $function$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1436620(p_company_id uuid, p_anno integer DEFAULT NULL::integer)
 RETURNS TABLE(id uuid, dovuto numeric, pagato numeric, residuo numeric, iva_split numeric, pagata_il date, data_saldo date, rate_pagate integer, rate_totali integer, stornata boolean, segnata_non_registrata numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

  return query
  with saldi as materialized (
    select * from private.fatture_ricevute_calcola_saldi(p_company_id, p_anno, null)
  ), scoperte as (
    -- Come pagamenti_segnati_da_sistemare: rata «pagata», residuo vero > 0.005.
    select r.fattura_ricevuta_id, sum(round(v.residuo, 2)) importo
    from public.rate_fornitori r
    join saldi s on s.id = r.fattura_ricevuta_id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
      and c.annullato_il is null
    -- offset 0: una chiamata per rata, non due (filtro e somma). È la parte che costa.
    cross join lateral (select private.fornitore_residuo_rata(r) residuo offset 0) v
    where r.company_id = p_company_id and r.stato = 'pagata' and v.residuo > 0.005
    group by r.fattura_ricevuta_id
  ), vere as (
    select s.*, x.importo scoperto,
      case when x.importo is null or s.residuo is null then s.residuo
        else round(least(coalesce(s.pagato, 0) + s.residuo, s.residuo + x.importo), 2) end residuo_vero
    from saldi s left join scoperte x on x.fattura_ricevuta_id = s.id
  )
  select v.id, v.dovuto,
    v.pagato, v.residuo, v.iva_split,
    case when v.scoperto is null then v.pagata_il end,
    case when v.scoperto is null then v.data_saldo end,
    v.rate_pagate, v.rate_totali, v.stornata, v.scoperto
  from vere v;
end $function$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1186187(p_company uuid, p_tx uuid, p_search text DEFAULT ''::text, p_existing boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  t public.bank_transactions;
  result jsonb;
  q text:=lower(btrim(p_search));
  v_scadenze boolean;
  v_incassi boolean;
  v_cerca_testo boolean;
  v_anticipi boolean;
  dopo jsonb := nullif(current_setting('eic.cursore_banca',true),'')::jsonb;
BEGIN
 PERFORM private.bank_operativa_access(p_company,true);
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Movimento non disponibile';END IF;
 IF coalesce(t.currency,'EUR')<>'EUR' THEN RAISE EXCEPTION 'Per movimenti in altre valute serve verificare il cambio: non vengono convertiti automaticamente';END IF;
 IF p_existing THEN
  IF public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Non hai accesso al registro pagamenti' USING ERRCODE='42501';END IF;
  SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',p.id,'tipo','pagamento','key','pagamento:'||p.id,'titolo',p.description,'sottotitolo',concat(p.entry_date,' · ',p.payment_method),'residuo',p.amount,
     'cursore',jsonb_build_array(coalesce(p.entry_date,'infinity'::date),p.id)) j
   FROM public.prima_nota_entries p WHERE p.company_id=p_company AND p.amount>0 AND p.reversal_of IS NULL AND p.bank_transaction_id IS NULL
   AND coalesce(lower(p.payment_method),'') NOT IN('contanti','cash')
   AND p.direction=CASE WHEN t.transaction_type='credit' THEN 'entrata' ELSE 'uscita' END
   AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries z WHERE z.company_id=p_company AND z.reversal_of=p.id)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND (r.prima_nota_id=p.id OR (p.movimento_id IS NOT NULL AND r.movimento_id=p.movimento_id)))
   AND (q='' OR strpos(lower(concat_ws(' ',p.description,p.notes,p.reference_number,p.amount,p.entry_date)),q)>0)
   AND (dopo is null or coalesce(p.entry_date,'infinity'::date)<(dopo->>0)::date
         or (coalesce(p.entry_date,'infinity'::date)=(dopo->>0)::date and p.id>(dopo->>1)::uuid))
   ORDER BY coalesce(p.entry_date,'infinity'::date) DESC,p.id LIMIT 100) z;
 ELSE
  v_scadenze := t.transaction_type='debit' AND public.puo_gestire_scadenze(p_company);
  v_incassi := t.transaction_type='credit' AND public.puo_incassare_fatture(p_company)
               AND public.has_permission_for_company(auth.uid(),'can_view_billing',p_company);
  v_cerca_testo := q<>'' AND q !~ '^[0-9][0-9.,]*$';
  v_anticipi := v_scadenze AND (public.ai_is_service_role() OR public.puo_vedere_scadenze(p_company));

  WITH rate_filtrate AS MATERIALIZED (
   SELECT r AS rata, r.id,
     'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name) AS titolo,
     concat_ws(' · ',coalesce(s.name,f.cedente_ragione_sociale),r.scadenza) AS sottotitolo
   FROM public.rate_fornitori r
   JOIN public.company_costs c ON c.id=r.company_cost_id AND c.company_id=r.company_id AND c.annullato_il IS NULL
   LEFT JOIN public.fatture_ricevute f ON f.id=r.fattura_ricevuta_id AND f.company_id=r.company_id
   LEFT JOIN public.suppliers s ON s.id=coalesce(c.supplier_id,f.fornitore_id) AND s.company_id=r.company_id
   WHERE r.company_id=p_company AND r.stato NOT IN('stornata','da_bloccare','richiamata') AND v_scadenze
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=c.id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
     AND (NOT v_cerca_testo OR strpos(lower(concat_ws(' ',
           'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name),
           coalesce(s.name,f.cedente_ragione_sociale),r.scadenza)),q)>0)
  ), anticipi_costo AS MATERIALIZED (
   SELECT a.costo_id, sum(a.importo) saldo
   FROM private.anticipi_compensazioni_al(p_company,current_date) a
   WHERE v_anticipi AND EXISTS(SELECT 1 FROM rate_filtrate)
   GROUP BY a.costo_id
  ), candidates AS MATERIALIZED (
   SELECT id,CASE origine WHEN 'nativa' THEN 'documento' ELSE 'invoice' END tipo,numero titolo,
    concat_ws(' · ',coalesce(nullif(cliente_snapshot->>'ragione_sociale',''),nullif(cliente_snapshot->>'company_name',''),nullif(concat_ws(' ',cliente_snapshot->>'nome',cliente_snapshot->>'cognome'),'')),data_scadenza) sottotitolo,greatest(0,coalesce(totale_da_pagare,0)-coalesce(importo_pagato,0)-coalesce(stornato,0)) residuo, false segnata_pagata, data_scadenza data_rif
   FROM public.documenti_fiscali_elenco_operativo WHERE company_id=p_company AND deleted_at IS NULL AND v_incassi
   AND tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_differita_b','fattura_riepilogativa','nota_debito')
   AND stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
   UNION ALL
   SELECT d.id,'prova_fattura','Prova bancaria · Fattura '||d.numero,
    concat_ws(' · ',coalesce(d.cliente_snapshot->>'ragione_sociale',d.cliente_snapshot->>'company_name'),d.data_scadenza),
    greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((
      SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company
       AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),false, d.data_scadenza
   FROM public.documenti_fiscali_elenco_operativo d
   WHERE d.company_id=p_company AND d.deleted_at IS NULL AND v_incassi
    AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
    AND d.stato NOT IN('bozza','annullata','stornata','in_invio')
    AND coalesce(d.totale_da_pagare,0)-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)<=0.005
    AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company
     AND br.transaction_id=p_tx AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id))
   UNION ALL
   SELECT s.id,'scadenza',s.description,concat_ws(' · ',f.name,s.due_date),s.amount-coalesce(s.paid_amount,0), false, s.due_date
   FROM public.scadenze s LEFT JOIN public.suppliers f ON f.id=s.supplier_id AND f.company_id=s.company_id
   WHERE s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false AND v_scadenze
   UNION ALL
   SELECT rf.id,'rata_fornitore',rf.titolo,rf.sottotitolo,
     private.fornitore_residuo_rata_con_anticipi(rf.rata,ac.saldo),(rf.rata).stato='pagata', (rf.rata).scadenza
   FROM rate_filtrate rf
   LEFT JOIN anticipi_costo ac ON ac.costo_id=(rf.rata).company_cost_id
   UNION ALL
   SELECT f.id,'ricevuta','Fattura '||f.numero_fattura,concat_ws(' · ',f.cedente_ragione_sociale,f.data_fattura),saldi.residuo, false, f.data_fattura
   FROM private.fatture_ricevute_calcola_saldi(p_company,null,null) saldi
   JOIN public.fatture_ricevute f ON f.id=saldi.id AND f.company_id=p_company
   WHERE v_scadenze
     AND f.pagata_il IS NULL AND saldi.residuo>0 AND saldi.rate_totali=0
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=f.company_cost_id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
  ) SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',id,'tipo',tipo,'key',tipo||':'||id,'titolo',titolo,'sottotitolo',sottotitolo,'residuo',residuo,
     'cursore',jsonb_build_array(coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000),
       abs(residuo-abs(t.amount))::text,id,tipo),'affine',id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])),
     'etichetta',CASE WHEN tipo='prova_fattura' THEN 'Già incassata · collega la prova, senza nuovo incasso' WHEN segnata_pagata THEN 'Segnata pagata · pagamento non registrato'
                      WHEN id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])) THEN 'Suggerita · da verificare' END) j FROM candidates
   WHERE residuo>0 AND (q='' OR strpos(lower(concat_ws(' ',titolo,sottotitolo,residuo)),q)>0)
   AND (dopo is null or (coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000),
        abs(residuo-abs(t.amount)),id,tipo) > ((dopo->>0)::integer,(dopo->>1)::numeric,(dopo->>2)::uuid,dopo->>3))
   ORDER BY coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000), abs(residuo-abs(t.amount)), id,tipo
   LIMIT 100) z;
 END IF;
 RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1186180(p_company uuid, p_filters jsonb DEFAULT '{}'::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb; q text:=btrim(coalesce(p_filters->>'search','')); amount_q numeric; date_q date;
BEGIN
 PERFORM private.bank_operativa_access(p_company,false);
 IF p_limit NOT BETWEEN 1 AND 100 OR p_offset<0 THEN RAISE EXCEPTION 'Pagina non valida';END IF;
 IF coalesce(p_filters->>'from','')<>'' AND coalesce(p_filters->>'to','')<>'' AND (p_filters->>'from')::date>(p_filters->>'to')::date THEN RAISE EXCEPTION 'La data iniziale deve precedere quella finale';END IF;
 BEGIN IF q~'^[-+]?[0-9.,]+( *€)?$' THEN amount_q:=CASE WHEN strpos(q,',')>0 OR q~'^[0-9]{1,3}(\.[0-9]{3})+$' THEN replace(replace(replace(q,'€',''),'.',''),',','.')::numeric ELSE replace(q,'€','')::numeric END;END IF;EXCEPTION WHEN OTHERS THEN amount_q:=NULL;END;
 BEGIN IF q~'^\d{4}-\d{2}-\d{2}$' THEN date_q:=q::date;ELSIF q~'^\d{2}/\d{2}/\d{4}$' THEN date_q:=to_date(q,'DD/MM/YYYY');END IF;EXCEPTION WHEN OTHERS THEN date_q:=NULL;END;
 WITH base AS MATERIALIZED(
 SELECT t.id,t.account_id,t.booking_date,t.value_date,CASE WHEN t.metadata->>'provider'='saltedge' AND t.metadata->>'currency_code'=t.currency AND jsonb_typeof(t.metadata->'amount')='number' THEN (t.metadata->>'amount')::numeric ELSE t.amount END amount,t.currency,t.description,t.creditor_name,t.debtor_name,t.creditor_iban,t.debtor_iban,t.reference,t.transaction_type,t.status,t.category,t.note,t.reconciliation_status,t.chiuso_senza_documento,t.reconciliation_suggestions,
  coalesce(nullif(btrim(a.display_name),''),private.tes_nome_conto(p_company,a.id),nullif(btrim(a.account_name),''),'Conto') account_name
 FROM public.bank_transactions_operativi t LEFT JOIN public.bank_accounts_operativi a ON a.id=t.account_id AND a.company_id=t.company_id
 WHERE t.company_id=p_company
 AND (coalesce(p_filters->>'account','all')='all' OR t.account_id=nullif(p_filters->>'account','all')::uuid)
 AND (coalesce(p_filters->>'direction','all')='all' OR t.transaction_type=p_filters->>'direction')
 AND (coalesce(p_filters->>'category','all')='all' OR t.category=p_filters->>'category')
 AND (coalesce(p_filters->>'currency','all')='all' OR t.currency=p_filters->>'currency')
 AND (nullif(p_filters->>'from','') IS NULL OR t.booking_date>=nullif(p_filters->>'from','')::date)
 AND (nullif(p_filters->>'to','') IS NULL OR t.booking_date<=nullif(p_filters->>'to','')::date)
 AND (nullif(p_filters->>'min','') IS NULL OR abs(t.amount)>=nullif(p_filters->>'min','')::numeric)
 AND (nullif(p_filters->>'max','') IS NULL OR abs(t.amount)<=nullif(p_filters->>'max','')::numeric)
 ), enriched AS MATERIALIZED(SELECT b.*,private.bank_movimento_links(p_company,b.id) links FROM base b),
 filtered AS MATERIALIZED(SELECT * FROM enriched e WHERE
 (q='' OR lower(concat_ws(' ',e.description,e.creditor_name,e.debtor_name,e.reference,e.note,e.account_name,e.links->'financial',e.links->'contexts')) LIKE '%'||replace(replace(replace(lower(q),'\','\\'),'%','\%'),'_','\_')||'%' OR abs(e.amount)=amount_q OR e.booking_date=date_q)
 AND (coalesce(p_filters->>'state','all')='all' OR
  CASE p_filters->>'state' WHEN 'work' THEN e.reconciliation_status IN('pending','parziale','suggestion') AND e.chiuso_senza_documento IS NULL WHEN 'pending' THEN e.reconciliation_status='pending' AND e.chiuso_senza_documento IS NULL WHEN 'suggestion' THEN e.reconciliation_status='suggestion' WHEN 'reconciled' THEN e.reconciliation_status='reconciled' WHEN 'ignored' THEN e.chiuso_senza_documento IS NOT NULL OR e.reconciliation_status='ignored' WHEN 'partial' THEN e.reconciliation_status='parziale' ELSE false END)
 AND (coalesce(p_filters->>'linked','all')='all' OR CASE p_filters->>'linked' WHEN 'yes' THEN jsonb_array_length(e.links->'financial')+jsonb_array_length(e.links->'contexts')>0 WHEN 'no' THEN jsonb_array_length(e.links->'financial')+jsonb_array_length(e.links->'contexts')=0 ELSE EXISTS(SELECT 1 FROM jsonb_array_elements(e.links->'contexts') l WHERE l->>'kind'=p_filters->>'linked') OR (p_filters->>'linked'='commessa' AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.links->'financial') l WHERE jsonb_array_length(l->'jobs')>0)) END)
 AND (nullif(p_filters->>'target','') IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(e.links->'contexts') ctx WHERE ctx->>'id'=p_filters->>'target' AND ctx->>'kind'=coalesce(p_filters->>'target_kind','commessa')) OR (coalesce(p_filters->>'target_kind','commessa')='commessa' AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.links->'financial') fin CROSS JOIN LATERAL jsonb_array_elements(fin->'jobs') job WHERE job->>'id'=p_filters->>'target')))
 ), page AS(SELECT * FROM filtered ORDER BY CASE WHEN p_filters->>'sort'='amount' THEN abs(amount) END DESC NULLS LAST,booking_date DESC NULLS LAST,id DESC LIMIT p_limit OFFSET p_offset), totals AS(
 SELECT currency,count(*) n,sum(CASE WHEN amount>0 THEN amount ELSE 0 END) income,sum(CASE WHEN amount<0 THEN -amount ELSE 0 END) expenses,sum(amount) net,count(*) FILTER(WHERE chiuso_senza_documento IS NULL AND (links->>'remaining')::numeric>0) unreconciled_count,coalesce(sum((links->>'remaining')::numeric) FILTER(WHERE chiuso_senza_documento IS NULL AND (links->>'remaining')::numeric>0),0) unreconciled_amount FROM filtered GROUP BY currency)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY CASE WHEN p_filters->>'sort'='amount' THEN abs(amount) END DESC NULLS LAST,booking_date DESC NULLS LAST,id DESC) FROM page p),'[]'), 'count',(SELECT count(*) FROM filtered),'facets',jsonb_build_object('currencies',coalesce((SELECT jsonb_agg(currency) FROM (SELECT DISTINCT currency FROM base WHERE currency IS NOT NULL ORDER BY currency) f),'[]'),'categories',coalesce((SELECT jsonb_agg(category) FROM (SELECT DISTINCT category FROM base WHERE category IS NOT NULL ORDER BY category) f),'[]')),'totals',coalesce((SELECT jsonb_agg(to_jsonb(t)) FROM totals t),'[]')) INTO result;
 RETURN result;
END $function$;
