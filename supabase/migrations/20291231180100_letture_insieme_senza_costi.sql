-- Le letture d'insieme non consegnano i costi a chi non li vede (22/12/2026).
--
-- `costi_solo_con_permesso` nasconde le righe coi costi a chi non ha «Costi», ma si apre quando la
-- lettura passa da una funzione (`acquisti_lettura_non_diretta`: serve alle scritture). Tre funzioni che
-- l'app chiama da sola per tutti restituivano così i costi nella risposta, anche se a schermo non si
-- vedevano: `scheda_commessa` (prezzo d'acquisto e costo stimato di ogni articolo, costi di squadre e
-- personale), `elenco_commesse_dettagli` (gli stessi per l'elenco), `magazzino_riepilogo` (il valore
-- delle righe di commessa e delle giacenze).
--
-- La condizione è quella stessa della regola, `utente_senza_costi_ufficio()`. Le righe restano, coi
-- costi vuoti: nomi, quantità e conteggi non cambiano. Per chi vede i costi non cambia niente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.scheda_commessa(p_order_id uuid, p_company_id uuid, p_con_economia boolean DEFAULT false, p_con_ticket boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
declare
  v_fattura_ids uuid[];
  v_documenti_cliente jsonb := '[]'::jsonb;
  v_economia jsonb;
  v_senza_costi boolean := public.utente_senza_costi_ufficio();
begin
  if not exists (select 1 from public.orders where id = p_order_id and company_id = p_company_id) then
    return null;
  end if;

  select coalesce(array_agg(fo.fattura_id), '{}') into v_fattura_ids
    from public.fattura_ordine fo
   where fo.ordine_id = p_order_id and fo.company_id = p_company_id;

  begin
    select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) into v_documenti_cliente
      from public.documenti_cliente_della_commessa(p_order_id) d;
  exception when others then
    v_documenti_cliente := null;  -- la pagina lo rilegge da sola
  end;

  if p_con_economia then
    v_economia := jsonb_build_object(
      'canonica', (select jsonb_build_object(
          'preventivo_contratto', m.preventivo_contratto, 'variazioni_approvate', m.variazioni_approvate,
          'preventivo_totale', m.preventivo_totale, 'costo_acquisti', m.costo_acquisti,
          'costo_materiali_magazzino', m.costo_materiali_magazzino, 'movimenti_magazzino_senza_costo', m.movimenti_magazzino_senza_costo,
          'costo_manodopera', m.costo_manodopera, 'costo_provvigioni', m.costo_provvigioni,
          'costo_rimborsi_km', m.costo_rimborsi_km, 'rimborsi_km_da_approvare', m.rimborsi_km_da_approvare,
          'numero_rimborsi_km_da_approvare', m.numero_rimborsi_km_da_approvare, 'costo_errori', m.costo_errori,
          'costo_diretto', m.costo_diretto, 'consuntivo', m.consuntivo, 'margine', m.margine, 'margine_perc', m.margine_perc)
        from public.economia_commesse(array[p_order_id]) m),
      'mezzi', (select jsonb_build_object('costo_mezzi_stimato', v.costo_mezzi_stimato, 'mezzi_usati', v.mezzi_usati,
          'giorni_mezzo', v.giorni_mezzo, 'mezzi_senza_costo', v.mezzi_senza_costo, 'dati_mezzi_visibili', v.dati_mezzi_visibili)
        from public.v_ordine_costi_mezzi_stimati v where v.order_id = p_order_id),
      'dipendenti', coalesce((select jsonb_agg(jsonb_build_object('total_cost', case when not v_senza_costi then e.total_cost end,
                 'cost_preventivo', case when not v_senza_costi then e.cost_preventivo end))
        from public.order_employees e where e.order_id = p_order_id), '[]'::jsonb),
      'squadre', coalesce((select jsonb_agg(jsonb_build_object('total_cost', case when not v_senza_costi then t.total_cost end, 'vat_rate', t.vat_rate))
        from public.order_external_teams t where t.order_id = p_order_id), '[]'::jsonb),
      'venditori', coalesce((select jsonb_agg(jsonb_build_object('commission_amount', s.commission_amount, 'deduction_amount', s.deduction_amount))
        from public.order_salespeople s where s.order_id = p_order_id), '[]'::jsonb),
      'errori', coalesce((select jsonb_agg(jsonb_build_object('amount', x.amount))
        from public.order_errors x where x.order_id = p_order_id), '[]'::jsonb)
    );
  end if;

  return jsonb_build_object(
    'stati', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'icon', s.icon, 'color', s.color,
                 'position', s.position, 'is_support_phase', s.is_support_phase) order by s.position)
        from public.order_statuses s where s.company_id = p_company_id), '[]'::jsonb),
    'fasi', coalesce((select jsonb_agg(jsonb_build_object('status', f.status, 'percentuale', f.percentuale))
        from public.order_work_phases f where f.order_id = p_order_id), '[]'::jsonb),
    'storia', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'status_id', h.status_id, 'changed_at', h.changed_at,
                 'changed_by', h.changed_by,
                 'status', case when s.id is null then null else jsonb_build_object('name', s.name, 'color', s.color) end)
                 order by h.changed_at desc)
        from public.order_status_history h left join public.order_statuses s on s.id = h.status_id
       where h.order_id = p_order_id), '[]'::jsonb),
    'allegati', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc, a.id)
        from public.order_attachments a where a.order_id = p_order_id), '[]'::jsonb),
    'prossima_attivita', (select jsonb_build_object('id', t.id, 'title', t.title, 'due_date', t.due_date, 'status', t.status,
                 'assigned_to', t.assigned_to,
                 'assigned', case when p.id is null then null else jsonb_build_object('first_name', p.first_name, 'last_name', p.last_name) end)
        from public.tasks t left join public.profiles p on p.id = t.assigned_to
       where t.company_id = p_company_id and t.order_id = p_order_id and t.status not in ('completata', 'in_attesa')
       order by t.due_date asc nulls last limit 1),
    'commessa', (select jsonb_build_object('id', o.id, 'workflow_kind', o.workflow_kind, 'parent_contract_id', o.parent_contract_id,
                 'intervention_reference', o.intervention_reference, 'order_code', o.order_code,
                 'percentuale_avanzamento', o.percentuale_avanzamento)
        from public.orders o where o.id = p_order_id),
    'impostazioni_fasi', (select jsonb_build_object('peso_media', c.peso_media, 'modello_fasi_predefinito', c.modello_fasi_predefinito,
                 'controlli_avvio', c.controlli_avvio)
        from public.company_fasi_settings c where c.company_id = p_company_id),
    'fatture_collegate', coalesce((select jsonb_agg(jsonb_build_object('id', fo.id, 'importo_associato', fo.importo_associato,
                 'fattura_id', fo.fattura_id, 'company_id', fo.company_id))
        from public.fattura_ordine fo where fo.ordine_id = p_order_id and fo.company_id = p_company_id), '[]'::jsonb),
    'fatture_dirette', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'numero', d.numero, 'data_emissione', d.data_emissione,
                 'stato', d.stato, 'tipo', d.tipo, 'totale_da_pagare', d.totale_da_pagare, 'totale_documento', d.totale_documento,
                 'company_id', d.company_id))
        from public.documenti_fiscali d where d.ordine_id = p_order_id and d.deleted_at is null and d.company_id = p_company_id), '[]'::jsonb),
    'fatture_da_collegamento', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'numero', d.numero, 'data_emissione', d.data_emissione,
                 'stato', d.stato, 'tipo', d.tipo, 'totale_da_pagare', d.totale_da_pagare, 'totale_documento', d.totale_documento))
        from public.documenti_fiscali d where d.id = any (v_fattura_ids) and d.deleted_at is null), '[]'::jsonb),
    'varianti', coalesce((select jsonb_agg(to_jsonb(v) order by v.numero_odv)
        from public.ordini_variazione v where v.order_id = p_order_id and v.company_id = p_company_id), '[]'::jsonb),
    'rate', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('fattura',
                 case when d.id is null then null else jsonb_build_object('id', d.id, 'numero', d.numero, 'stato', d.stato, 'importo_pagato', d.importo_pagato) end)
                 order by i.position)
        from public.order_installments i left join public.documenti_fiscali d on d.id = i.documento_fiscale_id
       where i.order_id = p_order_id), '[]'::jsonb),
    'materiali', case when v_senza_costi
      then coalesce((select jsonb_agg(to_jsonb(it) order by it.position)
        from public.order_items_senza_prezzi it where it.order_id = p_order_id), '[]'::jsonb)
      else coalesce((select jsonb_agg(to_jsonb(it) order by it.position)
        from public.order_items it where it.order_id = p_order_id), '[]'::jsonb) end,
    'accessi', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('profile',
                 case when p.id is null then null else jsonb_build_object('id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'email', p.email) end)
                 order by a.created_at)
        from public.order_campo_assignments a left join public.profiles p on p.id = a.user_id
       where a.order_id = p_order_id), '[]'::jsonb),
    'manodopera_presente', exists (select 1 from public.order_employees e where e.order_id = p_order_id and e.employee_id is not null)
                        or exists (select 1 from public.order_external_teams t where t.order_id = p_order_id and t.external_team_id is not null),
    'ticket', case when p_con_ticket then coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'subject', t.subject, 'status', t.status,
                 'priority', t.priority, 'tipo', t.tipo, 'created_at', t.created_at, 'data_intervento_prevista', t.data_intervento_prevista,
                 'a_pagamento', t.a_pagamento, 'pagato', t.pagato, 'importo_finale', t.importo_finale,
                 'importo_preventivato', t.importo_preventivato, 'merce_richiesta', t.merce_richiesta, 'motivo_gratuito', t.motivo_gratuito) order by t.created_at desc)
        from public.tickets t where t.order_id = p_order_id and t.company_id = p_company_id), '[]'::jsonb) end,
    'rapportini_da_approvare', (select count(*) from public.campo_rapportini r where r.order_id = p_order_id and r.stato = 'inviato'),
    'correzioni_da_approvare', (select count(*) from public.campo_timbrature_correzioni c where c.order_id = p_order_id and c.stato = 'in_attesa'),
    'bolle_da_verificare', (select count(*) from public.campo_acquisti a where a.order_id = p_order_id and a.stato = 'da_verificare'),
    'fasi_ufficio', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status,
                 'due_date', t.due_date, 'sort_order', t.sort_order) order by t.sort_order nulls last, t.created_at)
        from public.tasks t where t.order_id = p_order_id and t.activity_scope = 'ufficio'), '[]'::jsonb),
    'documenti_cliente', v_documenti_cliente,
    'economia', v_economia
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.elenco_commesse_dettagli(p_order_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_generic_plan'
AS $function$
declare
  v_materiali jsonb;
  v_senza_costi boolean := public.utente_senza_costi_ufficio();
begin
  if p_order_ids is null or cardinality(p_order_ids) = 0 then
    return jsonb_build_object('materiali', '[]'::jsonb, 'personale', '[]'::jsonb, 'squadre', '[]'::jsonb,
                              'venditori', '[]'::jsonb, 'fornitori', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_id', i.order_id, 'purchase_price', case when not v_senza_costi then i.purchase_price end, 'quantity', i.quantity,
           'vat_rate', i.vat_rate, 'supplier_id', i.supplier_id)), '[]'::jsonb)
    into v_materiali
    from public.order_items i
   where i.order_id = any (p_order_ids);

  return jsonb_build_object(
    'materiali', v_materiali,
    'personale', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', oe.order_id, 'total_cost', case when not v_senza_costi then oe.total_cost end, 'employee_id', oe.employee_id,
               'employee', case when e.id is null then null else jsonb_build_object('id', e.id, 'first_name', e.first_name, 'last_name', e.last_name) end))
        from public.order_employees oe
        left join public.employees e on e.id = oe.employee_id
       where oe.order_id = any (p_order_ids)), '[]'::jsonb),
    'squadre', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', ot.order_id, 'total_cost', case when not v_senza_costi then ot.total_cost end, 'vat_rate', ot.vat_rate,
               'external_team_id', ot.external_team_id,
               'external_team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name) end))
        from public.order_external_teams ot
        left join public.external_teams t on t.id = ot.external_team_id
       where ot.order_id = any (p_order_ids)), '[]'::jsonb),
    'venditori', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', os.order_id, 'commission_amount', os.commission_amount,
               'deduction_amount', os.deduction_amount, 'salesperson_id', os.salesperson_id,
               'salesperson', case when s.id is null then null else jsonb_build_object('id', s.id, 'first_name', s.first_name, 'last_name', s.last_name) end))
        from public.order_salespeople os
        left join public.salespeople s on s.id = os.salesperson_id
       where os.order_id = any (p_order_ids)), '[]'::jsonb),
    'fornitori', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name))
        from public.suppliers f
       where f.id in (select (m ->> 'supplier_id')::uuid from jsonb_array_elements(v_materiali) m
                       where m ->> 'supplier_id' is not null)), '[]'::jsonb)
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.magazzino_riepilogo(p_company_id uuid, p_warehouse_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with righe as (
    select oi.status, oi.order_id, case when (select public.utente_senza_costi_ufficio()) then 0
           else coalesce(oi.purchase_price, 0) * coalesce(oi.quantity, 0) end valore,
           coalesce(o.expected_date, o.work_start_date) posa
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
     where o.company_id = p_company_id
       and o.deleted_at is null
       and (p_warehouse_id is null or oi.destination_warehouse_id = p_warehouse_id)
  ),
  articoli as (
    select ws.*
      from public.warehouse_stock ws
     where ws.company_id = p_company_id
       and (p_warehouse_id is null or ws.warehouse_id = p_warehouse_id)
  ),
  arrivo as (
    select sum(greatest(coalesce(poi.quantity, 0) - coalesce(poi.quantity_received, 0), 0)) residuo,
           count(distinct poi.stock_item_id) articoli
      from public.purchase_order_items poi
      join public.purchase_orders po on po.id = poi.purchase_order_id
      join articoli a on a.id = poi.stock_item_id
     where po.status in ('inviato', 'confermato', 'parziale')
       and coalesce(poi.quantity, 0) > coalesce(poi.quantity_received, 0)
  )
  select jsonb_build_object(
    'righe', jsonb_build_object(
      'in_ritardo',   (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id)) from righe
                        where status not in ('in_magazzino', 'installato') and posa < (now() at time zone 'Europe/Rome')::date),
      'in_magazzino', (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'in_magazzino'),
      'ordinato',     (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'ordinato'),
      'da_ordinare',  (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'da_ordinare')
    ),
    'articoli', (select jsonb_build_object(
      'n', count(*),
      'con_giacenza', count(*) filter (where quantity > 0),
      -- valore: solo giacenze positive; un negativo è un errore da correggere, non merce che vale meno
      'valore', case when (select public.utente_senza_costi_ufficio()) then 0
        else coalesce(sum(quantity * coalesce(unit_cost, 0)) filter (where quantity > 0), 0) end,
      'senza_costo', count(*) filter (where quantity > 0 and coalesce(unit_cost, 0) = 0),
      'negativi', count(*) filter (where quantity < 0),
      -- stessa regola di get_low_stock_alerts: il disponibile (giacenza meno impegnato) sotto il minimo
      'sotto_scorta', count(*) filter (where min_stock_level > 0 and quantity_available < min_stock_level),
      'impegnato', coalesce(sum(quantity_reserved), 0)
    ) from articoli),
    'in_arrivo', (select jsonb_build_object('quantita', coalesce(residuo, 0), 'articoli', coalesce(articoli, 0)) from arrivo)
  );
$function$;
