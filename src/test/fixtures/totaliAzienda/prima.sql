-- Le funzioni che danno i totali dell'azienda com'erano in produzione il 24/12/2026, prima della migrazione
-- `totali_azienda_protetti`, e le tabelle che leggono: solo le colonne che nominano, senza vincoli e senza dati.
-- Serve a totaliAziendaProtetti.test.ts, che ci applica sopra la migrazione vera. È una fotografia: non si aggiorna.

create table public.anagrafiche_native (id uuid, company_id uuid, tipo text, ragione_sociale text, nome text, cognome text, partita_iva text, codice_fiscale text, email text, note text, tags text[], created_at timestamp with time zone, updated_at timestamp with time zone, fornitore_id uuid);
create table public.appointments (id uuid, company_id uuid, order_id uuid, title text, description text, appointment_date date, assigned_to uuid, appointment_type text, is_completed boolean, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, status text, contact_id uuid, is_blocked_slot boolean, meta_campaign_id text, meta_adset_id text, meta_ad_id text, fbc text, fbp text, last_capi_event_at timestamp with time zone, google_customer_id text, google_campaign_id text, google_ad_group_id text, google_ad_id text, gclid text, wbraid text, gbraid text, last_google_conversion_event_at timestamp with time zone, cancelled_at timestamp with time zone);
create table public.bank_accounts (id uuid, company_id uuid, account_type text, current_balance numeric(28,8), is_active boolean, display_name text, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.bank_transactions (id uuid, company_id uuid, booking_date date, amount numeric(15,2), description text, transaction_type text, status text, category text, note text, created_at timestamp with time zone, source text);
create table public.campaign_costs (id uuid, company_id uuid, source text, date date, spend_amount numeric, notes text, created_at timestamp with time zone);
create table public.cg_rimanenze_lavori (id uuid, company_id uuid, esercizio integer, importo numeric(14,2), fonte text, note text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone);
create table private.cg_rimanenze_lavori_mensili (company_id uuid, fine date, importo numeric(14,2), note text, updated_at timestamp with time zone);
create table public.company_acquisti_impostazioni (company_id uuid, updated_at timestamp with time zone, scadenzario_fatture_non_registrate boolean);
create table public.company_costs (id uuid, company_id uuid, name text, amount numeric, due_date date, is_paid boolean, paid_date date, category text, notes text, order_id uuid, created_at timestamp with time zone, updated_at timestamp with time zone, vat_rate numeric, supplier_id uuid, payment_method text, annullato_il timestamp with time zone);
create table public.company_governance_settings (company_id uuid, marginalita_soglia_perc numeric, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.contratti_documents (id uuid, company_id uuid, order_id uuid, numero_contratto text, status text, committente_nome text, oggetto_lavori text, importo_totale_eur numeric(15,2), ai_model_used text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.customer_ltv_snapshots (id uuid, company_id uuid, client_key text, client_display_name text, ordini_totali integer, fatturato_storico_eur numeric(15,2), ultimo_ordine_data date, primo_ordine_data date, giorni_dall_ultimo_ordine integer, frequenza_ordini_mesi numeric(6,2), ticket_medio_eur numeric(12,2), payment_delay_avg_gg integer, ltv_predetto_12m_eur numeric(12,2), ltv_predetto_24m_eur numeric(12,2), churn_risk text, azione_consigliata text, ai_model_used text, computed_at timestamp with time zone);
create table public.documenti_fiscali (id uuid, company_id uuid, tipo text, numero text, anno integer, data_emissione date, data_scadenza date, cliente_snapshot jsonb, stato text, sdi_stato text, righe jsonb, subtotale numeric(15,2), imponibile_totale numeric(15,2), iva_totale numeric(15,2), totale_documento numeric(15,2), totale_da_pagare numeric(15,2), importo_pagato numeric(15,2), pagato_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, deleted_at timestamp with time zone, fattura_ricevuta_id uuid);
create table public.fatture_ricevute (id uuid, company_id uuid, cedente_piva text, cedente_ragione_sociale text, tipo_documento text, numero_fattura text, data_fattura date, imponibile_totale numeric(12,2), iva_totale numeric(12,2), totale_documento numeric(12,2), righe jsonb, stato text, note text, created_at timestamp with time zone, updated_at timestamp with time zone, categoria_ai text, anomalie_rilevate jsonb, company_cost_id uuid, fornitore_id uuid, pagata_il date, piano_pagamento jsonb, netto_a_pagare numeric(14,2));
create table public.invoice_payments (id uuid, invoice_id uuid, company_id uuid, amount numeric(12,2), payment_date date, payment_method text, notes text, created_by uuid, created_at timestamp with time zone);
create table public.invoices (id uuid, company_id uuid, document_type text, status text, client_id uuid, client_company_name text, client_vat_number text, client_fiscal_code text, client_address text, issue_date date, due_date date, payment_date date, subtotal numeric(12,2), total numeric(12,2), paid_amount numeric(12,2), payment_method text, order_id uuid, notes text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, deleted_at timestamp with time zone, deleted_by uuid, piano_pagamento jsonb);
create table public.marketing_contacts (id uuid, company_id uuid, first_name text, last_name text, phone text, email text, company_name text, tags text[], notes text, source text, last_activity_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, assigned_to uuid, follower_id uuid, city text, call_center_id uuid, stato text, tipo text, ai_score integer, ai_score_tier text, deleted_at timestamp with time zone, deleted_by uuid, meta_campaign_id text, meta_adset_id text, meta_ad_id text, meta_lead_id text, fbc text, fbp text, last_capi_event_at timestamp with time zone, google_customer_id text, google_campaign_id text, google_ad_group_id text, google_ad_id text, gclid text, wbraid text, gbraid text, last_google_conversion_event_at timestamp with time zone, created_by uuid, fatturato numeric);
create table public.marketing_opportunities (id uuid, company_id uuid, contact_id uuid, pipeline_id uuid, stage_id uuid, name text, value numeric, status text, source text, assigned_to uuid, follower_id uuid, company_name text, notes text, created_at timestamp with time zone, updated_at timestamp with time zone, tags text[], call_center_id uuid, probability integer, expected_close_date date, loss_reason text, loss_notes text, next_action text, next_action_date date, lost_reason_category text, competitor_won text, stalled_notified_at timestamp with time zone, sales_velocity_snapshot jsonb, lost_reason text, deleted_at timestamp with time zone, deleted_by uuid, meta_campaign_id text, meta_adset_id text, meta_ad_id text, meta_lead_id text, fbc text, fbp text, last_capi_event_at timestamp with time zone, capi_purchase_sent_at timestamp with time zone, google_customer_id text, google_campaign_id text, google_ad_group_id text, google_ad_id text, gclid text, wbraid text, gbraid text, last_google_conversion_event_at timestamp with time zone, google_sale_sent_at timestamp with time zone, product_line_id uuid, package_id uuid, won_at timestamp with time zone, lost_at timestamp with time zone, last_activity_at timestamp with time zone, stage_changed_at timestamp with time zone, fv_progetto_id uuid, tipo_opportunita text, created_by uuid, stato_prima_eliminazione text, source_ref_table text, source_ref_id uuid);
create table public.marketing_pipeline_stages (id uuid, pipeline_id uuid, company_id uuid, name text, "position" integer, created_at timestamp with time zone);
create table public.metric_catalog (id text, name text, description text, category text, value_type text, default_aggregation text, allowed_aggregations text[], allowed_dimensions text[], sql_template text, requires_role text, is_active boolean, created_at timestamp with time zone);
create table public.movimenti_cassa_native (id uuid, company_id uuid, documento_id uuid, tipo text, data_movimento date, importo numeric(15,2), metodo text, riferimento text, note text, created_at timestamp with time zone);
create table public.note_credito_storni (id uuid, company_id uuid, nota_id uuid, fattura_id uuid, company_cost_id uuid, importo numeric(14,2), imponibile numeric(14,2), created_at timestamp with time zone);
create table public.order_external_teams (id uuid, order_id uuid, total_cost numeric, payment_date date, is_paid boolean, paid_date date, notes text, created_at timestamp with time zone, vat_rate numeric, quantita numeric);
create table public.order_installments (id uuid, order_id uuid, "position" integer, label text, type text, amount numeric, is_paid boolean, paid_date date, expected_date date, created_at timestamp with time zone, invoice_id uuid, documento_fiscale_id uuid);
create table public.order_items (id uuid, order_id uuid, name text, description text, quantity numeric(14,4), status text, "position" integer, created_at timestamp with time zone, updated_at timestamp with time zone, supplier_id uuid, purchase_price numeric, vat_rate numeric, is_paid boolean, paid_date date, payment_method text, deposit_amount numeric, deposit_paid boolean, balance_amount numeric, balance_paid boolean, balance_paid_date date, balance_expected_date date, notes text, categoria text, fulfillment_status text, riferimento text);
create table public.order_status_history (id uuid, order_id uuid, status_id uuid, changed_at timestamp with time zone);
create table public.order_statuses (id uuid, company_id uuid, name text, color text, "position" integer, created_at timestamp with time zone, is_support_phase boolean);
create table public.orders (id uuid, company_id uuid, customer_id uuid, current_status_id uuid, description text, total_amount numeric(10,2), deposit_amount numeric(10,2), balance_amount numeric(10,2), expected_date date, created_at timestamp with time zone, updated_at timestamp with time zone, deposit_2_amount numeric, financing_amount numeric, payment_type text, warehouse_arrival_date date, work_start_date date, work_end_date date, vat_rate numeric, deposit_paid boolean, deposit_2_paid boolean, balance_paid boolean, balance_paid_date date, balance_expected_date date, order_code text, financing_paid boolean, financing_cost numeric, assigned_to uuid, percentuale_avanzamento integer, client_name text, client_company text, indirizzo_lavori text, status text, deleted_at timestamp with time zone, deleted_by uuid, next_action text, next_action_date date, quote_number text, client_address text, created_by uuid, fulfillment_status text, workflow_kind text, fv_progetto_id uuid, order_type text, work_address text);
create table public.ordine_margine_stato (order_id uuid, company_id uuid, margine numeric(14,2), margine_perc numeric, semaforo text, ultima_causa text);
create table public.ordini_variazione (id uuid, company_id uuid, order_id uuid, titolo text, descrizione text, impatto_economico numeric(10,2), status text, created_by uuid, created_at timestamp with time zone);
create table public.prima_nota_entries (id uuid, company_id uuid, direction text, category text, description text, amount numeric(12,2), payment_method text, invoice_id uuid, order_id uuid, supplier_id uuid, cost_id uuid, scadenza_id uuid, auto_source text, notes text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, documento_fiscale_id uuid, installment_id uuid);
create table public.profiles (id uuid, company_id uuid, first_name text, last_name text, email text, phone text, created_at timestamp with time zone, updated_at timestamp with time zone, notes text, city text, deleted_at timestamp with time zone, deleted_by uuid);
create table public.purchase_orders (id uuid, company_id uuid, supplier_id uuid, status text, issue_date date, order_id uuid, subtotal numeric(12,2), total numeric(12,2), payment_method text, notes text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, sent_at timestamp with time zone);
create table public.quotes (id uuid, company_id uuid, quote_number text, status text, contact_id uuid, client_name text, client_company text, client_address text, client_fiscal_code text, client_vat_number text, title text, description text, notes text, expires_at timestamp with time zone, subtotal numeric(12,2), total numeric(12,2), sent_at timestamp with time zone, viewed_at timestamp with time zone, signed_at timestamp with time zone, refused_at timestamp with time zone, created_by uuid, assigned_to uuid, created_at timestamp with time zone, updated_at timestamp with time zone, indirizzo_lavori text, financing_amount numeric(12,2), deleted_at timestamp with time zone, deleted_by uuid, payment_method text, source text, customer_id uuid);
create table public.rate_fornitori (id uuid, company_id uuid, company_cost_id uuid, fattura_ricevuta_id uuid, numero integer, scadenza date, importo numeric(14,2), metodo text, stato text, pagata_il date, nota text, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.salespeople (id uuid, company_id uuid, first_name text, last_name text, email text, phone text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone, compensation_mode text, notes text);
create table public.scadenze (id uuid, company_id uuid, tipo text, direction text, description text, amount numeric(12,2), due_date date, status text, paid_amount numeric(12,2), paid_date date, payment_method text, invoice_id uuid, order_id uuid, supplier_id uuid, cost_id uuid, contact_id uuid, notes text, is_recurring boolean, recurrence_rule text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, order_item_id uuid, prima_nota_entry_id uuid, alert_days_before integer, alert_sent_at timestamp with time zone, is_auto_generated boolean, auto_source text, email_id uuid, email_documento_estratto_id uuid, is_previsionale boolean, ticket_id uuid, rata_numero integer, fattura_ricevuta_id uuid);
create table public.scadenze_date_concordate (scadenza_id uuid, company_id uuid, data_concordata date, updated_at timestamp with time zone);
create table public.scadenze_saldi_operativi (id uuid, company_id uuid, tipo text, direction text, description text, amount numeric(12,2), due_date date, status text, paid_amount numeric(12,2), paid_date date, payment_method text, invoice_id uuid, order_id uuid, supplier_id uuid, cost_id uuid, contact_id uuid, notes text, is_recurring boolean, recurrence_rule text, created_by uuid, created_at timestamp with time zone, updated_at timestamp with time zone, order_item_id uuid, prima_nota_entry_id uuid, alert_days_before integer, alert_sent_at timestamp with time zone, is_auto_generated boolean, auto_source text, email_id uuid, email_documento_estratto_id uuid, is_previsionale boolean, ticket_id uuid, rata_numero integer, fattura_ricevuta_id uuid, piano_nc_da_verificare boolean, credit_note_applied boolean, fattura_netto_canonico numeric, fattura_incassato_canonico numeric);
create table public.suppliers (id uuid, company_id uuid, name text, created_at timestamp with time zone, vat_rate numeric, city text, email text, phone text, notes text, payment_method text, is_active boolean, updated_at timestamp with time zone, tipo text);
create table public.tickets (id uuid, order_id uuid, company_id uuid, customer_id uuid, status text, created_at timestamp with time zone, updated_at timestamp with time zone, assigned_to uuid, category text, fonte text, tipo text, titolo text, descrizione text, created_by uuid, scadenza_id uuid, documento_fiscale_id uuid);
create table public.v_cg_lavori_in_corso (company_id uuid, order_id uuid, quote_number text, client_name text, status text, maturato numeric, fatturato numeric, lavori_in_corso numeric, anticipi numeric);
create table public.v_ordine_marginalita (id uuid, company_id uuid, order_code text, description text, preventivo_totale numeric, work_start_date date, work_end_date date, created_at timestamp with time zone, cliente_nome text, consuntivo numeric, margine numeric, margine_perc numeric, percentuale_avanzamento numeric);
create table public.warehouse_stock (id uuid, company_id uuid, name text, description text, quantity numeric, vat_rate numeric, supplier_id uuid, min_stock_level integer, created_at timestamp with time zone, updated_at timestamp with time zone);
create table public.whatsapp_messages (id uuid, company_id uuid, direction text, from_phone text, to_phone text, created_at timestamp with time zone, contact_id uuid);

-- Funzioni di servizio senza accessi, quelle vere.
CREATE OR REPLACE FUNCTION public._dashboard_parse_period(p_filters jsonb)
 RETURNS TABLE(from_ts timestamp with time zone, to_ts timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_period TEXT := COALESCE(p_filters->>'period', 'this_month');
  v_now TIMESTAMPTZ := NOW();
  v_a TEXT := p_filters->>'to';
  -- Un periodo chiuso finisce un istante PRIMA dell'inizio del successivo: le metriche su colonne
  -- data fanno BETWEEN v_from::date AND v_to::date, e con la fine sul confine il «mese scorso»
  -- prendeva anche il primo giorno di questo mese.
  v_istante CONSTANT INTERVAL := INTERVAL '1 microsecond';
BEGIN
  CASE v_period
    WHEN 'today'        THEN from_ts := date_trunc('day', v_now);  to_ts := v_now;
    WHEN 'yesterday'    THEN from_ts := date_trunc('day', v_now - INTERVAL '1 day'); to_ts := date_trunc('day', v_now) - v_istante;
    WHEN 'last_7_days'  THEN from_ts := v_now - INTERVAL '7 days';  to_ts := v_now;
    WHEN 'last_30_days' THEN from_ts := v_now - INTERVAL '30 days'; to_ts := v_now;
    WHEN 'last_90_days' THEN from_ts := v_now - INTERVAL '90 days'; to_ts := v_now;
    WHEN 'this_week'    THEN from_ts := date_trunc('week', v_now);  to_ts := v_now;
    WHEN 'this_month'   THEN from_ts := date_trunc('month', v_now); to_ts := v_now;
    WHEN 'last_month'   THEN from_ts := date_trunc('month', v_now) - INTERVAL '1 month';
                             to_ts   := date_trunc('month', v_now) - v_istante;
    WHEN 'this_quarter' THEN from_ts := date_trunc('quarter', v_now); to_ts := v_now;
    WHEN 'last_quarter' THEN from_ts := date_trunc('quarter', v_now) - INTERVAL '3 months';
                             to_ts   := date_trunc('quarter', v_now) - v_istante;
    WHEN 'this_year'    THEN from_ts := date_trunc('year', v_now);  to_ts := v_now;
    WHEN 'ytd'          THEN from_ts := date_trunc('year', v_now);  to_ts := v_now;
    WHEN 'last_year'    THEN from_ts := date_trunc('year', v_now) - INTERVAL '1 year';
                             to_ts   := date_trunc('year', v_now) - v_istante;
    WHEN 'custom'       THEN
      from_ts := COALESCE((p_filters->>'from')::TIMESTAMPTZ, date_trunc('month', v_now));
      -- «al 31/03» scritto come sola data vuol dire fino alla fine del 31, non fino alla mezzanotte.
      to_ts   := CASE
                   WHEN v_a IS NULL OR v_a = '' THEN v_now
                   WHEN v_a ~ '^\d{4}-\d{2}-\d{2}$' THEN v_a::date + INTERVAL '1 day' - v_istante
                   ELSE v_a::TIMESTAMPTZ
                 END;
    ELSE from_ts := date_trunc('month', v_now); to_ts := v_now;
  END CASE;
  RETURN NEXT;
END
$function$;
CREATE OR REPLACE FUNCTION public.commessa_varianti_approvate(p_order uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
 if current_user in ('authenticated', 'anon') then
  return (select coalesce(sum(coalesce(v.impatto_economico, 0)), 0)
            from public.ordini_variazione_visibili v
           where v.order_id = p_order and v.status = 'approvato');
 end if;
 return (select coalesce(sum(coalesce(v.impatto_economico, 0)), 0)
           from public.ordini_variazione v
          where v.order_id = p_order and v.status = 'approvato');
end $function$;
CREATE OR REPLACE FUNCTION public.documento_segno(p_tipo text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE p_tipo
    -- Crediti verso il cliente
    WHEN 'fattura'               THEN  1
    WHEN 'fattura_pa'            THEN  1
    WHEN 'fattura_riepilogativa' THEN  1
    WHEN 'nota_debito'           THEN  1
    -- Storno di un credito
    WHEN 'nota_credito'          THEN -1
    -- Non sono crediti verso nessuno: preventivi e proforme non impegnano, il
    -- DDT non è un documento di pagamento, e l'autofattura l'azienda la emette
    -- a sé stessa (inversione contabile), non a un cliente.
    ELSE 0
  END;
$function$;
CREATE OR REPLACE FUNCTION public.e_autofattura_ricevuta(p_tipo text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(p_tipo, '') in ('TD16', 'TD17', 'TD18', 'TD19', 'TD20', 'TD21', 'TD27', 'TD28', 'self_invoice')
$function$;
CREATE OR REPLACE FUNCTION public.metodo_da_codice_mp(p_mp text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
           when p_mp in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro') then p_mp
           when p_mp in ('MP01', 'MP04')                                 then 'contanti'
           when p_mp in ('MP02', 'MP03')                                 then 'assegno'
           when p_mp = 'MP05'                                            then 'bonifico'
           when p_mp = 'MP08'                                            then 'carta'
           when p_mp = 'MP12'                                            then 'riba'
           when p_mp in ('MP09', 'MP10', 'MP11', 'MP16', 'MP17',
                         'MP19', 'MP20', 'MP21')                         then 'rid'
           else null
         end
$function$;
CREATE OR REPLACE FUNCTION public.normalizza_stato_preventivo(p_stato text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$
  SELECT CASE lower(btrim(p_stato))
    WHEN 'bozza' THEN 'bozza'
    WHEN 'draft' THEN 'bozza'
    WHEN 'inviata' THEN 'inviata'
    WHEN 'inviato' THEN 'inviata'
    WHEN 'sent' THEN 'inviata'
    WHEN 'sent_to_client' THEN 'inviata'
    WHEN 'pending' THEN 'inviata'
    WHEN 'aperto' THEN 'inviata'
    WHEN 'aperta' THEN 'inviata'
    WHEN 'visto' THEN 'inviata'
    WHEN 'vista' THEN 'inviata'
    WHEN 'viewed' THEN 'inviata'
    WHEN 'visualizzata' THEN 'inviata'
    WHEN 'visualizzato' THEN 'inviata'
    WHEN 'accettata' THEN 'accettata'
    WHEN 'accettato' THEN 'accettata'
    WHEN 'accepted' THEN 'accettata'
    WHEN 'firmata' THEN 'accettata'
    WHEN 'firmato' THEN 'accettata'
    WHEN 'signed' THEN 'accettata'
    WHEN 'approvata' THEN 'accettata'
    WHEN 'approvato' THEN 'accettata'
    WHEN 'approved' THEN 'accettata'
    WHEN 'vinta' THEN 'accettata'
    WHEN 'vinto' THEN 'accettata'
    WHEN 'won' THEN 'accettata'
    WHEN 'rifiutata' THEN 'rifiutata'
    WHEN 'rifiutato' THEN 'rifiutata'
    WHEN 'rejected' THEN 'rifiutata'
    WHEN 'refused' THEN 'rifiutata'
    WHEN 'declined' THEN 'rifiutata'
    WHEN 'persa' THEN 'rifiutata'
    WHEN 'perso' THEN 'rifiutata'
    WHEN 'lost' THEN 'rifiutata'
    WHEN 'scaduta' THEN 'scaduta'
    WHEN 'scaduto' THEN 'scaduta'
    WHEN 'expired' THEN 'scaduta'
    WHEN 'convertita' THEN 'convertita'
    WHEN 'convertito' THEN 'convertita'
    WHEN 'converted' THEN 'convertita'
    WHEN 'annullata' THEN 'annullata'
    WHEN 'annullato' THEN 'annullata'
    WHEN 'cancelled' THEN 'annullata'
    WHEN 'canceled' THEN 'annullata'
    ELSE lower(btrim(p_stato))
  END;
$function$;

-- Le funzioni: la pubblica, la porta (guard), la copia ufficiale (raw) e quella coi permessi di chi chiama (rls).
CREATE OR REPLACE FUNCTION public.bot_avvisi_valuta(p_company_id uuid, p_regole jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_64275($1,$2); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_raw_rpc_64275($1,$2); ELSE RETURN public.commercial_guard_rpc_64275($1,$2); END IF;END $function$;
revoke all on function public.bot_avvisi_valuta(uuid,jsonb) from public; grant execute on function public.bot_avvisi_valuta(uuid,jsonb) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_64275(p_company_id uuid, p_regole jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_64275($1,$2); END $function$;
revoke all on function public.commercial_guard_rpc_64275(uuid,jsonb) from public; grant execute on function public.commercial_guard_rpc_64275(uuid,jsonb) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_64275(p_company_id uuid, p_regole jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cfg as (
    select
      coalesce((p_regole->>'fattura_scaduta')::boolean, true)  as f_fatt,
      coalesce((p_regole->>'preventivo_fermo')::boolean, true)  as f_prev,
      coalesce((p_regole->>'sotto_scorta')::boolean, true)      as f_scorta,
      greatest(coalesce((p_regole->>'preventivo_giorni')::int, 3), 1) as prev_giorni
  )
  select jsonb_build_object(
    'fatture_scadute', case when (select f_fatt from cfg) then coalesce((
      select jsonb_agg(x) from (
        select i.id, o.order_code, o.client_name, i.label, i.amount,
               (current_date - i.expected_date) as giorni
        from public.order_installments i
        join public.orders o on o.id = i.order_id
        where o.company_id = p_company_id and o.deleted_at is null
          and coalesce(i.is_paid, false) = false
          and i.expected_date is not null and i.expected_date < current_date
        order by i.amount desc
        limit 8
      ) x
    ), '[]'::jsonb) else '[]'::jsonb end,

    'preventivi_fermi', case when (select f_prev from cfg) then coalesce((
      select jsonb_agg(y) from (
        select q.id, q.quote_number, q.client_name, q.total,
               (current_date - q.viewed_at::date) as giorni
        from public.quotes q
        where q.company_id = p_company_id and q.deleted_at is null
          and q.viewed_at is not null and q.signed_at is null and q.refused_at is null
          and coalesce(q.status,'') not in ('accettata','accettato','convertita','rifiutata','refused','scaduta','scaduto')
          and q.viewed_at::date <= current_date - (select prev_giorni from cfg)
        order by (current_date - q.viewed_at::date) desc
        limit 8
      ) y
    ), '[]'::jsonb) else '[]'::jsonb end,

    'sotto_scorta', case when (select f_scorta from cfg) then (
      select jsonb_build_object(
        'n', count(*),
        'items', coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'quantita', q, 'minimo', m))
                          filter (where rn <= 6), '[]'::jsonb)
      )
      from (
        select coalesce(w.name, 'articolo') as nome,
               coalesce(w.quantity, 0) as q,
               coalesce(w.min_stock_level, 0) as m,
               row_number() over (order by (coalesce(w.min_stock_level,0) - coalesce(w.quantity,0)) desc) as rn
        from public.warehouse_stock w
        where w.company_id = p_company_id
          and coalesce(w.quantity, 0) < coalesce(w.min_stock_level, 0)
          and coalesce(w.min_stock_level, 0) > 0
      ) z
    ) else jsonb_build_object('n', 0, 'items', '[]'::jsonb) end
  );
$function$;
revoke all on function private.commercial_raw_rpc_64275(uuid,jsonb) from public; grant execute on function private.commercial_raw_rpc_64275(uuid,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_64275(p_company_id uuid, p_regole jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with cfg as (
    select
      coalesce((p_regole->>'fattura_scaduta')::boolean, true)  as f_fatt,
      coalesce((p_regole->>'preventivo_fermo')::boolean, true)  as f_prev,
      coalesce((p_regole->>'sotto_scorta')::boolean, true)      as f_scorta,
      greatest(coalesce((p_regole->>'preventivo_giorni')::int, 3), 1) as prev_giorni
  )
  select jsonb_build_object(
    'fatture_scadute', case when (select f_fatt from cfg) then coalesce((
      select jsonb_agg(x) from (
        select i.id, o.order_code, o.client_name, i.label, i.amount,
               (current_date - i.expected_date) as giorni
        from public.order_installments i
        join public.orders o on o.id = i.order_id
        where o.company_id = p_company_id and o.deleted_at is null
          and coalesce(i.is_paid, false) = false
          and i.expected_date is not null and i.expected_date < current_date
        order by i.amount desc
        limit 8
      ) x
    ), '[]'::jsonb) else '[]'::jsonb end,

    'preventivi_fermi', case when (select f_prev from cfg) then coalesce((
      select jsonb_agg(y) from (
        select q.id, q.quote_number, q.client_name, q.total,
               (current_date - q.viewed_at::date) as giorni
        from public.quotes q
        where q.company_id = p_company_id and q.deleted_at is null
          and q.viewed_at is not null and q.signed_at is null and q.refused_at is null
          and coalesce(q.status,'') not in ('accettata','accettato','convertita','rifiutata','refused','scaduta','scaduto')
          and q.viewed_at::date <= current_date - (select prev_giorni from cfg)
        order by (current_date - q.viewed_at::date) desc
        limit 8
      ) y
    ), '[]'::jsonb) else '[]'::jsonb end,

    'sotto_scorta', case when (select f_scorta from cfg) then (
      select jsonb_build_object(
        'n', count(*),
        'items', coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'quantita', q, 'minimo', m))
                          filter (where rn <= 6), '[]'::jsonb)
      )
      from (
        select coalesce(w.name, 'articolo') as nome,
               coalesce(w.quantity, 0) as q,
               coalesce(w.min_stock_level, 0) as m,
               row_number() over (order by (coalesce(w.min_stock_level,0) - coalesce(w.quantity,0)) desc) as rn
        from public.warehouse_stock w
        where w.company_id = p_company_id
          and coalesce(w.quantity, 0) < coalesce(w.min_stock_level, 0)
          and coalesce(w.min_stock_level, 0) > 0
      ) z
    ) else jsonb_build_object('n', 0, 'items', '[]'::jsonb) end
  );
$function$;
revoke all on function private.commercial_rls_rpc_64275(uuid,jsonb) from public; grant execute on function private.commercial_rls_rpc_64275(uuid,jsonb) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.calculate_order_salesperson_commission(p_order_id uuid, p_salesperson_id uuid, p_commission_type text, p_commission_value numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_136060($1,$2,$3,$4); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$2]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_136060($1,$2,$3,$4); ELSE RETURN public.commercial_guard_rpc_136060($1,$2,$3,$4); END IF;END $function$;
revoke all on function public.calculate_order_salesperson_commission(uuid,uuid,text,numeric) from public; grant execute on function public.calculate_order_salesperson_commission(uuid,uuid,text,numeric) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_136060(p_order_id uuid, p_salesperson_id uuid, p_commission_type text, p_commission_value numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$2]::uuid[]);RETURN private.commercial_raw_rpc_136060($1,$2,$3,$4); END $function$;
revoke all on function public.commercial_guard_rpc_136060(uuid,uuid,text,numeric) from public; grant execute on function public.commercial_guard_rpc_136060(uuid,uuid,text,numeric) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_136060(p_order_id uuid, p_salesperson_id uuid, p_commission_type text, p_commission_value numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order RECORD;
  v_salesperson RECORD;
  v_vat_rate NUMERIC;
  v_collected_gross NUMERIC := 0;
  v_collected_net NUMERIC := 0;
  v_installment_count INTEGER := 0;
BEGIN
  SELECT
    id, company_id, total_amount, vat_rate,
    deposit_amount, deposit_paid,
    deposit_2_amount, deposit_2_paid,
    balance_amount, balance_paid,
    financing_amount, financing_paid,
    financing_cost
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  SELECT id, company_id, compensation_mode
  INTO v_salesperson
  FROM public.salespeople
  WHERE id = p_salesperson_id;

  IF v_salesperson.id IS NULL THEN
    RAISE EXCEPTION 'salesperson_not_found';
  END IF;

  IF v_salesperson.company_id <> v_order.company_id THEN
    RAISE EXCEPTION 'salesperson_company_mismatch';
  END IF;

  IF COALESCE(v_salesperson.compensation_mode, 'only_commission') = 'fixed_only' THEN
    RETURN 0;
  END IF;

  IF p_commission_type = 'fixed' THEN
    RETURN ROUND(COALESCE(p_commission_value, 0), 2);
  END IF;

  IF p_commission_type = 'percentage_sold' THEN
    RETURN ROUND((COALESCE(v_order.total_amount, 0) + public.commessa_varianti_approvate(p_order_id)) * COALESCE(p_commission_value, 0) / 100, 2);
  END IF;

  IF p_commission_type = 'percentage_collected' THEN
    v_vat_rate := COALESCE(v_order.vat_rate, 22);

    -- Incassato con la regola della scheda commessa; la rata della finanziaria resta fuori.
    SELECT COALESCE(SUM(x.importo), 0) INTO v_collected_gross
      FROM public.rate_incassi(v_order.company_id) x
      LEFT JOIN public.rate_importi(v_order.company_id) ri ON ri.installment_id = x.installment_id
     WHERE x.order_id = p_order_id AND COALESCE(ri.type, '') <> 'financing';

    v_collected_net := v_collected_gross / (1 + v_vat_rate / 100);
    RETURN ROUND(v_collected_net * COALESCE(p_commission_value, 0) / 100, 2);
  END IF;

  RETURN 0;
END;
$function$;
revoke all on function private.commercial_raw_rpc_136060(uuid,uuid,text,numeric) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_136060(p_order_id uuid, p_salesperson_id uuid, p_commission_type text, p_commission_value numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order RECORD;
  v_salesperson RECORD;
  v_vat_rate NUMERIC;
  v_collected_gross NUMERIC := 0;
  v_collected_net NUMERIC := 0;
  v_installment_count INTEGER := 0;
BEGIN
  SELECT
    id, company_id, total_amount, vat_rate
  INTO v_order
  FROM public.orders_visibili
  WHERE id = p_order_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  SELECT id, company_id, compensation_mode
  INTO v_salesperson
  FROM public.salespeople
  WHERE id = p_salesperson_id;

  IF v_salesperson.id IS NULL THEN
    RAISE EXCEPTION 'salesperson_not_found';
  END IF;

  IF v_salesperson.company_id <> v_order.company_id THEN
    RAISE EXCEPTION 'salesperson_company_mismatch';
  END IF;

  IF COALESCE(v_salesperson.compensation_mode, 'only_commission') = 'fixed_only' THEN
    RETURN 0;
  END IF;

  IF p_commission_type = 'fixed' THEN
    RETURN ROUND(COALESCE(p_commission_value, 0), 2);
  END IF;

  IF p_commission_type = 'percentage_sold' THEN
    IF NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'amounts')::boolean,false) THEN RAISE EXCEPTION 'Permesso importi commessa richiesto' USING ERRCODE='42501';END IF;
    RETURN ROUND((COALESCE(v_order.total_amount, 0) + public.commessa_varianti_approvate(p_order_id)) * COALESCE(p_commission_value, 0) / 100, 2);
  END IF;

  IF p_commission_type = 'percentage_collected' THEN
    IF NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'amounts')::boolean,false) OR NOT coalesce((private.office_diritti_commessa_visibile(v_order.company_id)->>'payments')::boolean,false) THEN RAISE EXCEPTION 'Permessi importi e incassi commessa richiesti' USING ERRCODE='42501';END IF;
    v_vat_rate := COALESCE(v_order.vat_rate, 22);

    -- Incassato con la regola della scheda commessa; la rata della finanziaria resta fuori.
    SELECT COALESCE(SUM(x.importo), 0) INTO v_collected_gross
      FROM private.rate_incassi(v_order.company_id) x
      LEFT JOIN private.rate_importi(v_order.company_id) ri ON ri.installment_id = x.installment_id
     WHERE x.order_id = p_order_id AND COALESCE(ri.type, '') <> 'financing';

    v_collected_net := v_collected_gross / (1 + v_vat_rate / 100);
    RETURN ROUND(v_collected_net * COALESCE(p_commission_value, 0) / 100, 2);
  END IF;

  RETURN 0;
END;
$function$;
revoke all on function private.commercial_rls_rpc_136060(uuid,uuid,text,numeric) from public; grant execute on function private.commercial_rls_rpc_136060(uuid,uuid,text,numeric) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cg_get_aging(p_company_id uuid DEFAULT NULL::uuid, p_direction text DEFAULT 'out'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_95293($1,$2); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_95293($1,$2); ELSE RETURN public.commercial_guard_rpc_95293($1,$2); END IF;END $function$;
revoke all on function public.cg_get_aging(uuid,text) from public; grant execute on function public.cg_get_aging(uuid,text) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_95293(p_company_id uuid DEFAULT NULL::uuid, p_direction text DEFAULT 'out'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_95293($1,$2); END $function$;
revoke all on function public.commercial_guard_rpc_95293(uuid,text) from public; grant execute on function public.commercial_guard_rpc_95293(uuid,text) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_95293(p_company_id uuid DEFAULT NULL::uuid, p_direction text DEFAULT 'out'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company uuid := coalesce(p_company_id, public.get_my_company_id());
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_direction text := CASE lower(p_direction) WHEN 'in' THEN 'entrata' WHEN 'out' THEN 'uscita' ELSE lower(p_direction) END;
  v_result jsonb;
BEGIN
  PERFORM public._cg_assert_lettura(p_company_id);
  IF v_company IS NULL OR (v_company IS DISTINCT FROM public.get_my_company_id()
      AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF v_direction IS NULL OR v_direction NOT IN ('entrata','uscita') THEN
    RAISE EXCEPTION 'Direzione scadenza non valida' USING ERRCODE = '22023';
  END IF;

  WITH dovuto AS (
    SELECT s.id, s.description, s.due_date, s.amount - coalesce(s.paid_amount,0) AS residuo,
           s.supplier_id, s.contact_id,
           CASE WHEN s.due_date IS NULL THEN 'senza_data'
                WHEN s.due_date >= v_oggi THEN 'a_scadere'
                WHEN s.due_date >= v_oggi - 30 THEN 'sc_30'
                WHEN s.due_date >= v_oggi - 60 THEN 'sc_60'
                WHEN s.due_date >= v_oggi - 90 THEN 'sc_90'
                ELSE 'sc_oltre' END AS fascia
      FROM public.scadenzario_fonti(v_company) s
     WHERE s.company_id = v_company AND s.direction = v_direction
       AND lower(coalesce(s.status::text,'')) IN ('da_pagare','parziale','pending','partial','unpaid','overdue')
       AND s.amount > coalesce(s.paid_amount,0)
  ), fasce AS (
    SELECT fascia, sum(residuo) AS totale FROM dovuto GROUP BY fascia
  ), righe AS (
    SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'descrizione', d.description, 'due_date', d.due_date, 'residuo', d.residuo, 'fascia', d.fascia,
      'controparte', coalesce(s.name, c.company_name, nullif(concat_ws(' ', c.first_name, c.last_name),''))
    ) ORDER BY d.due_date NULLS LAST, d.id) AS elenco
    FROM dovuto d
    LEFT JOIN public.suppliers s ON s.id = d.supplier_id AND s.company_id = v_company
    LEFT JOIN public.marketing_contacts c ON c.id = d.contact_id AND c.company_id = v_company
  )
  SELECT jsonb_build_object(
    'direction', p_direction, 'totale', coalesce(sum(residuo),0), 'n_aperte', count(*),
    'totale_scaduto', coalesce(sum(residuo) FILTER (WHERE due_date < v_oggi),0),
    'n_scadute', count(*) FILTER (WHERE due_date < v_oggi),
    'fasce', '{"a_scadere":0,"senza_data":0,"sc_30":0,"sc_60":0,"sc_90":0,"sc_oltre":0}'::jsonb
      || coalesce((SELECT jsonb_object_agg(fascia, totale) FROM fasce),'{}'::jsonb),
    'righe', coalesce((SELECT elenco FROM righe),'[]'::jsonb)
  ) INTO v_result FROM dovuto;
  RETURN v_result;
END $function$;
revoke all on function private.commercial_raw_rpc_95293(uuid,text) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_95293(p_company_id uuid DEFAULT NULL::uuid, p_direction text DEFAULT 'out'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_company uuid := coalesce(p_company_id, public.get_my_company_id());
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_direction text := CASE lower(p_direction) WHEN 'in' THEN 'entrata' WHEN 'out' THEN 'uscita' ELSE lower(p_direction) END;
  v_result jsonb;
BEGIN
  PERFORM private._cg_assert_lettura(p_company_id);
  IF v_company IS NULL OR (v_company IS DISTINCT FROM public.get_my_company_id()
      AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF v_direction IS NULL OR v_direction NOT IN ('entrata','uscita') THEN
    RAISE EXCEPTION 'Direzione scadenza non valida' USING ERRCODE = '22023';
  END IF;

  WITH dovuto AS (
    SELECT s.id, s.description, s.due_date, s.amount - coalesce(s.paid_amount,0) AS residuo,
           s.supplier_id, s.contact_id,
           CASE WHEN s.due_date IS NULL THEN 'senza_data'
                WHEN s.due_date >= v_oggi THEN 'a_scadere'
                WHEN s.due_date >= v_oggi - 30 THEN 'sc_30'
                WHEN s.due_date >= v_oggi - 60 THEN 'sc_60'
                WHEN s.due_date >= v_oggi - 90 THEN 'sc_90'
                ELSE 'sc_oltre' END AS fascia
      FROM public.scadenzario_fonti(v_company) s
     WHERE s.company_id = v_company AND s.direction = v_direction
       AND lower(coalesce(s.status::text,'')) IN ('da_pagare','parziale','pending','partial','unpaid','overdue')
       AND s.amount > coalesce(s.paid_amount,0)
  ), fasce AS (
    SELECT fascia, sum(residuo) AS totale FROM dovuto GROUP BY fascia
  ), righe AS (
    SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'descrizione', d.description, 'due_date', d.due_date, 'residuo', d.residuo, 'fascia', d.fascia,
      'controparte', coalesce(s.name, c.company_name, nullif(concat_ws(' ', c.first_name, c.last_name),''))
    ) ORDER BY d.due_date NULLS LAST, d.id) AS elenco
    FROM dovuto d
    LEFT JOIN public.suppliers s ON s.id = d.supplier_id AND s.company_id = v_company
    LEFT JOIN public.marketing_contacts c ON c.id = d.contact_id AND c.company_id = v_company
  )
  SELECT jsonb_build_object(
    'direction', p_direction, 'totale', coalesce(sum(residuo),0), 'n_aperte', count(*),
    'totale_scaduto', coalesce(sum(residuo) FILTER (WHERE due_date < v_oggi),0),
    'n_scadute', count(*) FILTER (WHERE due_date < v_oggi),
    'fasce', '{"a_scadere":0,"senza_data":0,"sc_30":0,"sc_60":0,"sc_90":0,"sc_oltre":0}'::jsonb
      || coalesce((SELECT jsonb_object_agg(fascia, totale) FROM fasce),'{}'::jsonb),
    'righe', coalesce((SELECT elenco FROM righe),'[]'::jsonb)
  ) INTO v_result FROM dovuto;
  RETURN v_result;
END $function$;
revoke all on function private.commercial_rls_rpc_95293(uuid,text) from public; grant execute on function private.commercial_rls_rpc_95293(uuid,text) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cg_lavori_in_corso(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1152706($1,$2); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1152706($1,$2); ELSE RETURN public.commercial_guard_rpc_1152706($1,$2); END IF;END $function$;
revoke all on function public.cg_lavori_in_corso(uuid,integer) from public; grant execute on function public.cg_lavori_in_corso(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1152706(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_1152706($1,$2); END $function$;
revoke all on function public.commercial_guard_rpc_1152706(uuid,integer) from public; grant execute on function public.commercial_guard_rpc_1152706(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1152706(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid;
  v_con_base integer := 0;
  v_maturato numeric(14,2) := 0;
  v_fatturato numeric(14,2) := 0;
  v_lavori numeric(14,2) := 0;
  v_anticipi numeric(14,2) := 0;
  v_senza_base integer := 0;
  v_valore_senza_base numeric(14,2) := 0;
  v_rim_anno numeric(14,2);
  v_rim_prec numeric(14,2);
begin
  perform public._cg_assert_lettura(p_company_id);
  v_company_id := coalesce(p_company_id, public.get_my_company_id());
  if v_company_id is null then
    raise exception 'company_id non risolvibile';
  end if;
  if v_company_id is distinct from public.get_my_company_id()
     and not public.has_role(auth.uid(), 'super_admin'::public.app_role) then
    raise exception 'Accesso negato: company_id non autorizzato';
  end if;

  perform private.fattura_collisioni_verifica_finanza(v_company_id);
  select count(*), coalesce(sum(maturato), 0), coalesce(sum(fatturato), 0),
         coalesce(sum(lavori_in_corso), 0), coalesce(sum(anticipi), 0)
    into v_con_base, v_maturato, v_fatturato, v_lavori, v_anticipi
    from public.v_cg_lavori_in_corso
   where company_id = v_company_id;

  select count(*), coalesce(sum(coalesce(o.total_amount, 0)), 0)
    into v_senza_base, v_valore_senza_base
    from orders o
   where o.company_id = v_company_id
     and o.deleted_at is null
     and coalesce(o.status, '') <> 'bozza'
     and coalesce(o.total_amount, 0) > 0
     and not exists (
       select 1 from public.v_cg_lavori_in_corso l where l.order_id = o.id
     );

  select importo into v_rim_anno
    from cg_rimanenze_lavori
   where company_id = v_company_id and esercizio = p_anno;

  select importo into v_rim_prec
    from cg_rimanenze_lavori
   where company_id = v_company_id and esercizio = p_anno - 1;

  return jsonb_build_object(
    'anno', p_anno,
    'commesse_misurate', v_con_base,
    'maturato', v_maturato,
    'fatturato', v_fatturato,
    'lavori_in_corso', v_lavori,
    'anticipi', v_anticipi,
    'commesse_senza_avanzamento', v_senza_base,
    'valore_senza_avanzamento', v_valore_senza_base,
    'rimanenza_registrata', v_rim_anno,
    'rimanenza_iniziale', v_rim_prec,
    'ultime_rimanenze', coalesce((
      SELECT jsonb_agg(jsonb_build_object('mese',extract(month FROM r.fine)::int,'importo',r.importo) ORDER BY r.fine)
      FROM private.cg_rimanenze_lavori_mensili r
      WHERE r.company_id=v_company_id AND r.fine>=make_date(p_anno,1,1) AND r.fine<make_date(p_anno,12,1)
    ),'[]'::jsonb),
    'variazione_nel_ce', public.cg_variazione_lavori_in_corso(v_company_id, p_anno)
  );
end;
$function$;
revoke all on function private.commercial_raw_rpc_1152706(uuid,integer) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1152706(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid;
  v_con_base integer := 0;
  v_maturato numeric(14,2) := 0;
  v_fatturato numeric(14,2) := 0;
  v_lavori numeric(14,2) := 0;
  v_anticipi numeric(14,2) := 0;
  v_senza_base integer := 0;
  v_valore_senza_base numeric(14,2) := 0;
  v_rim_anno numeric(14,2);
  v_rim_prec numeric(14,2);
begin
  perform private._cg_assert_lettura(p_company_id);
  v_company_id := coalesce(p_company_id, public.get_my_company_id());
  if v_company_id is null then
    raise exception 'company_id non risolvibile';
  end if;
  if v_company_id is distinct from public.get_my_company_id()
     and not public.has_role(auth.uid(), 'super_admin'::public.app_role) then
    raise exception 'Accesso negato: company_id non autorizzato';
  end if;

  perform private.fattura_collisioni_verifica_lettura(v_company_id,'ce');
  select count(*), coalesce(sum(maturato), 0), coalesce(sum(fatturato), 0),
         coalesce(sum(lavori_in_corso), 0), coalesce(sum(anticipi), 0)
    into v_con_base, v_maturato, v_fatturato, v_lavori, v_anticipi
    from public.v_cg_lavori_in_corso
   where company_id = v_company_id;

  select count(*), coalesce(sum(coalesce(o.total_amount, 0)), 0)
    into v_senza_base, v_valore_senza_base
    from public.orders_visibili o
   where o.company_id = v_company_id
     and o.deleted_at is null
     and coalesce(o.status, '') <> 'bozza'
     and coalesce(o.total_amount, 0) > 0
     and not exists (
       select 1 from public.v_cg_lavori_in_corso l where l.order_id = o.id
     );

  select importo into v_rim_anno
    from cg_rimanenze_lavori
   where company_id = v_company_id and esercizio = p_anno;

  select importo into v_rim_prec
    from cg_rimanenze_lavori
   where company_id = v_company_id and esercizio = p_anno - 1;

  return jsonb_build_object(
    'anno', p_anno,
    'commesse_misurate', v_con_base,
    'maturato', v_maturato,
    'fatturato', v_fatturato,
    'lavori_in_corso', v_lavori,
    'anticipi', v_anticipi,
    'commesse_senza_avanzamento', v_senza_base,
    'valore_senza_avanzamento', v_valore_senza_base,
    'rimanenza_registrata', v_rim_anno,
    'rimanenza_iniziale', v_rim_prec,
    'ultime_rimanenze', coalesce((
      SELECT jsonb_agg(jsonb_build_object('mese',extract(month FROM r.fine)::int,'importo',r.importo) ORDER BY r.fine)
      FROM private.cg_rimanenze_lavori_mensili r
      WHERE r.company_id=v_company_id AND r.fine>=make_date(p_anno,1,1) AND r.fine<make_date(p_anno,12,1)
    ),'[]'::jsonb),
    'variazione_nel_ce', private.cg_variazione_lavori_in_corso(v_company_id, p_anno)
  );
end;
$function$;
revoke all on function private.commercial_rls_rpc_1152706(uuid,integer) from public; grant execute on function private.commercial_rls_rpc_1152706(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commessa_incassi(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_957954($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_957954($1); ELSE RETURN public.commercial_guard_rpc_957954($1); END IF;END $function$;
revoke all on function public.commessa_incassi(uuid) from public; grant execute on function public.commessa_incassi(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_957954(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_957954($1); END $function$;
revoke all on function public.commercial_guard_rpc_957954(uuid) from public; grant execute on function public.commercial_guard_rpc_957954(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_957954(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_company is null then return null; end if;
  if auth.uid() is not null and (public.utente_bloccato()
     or not coalesce(public.user_can_access_company(v_company), false)
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', v_company), false)) then
    raise exception 'Non puoi vedere gli incassi di questa commessa.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'incassato', coalesce((select round(sum(x.importo), 2) from public.rate_incassi(v_company) x where x.order_id = p_order), 0),
    'da_incassare', coalesce((select round(sum(x.residuo), 2) from public.rate_da_incassare(v_company) x where x.order_id = p_order), 0),
    'scaduto', coalesce((select round(sum(x.residuo), 2) from public.rate_da_incassare(v_company) x
                          where x.order_id = p_order and not x.finanziamento and x.expected_date < current_date), 0));
end $function$;
revoke all on function private.commercial_raw_rpc_957954(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_957954(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_company is null then return null; end if;
  if auth.uid() is not null and (public.utente_bloccato()
     or not coalesce(public.user_can_access_company(v_company), false)
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', v_company), false)) then
    raise exception 'Non puoi vedere gli incassi di questa commessa.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'incassato', coalesce((select round(sum(x.importo), 2) from private.rate_incassi(v_company) x where x.order_id = p_order), 0),
    'da_incassare', coalesce((select round(sum(x.residuo), 2) from private.rate_da_incassare(v_company) x where x.order_id = p_order), 0),
    'scaduto', coalesce((select round(sum(x.residuo), 2) from private.rate_da_incassare(v_company) x
                          where x.order_id = p_order and not x.finanziamento and x.expected_date < current_date), 0));
end $function$;
revoke all on function private.commercial_rls_rpc_957954(uuid) from public; grant execute on function private.commercial_rls_rpc_957954(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cruscotto_indicatori(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_983292($1); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_983292($1); ELSE RETURN public.commercial_guard_rpc_983292($1); END IF;END $function$;
revoke all on function public.cruscotto_indicatori(uuid) from public; grant execute on function public.cruscotto_indicatori(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_983292(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_983292($1); END $function$;
revoke all on function public.commercial_guard_rpc_983292(uuid) from public; grant execute on function public.commercial_guard_rpc_983292(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_983292(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_risultato jsonb;
begin
  perform public.assert_company_access(p_company_id);
  if not public.puo_vedere_metrica(p_company_id, 'finanza') then
    raise exception 'Non hai il permesso di vedere il cruscotto' using errcode = '42501';
  end if;

  perform private.fattura_collisioni_verifica_finanza(p_company_id);
  with app as (
    select d.data_emissione as giorno,
           d.totale_documento as totale,
           case when d.tipo = 'nota_credito' then -1 else 1 end
             * coalesce(d.imponibile_totale, d.subtotale, d.totale_documento - coalesce(d.iva_totale, 0), 0) as imponibile,
           coalesce(nullif(d.cliente_snapshot ->> 'partita_iva', ''), nullif(d.cliente_snapshot ->> 'codice_fiscale', ''),
                    lower(coalesce(nullif(d.cliente_snapshot ->> 'ragione_sociale', ''),
                                   btrim(concat_ws(' ', d.cliente_snapshot ->> 'nome', d.cliente_snapshot ->> 'cognome'))))) as cliente,
           coalesce(nullif(d.cliente_snapshot ->> 'ragione_sociale', ''),
                    nullif(btrim(concat_ws(' ', d.cliente_snapshot ->> 'nome', d.cliente_snapshot ->> 'cognome')), '')) as nome
      from documenti_fiscali d
     where d.company_id = p_company_id and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')
       and upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'
       and coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')
       and d.data_emissione > v_oggi - 365 and d.data_emissione <= v_oggi
  ), importate as (
    select case when i.document_type = 'credit_note' then -1 else 1 end
             * coalesce(i.subtotal, i.total, 0) as imponibile,
           coalesce(i.client_id::text, nullif(i.client_vat_number, ''), nullif(i.client_fiscal_code, ''), lower(i.client_company_name)) as cliente,
           i.client_company_name as nome
      from invoices i
     where i.company_id = p_company_id and i.deleted_at is null
       and coalesce(i.document_type, 'invoice') in ('invoice', 'credit_note')
       and coalesce(i.status, '') not in ('draft', 'bozza', 'cancelled')
       and i.issue_date > v_oggi - 365 and i.issue_date <= v_oggi
  ), fatture as (
    select imponibile, cliente, nome from app
    union all
    select imponibile, cliente, nome from importate
  ), per_cliente as (
    select coalesce(cliente, '—') as cliente, max(nome) as nome, sum(imponibile) as totale
      from fatture group by 1
  ), commesse as (
    select o.id, o.created_at, o.work_end_date, o.expected_date, o.current_status_id, o.status, o.fulfillment_status,
           coalesce(o.percentuale_avanzamento, 0) as percentuale_avanzamento,
           coalesce(o.total_amount, 0)
             + coalesce((select sum(coalesce(v.impatto_economico, 0)) from ordini_variazione v
                          where v.order_id = o.id and v.status = 'approvato'), 0) as venduto
      from orders o
     where o.company_id = p_company_id and o.deleted_at is null
       and o.workflow_kind <> 'generale' and o.order_type <> 'interna'
  ), ultima_fase as (
    select s.id from order_statuses s
     where s.company_id = p_company_id and not coalesce(s.is_support_phase, false)
     order by s.position desc limit 1
  ), aperte as (
    select c.id
      from commesse c
      left join order_statuses st on st.id = c.current_status_id
     where case
             when st.id is not null and coalesce(st.is_support_phase, false) then false
             when st.id is not null then st.id is distinct from (select id from ultima_fase)
             when coalesce(c.status, '') in ('annullato', 'cancelled', 'canceled') then false
             when c.fulfillment_status = 'completed' or c.status = 'completato' then false
             else true
           end
  ), portafoglio as (
    -- Come la vista: solo le commesse che chi guarda può vedere, e l'importo
    -- solo con il diritto sugli importi (stesse funzioni di economia_commesse).
    select count(*) as commesse,
           coalesce(sum(case when coalesce((private.office_order_rights(c.id) ->> 'amounts')::boolean, false)
                             then greatest(0, c.venduto
                                  * (1 - least(100, greatest(0, c.percentuale_avanzamento)) / 100.0))
                             else 0 end), 0) as valore
      from aperte a
      join commesse c on c.id = a.id
     where private.office_visible_order(c.id)
  ), chiuse as (
    select c.id, coalesce(c.work_end_date, c.expected_date) as prevista,
           (min(h.changed_at) at time zone 'Europe/Rome')::date as chiusa_il
      from commesse c
      join order_status_history h on h.order_id = c.id
      join ultima_fase f on f.id = h.status_id
     group by c.id, c.work_end_date, c.expected_date
  ), chiuse_12m as (
    select * from chiuse where chiusa_il > v_oggi - 365 and chiusa_il <= v_oggi and prevista is not null
  ), primo_oda as (
    select po.order_id, min(po.created_at) as primo
      from purchase_orders po
     where po.company_id = p_company_id and po.order_id is not null and coalesce(po.status, '') <> 'bozza'
     group by po.order_id
  ), rate_90 as (
    select ri.type, sum(i.importo) as importo
      from public.rate_incassi(p_company_id) i
      join public.rate_importi(p_company_id) ri on ri.installment_id = i.installment_id
     where i.data > v_oggi - 90 and i.data <= v_oggi
     group by ri.type
  )
  select jsonb_build_object(
    'fatturato_12m', coalesce((select sum(imponibile) from fatture), 0),
    'note_credito_12m', coalesce((select -sum(imponibile) from fatture where imponibile < 0), 0),
    'primo_cliente', (select jsonb_build_object('nome', coalesce(nome, 'Cliente senza nome'), 'totale', totale)
                        from per_cliente where totale > 0 order by totale desc limit 1),
    'venduto_12m', coalesce((select sum(venduto) from commesse
                              where created_at > now() - interval '12 months' and created_at <= now()), 0),
    'chiuse_12m', (select count(*) from chiuse_12m),
    'chiuse_nei_tempi_12m', (select count(*) from chiuse_12m where chiusa_il <= prevista),
    'portafoglio', (select valore from portafoglio),
    'portafoglio_commesse', (select commesse from portafoglio),
    'acconti_90', coalesce((select importo from rate_90 where type = 'deposit'), 0),
    'saldi_90', coalesce((select importo from rate_90 where type = 'balance'), 0),
    'giorni_firma_ordine', coalesce((
      select jsonb_agg(round((extract(epoch from (p.primo - c.created_at)) / 86400.0)::numeric, 1))
        from commesse c join primo_oda p on p.order_id = c.id
       where c.created_at > now() - interval '183 days' and p.primo >= c.created_at), '[]'::jsonb)
  ) into v_risultato;

  return v_risultato;
end;
$function$;
revoke all on function private.commercial_raw_rpc_983292(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_983292(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_risultato jsonb;
begin
  perform public.assert_company_access(p_company_id);
  if not public.puo_vedere_metrica(p_company_id, 'finanza') then
    raise exception 'Non hai il permesso di vedere il cruscotto' using errcode = '42501';
  end if;

  perform private.fattura_collisioni_verifica_lettura(p_company_id,'cruscotto');
  with app as (
    select d.data_emissione as giorno,
           d.totale_documento as totale,
           case when d.tipo = 'nota_credito' then -1 else 1 end
             * coalesce(d.imponibile_totale, d.subtotale, d.totale_documento - coalesce(d.iva_totale, 0), 0) as imponibile,
           coalesce(nullif(d.cliente_snapshot ->> 'partita_iva', ''), nullif(d.cliente_snapshot ->> 'codice_fiscale', ''),
                    lower(coalesce(nullif(d.cliente_snapshot ->> 'ragione_sociale', ''),
                                   btrim(concat_ws(' ', d.cliente_snapshot ->> 'nome', d.cliente_snapshot ->> 'cognome'))))) as cliente,
           coalesce(nullif(d.cliente_snapshot ->> 'ragione_sociale', ''),
                    nullif(btrim(concat_ws(' ', d.cliente_snapshot ->> 'nome', d.cliente_snapshot ->> 'cognome')), '')) as nome
      from documenti_fiscali d
     where d.company_id = p_company_id and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')
       and upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'
       and coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')
       and d.data_emissione > v_oggi - 365 and d.data_emissione <= v_oggi
  ), importate as (
    select case when i.document_type = 'credit_note' then -1 else 1 end
             * coalesce(i.subtotal, i.total, 0) as imponibile,
           coalesce(i.client_id::text, nullif(i.client_vat_number, ''), nullif(i.client_fiscal_code, ''), lower(i.client_company_name)) as cliente,
           i.client_company_name as nome
      from invoices i
     where i.company_id = p_company_id and i.deleted_at is null
       and coalesce(i.document_type, 'invoice') in ('invoice', 'credit_note')
       and coalesce(i.status, '') not in ('draft', 'bozza', 'cancelled')
       and i.issue_date > v_oggi - 365 and i.issue_date <= v_oggi
  ), fatture as (
    select imponibile, cliente, nome from app
    union all
    select imponibile, cliente, nome from importate
  ), per_cliente as (
    select coalesce(cliente, '—') as cliente, max(nome) as nome, sum(imponibile) as totale
      from fatture group by 1
  ), commesse as (
    select o.id, o.created_at, o.work_end_date, o.expected_date, o.current_status_id, o.status, o.fulfillment_status,
           coalesce(o.percentuale_avanzamento, 0) as percentuale_avanzamento,
           coalesce(o.total_amount, 0)
             + coalesce((select sum(coalesce(v.impatto_economico, 0)) from ordini_variazione_visibili v
                          where v.order_id = o.id and v.status = 'approvato'), 0) as venduto
      from public.orders_visibili o
     where o.company_id = p_company_id and o.deleted_at is null
       and o.workflow_kind <> 'generale' and o.order_type <> 'interna'
  ), ultima_fase as (
    select s.id from order_statuses s
     where s.company_id = p_company_id and not coalesce(s.is_support_phase, false)
     order by s.position desc limit 1
  ), aperte as (
    select c.id
      from commesse c
      left join order_statuses st on st.id = c.current_status_id
     where case
             when st.id is not null and coalesce(st.is_support_phase, false) then false
             when st.id is not null then st.id is distinct from (select id from ultima_fase)
             when coalesce(c.status, '') in ('annullato', 'cancelled', 'canceled') then false
             when c.fulfillment_status = 'completed' or c.status = 'completato' then false
             else true
           end
  ), portafoglio as (
    -- Come la vista: solo le commesse che chi guarda può vedere, e l'importo
    -- solo con il diritto sugli importi (stesse funzioni di economia_commesse).
    select count(*) as commesse,
           coalesce(sum(case when coalesce((private.office_order_rights(c.id) ->> 'amounts')::boolean, false)
                             then greatest(0, c.venduto
                                  * (1 - least(100, greatest(0, c.percentuale_avanzamento)) / 100.0))
                             else 0 end), 0) as valore
      from aperte a
      join commesse c on c.id = a.id
     where private.office_visible_order(c.id)
  ), chiuse as (
    select c.id, coalesce(c.work_end_date, c.expected_date) as prevista,
           (min(h.changed_at) at time zone 'Europe/Rome')::date as chiusa_il
      from commesse c
      join order_status_history h on h.order_id = c.id
      join ultima_fase f on f.id = h.status_id
     group by c.id, c.work_end_date, c.expected_date
  ), chiuse_12m as (
    select * from chiuse where chiusa_il > v_oggi - 365 and chiusa_il <= v_oggi and prevista is not null
  ), primo_oda as (
    select po.order_id, min(po.created_at) as primo
      from purchase_orders po
     where po.company_id = p_company_id and po.order_id is not null and coalesce(po.status, '') <> 'bozza'
     group by po.order_id
  ), rate_90 as (
    select ri.type, sum(i.importo) as importo
      from private.rate_incassi(p_company_id) i
      join private.rate_importi(p_company_id) ri on ri.installment_id = i.installment_id
     where i.data > v_oggi - 90 and i.data <= v_oggi
     group by ri.type
  )
  select jsonb_build_object(
    'fatturato_12m', coalesce((select sum(imponibile) from fatture), 0),
    'note_credito_12m', coalesce((select -sum(imponibile) from fatture where imponibile < 0), 0),
    'primo_cliente', (select jsonb_build_object('nome', coalesce(nome, 'Cliente senza nome'), 'totale', totale)
                        from per_cliente where totale > 0 order by totale desc limit 1),
    'venduto_12m', coalesce((select sum(venduto) from commesse
                              where created_at > now() - interval '12 months' and created_at <= now()), 0),
    'chiuse_12m', (select count(*) from chiuse_12m),
    'chiuse_nei_tempi_12m', (select count(*) from chiuse_12m where chiusa_il <= prevista),
    'portafoglio', (select valore from portafoglio),
    'portafoglio_commesse', (select commesse from portafoglio),
    'acconti_90', coalesce((select importo from rate_90 where type = 'deposit'), 0),
    'saldi_90', coalesce((select importo from rate_90 where type = 'balance'), 0),
    'giorni_firma_ordine', coalesce((
      select jsonb_agg(round((extract(epoch from (p.primo - c.created_at)) / 86400.0)::numeric, 1))
        from commesse c join primo_oda p on p.order_id = c.id
       where c.created_at > now() - interval '183 days' and p.primo >= c.created_at), '[]'::jsonb)
  ) into v_risultato;

  return v_risultato;
end;
$function$;
revoke all on function private.commercial_rls_rpc_983292(uuid) from public; grant execute on function private.commercial_rls_rpc_983292(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cruscotto_rate_da_incassare(p_company_id uuid)
 RETURNS TABLE(id text, order_id uuid, amount numeric, expected_date date, finanziamento boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_959964($1);RETURN; END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_959964($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_959964($1);RETURN; END IF;END $function$;
revoke all on function public.cruscotto_rate_da_incassare(uuid) from public; grant execute on function public.cruscotto_rate_da_incassare(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_959964(p_company_id uuid)
 RETURNS TABLE(id text, order_id uuid, amount numeric, expected_date date, finanziamento boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_959964($1); RETURN; END $function$;
revoke all on function public.commercial_guard_rpc_959964(uuid) from public; grant execute on function public.commercial_guard_rpc_959964(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_959964(p_company_id uuid)
 RETURNS TABLE(id text, order_id uuid, amount numeric, expected_date date, finanziamento boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false) then
    raise exception 'Non puoi vedere gli incassi di questa azienda' using errcode = '42501';
  end if;
  return query
    select coalesce(x.installment_id::text, 'non-pianificato-' || x.order_id::text), x.order_id, x.residuo,
           x.expected_date, x.finanziamento
      from public.rate_da_incassare(p_company_id) x
     where x.residuo > 0;
end
$function$;
revoke all on function private.commercial_raw_rpc_959964(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_959964(p_company_id uuid)
 RETURNS TABLE(id text, order_id uuid, amount numeric, expected_date date, finanziamento boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false) then
    raise exception 'Non puoi vedere gli incassi di questa azienda' using errcode = '42501';
  end if;
  return query
    select coalesce(x.installment_id::text, 'non-pianificato-' || x.order_id::text), x.order_id, x.residuo,
           x.expected_date, x.finanziamento
      from private.rate_da_incassare(p_company_id) x
     where x.residuo > 0;
end
$function$;
revoke all on function private.commercial_rls_rpc_959964(uuid) from public; grant execute on function private.commercial_rls_rpc_959964(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cruscotto_rate_incassi(p_company_id uuid)
 RETURNS TABLE(order_id uuid, installment_id text, data date, importo numeric, documento_fiscale_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_960005($1);RETURN; END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_960005($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_960005($1);RETURN; END IF;END $function$;
revoke all on function public.cruscotto_rate_incassi(uuid) from public; grant execute on function public.cruscotto_rate_incassi(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_960005(p_company_id uuid)
 RETURNS TABLE(order_id uuid, installment_id text, data date, importo numeric, documento_fiscale_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_960005($1); RETURN; END $function$;
revoke all on function public.commercial_guard_rpc_960005(uuid) from public; grant execute on function public.commercial_guard_rpc_960005(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_960005(p_company_id uuid)
 RETURNS TABLE(order_id uuid, installment_id text, data date, importo numeric, documento_fiscale_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false) then
    raise exception 'Non puoi vedere gli incassi di questa azienda' using errcode = '42501';
  end if;
  return query
    select x.order_id, x.installment_id::text, x.data, x.importo, oi.documento_fiscale_id
      from public.rate_incassi(p_company_id) x
      left join public.order_installments oi on oi.id = x.installment_id
     where x.importo <> 0;
end
$function$;
revoke all on function private.commercial_raw_rpc_960005(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_960005(p_company_id uuid)
 RETURNS TABLE(order_id uuid, installment_id text, data date, importo numeric, documento_fiscale_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false) then
    raise exception 'Non puoi vedere gli incassi di questa azienda' using errcode = '42501';
  end if;
  return query
    select x.order_id, x.installment_id::text, x.data, x.importo, oi.documento_fiscale_id
      from private.rate_incassi(p_company_id) x
      left join public.order_installments oi on oi.id = x.installment_id
     where x.importo <> 0;
end
$function$;
revoke all on function private.commercial_rls_rpc_960005(uuid) from public; grant execute on function private.commercial_rls_rpc_960005(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.cruscotto_trend_12m(p_company_id uuid)
 RETURNS TABLE(mese_key text, venduto numeric, incassato numeric, cassa numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_171605($1);RETURN; END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_171605($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_171605($1);RETURN; END IF;END $function$;
revoke all on function public.cruscotto_trend_12m(uuid) from public; grant execute on function public.cruscotto_trend_12m(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_171605(p_company_id uuid)
 RETURNS TABLE(mese_key text, venduto numeric, incassato numeric, cassa numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_171605($1); RETURN; END $function$;
revoke all on function public.commercial_guard_rpc_171605(uuid) from public; grant execute on function public.commercial_guard_rpc_171605(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_171605(p_company_id uuid)
 RETURNS TABLE(mese_key text, venduto numeric, incassato numeric, cassa numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or public.utente_bloccato()
     or not coalesce(public.user_can_access_company(p_company_id), false)
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), p_company_id), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return query
  with bounds as (
    select date_trunc('month', (now() at time zone 'Europe/Rome')) - interval '11 months' as from_local
  ),
  months as (
    select to_char(date_trunc('month', (now() at time zone 'Europe/Rome')) - make_interval(months => gs), 'YYYY-MM') as k
    from generate_series(0, 11) gs
  ),
  vend as (
    select to_char(date_trunc('month', o.created_at at time zone 'Europe/Rome'), 'YYYY-MM') as k,
           sum(coalesce(o.total_amount, 0)
               + coalesce((select sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v
                            where v.order_id = o.id and v.status = 'approvato'), 0)) as v
    from public.orders o, bounds b
    where o.company_id = p_company_id and o.deleted_at is null
      and (o.created_at at time zone 'Europe/Rome') >= b.from_local
    group by 1
  ),
  inc as (
    select to_char(date_trunc('month', x.data::timestamp), 'YYYY-MM') as k, sum(x.importo) as v
    from public.rate_incassi(p_company_id) x cross join bounds b
    where x.data >= b.from_local::date
    group by 1
  ),
  costi as (
    select to_char(date_trunc('month', cc.paid_date::timestamp), 'YYYY-MM') as k,
           sum(coalesce(cc.amount, 0) * (1 + coalesce(cc.vat_rate, 0) / 100)) as v
    from public.company_costs cc, bounds b
    where cc.company_id = p_company_id
      and cc.is_paid = true
      and cc.paid_date >= b.from_local::date
      and not exists (select 1 from public.orders oc where oc.id = cc.order_id and oc.deleted_at is not null)
    group by 1
  )
  select m.k,
         round(coalesce(v.v, 0), 2)::numeric,
         round(coalesce(i.v, 0), 2)::numeric,
         round(coalesce(i.v, 0) - coalesce(c.v, 0), 2)::numeric
  from months m
  left join vend  v on v.k = m.k
  left join inc   i on i.k = m.k
  left join costi c on c.k = m.k
  order by m.k;
end $function$;
revoke all on function private.commercial_raw_rpc_171605(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_171605(p_company_id uuid)
 RETURNS TABLE(mese_key text, venduto numeric, incassato numeric, cassa numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or public.utente_bloccato()
     or not coalesce(public.user_can_access_company(p_company_id), false)
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), p_company_id), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return query
  with bounds as (
    select date_trunc('month', (now() at time zone 'Europe/Rome')) - interval '11 months' as from_local
  ),
  months as (
    select to_char(date_trunc('month', (now() at time zone 'Europe/Rome')) - make_interval(months => gs), 'YYYY-MM') as k
    from generate_series(0, 11) gs
  ),
  vend as (
    select to_char(date_trunc('month', o.created_at at time zone 'Europe/Rome'), 'YYYY-MM') as k,
           sum(coalesce(o.total_amount, 0)
               + coalesce((select sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione_visibili v
                            where v.order_id = o.id and v.status = 'approvato'), 0)) as v
    from public.orders_visibili o, bounds b
    where o.company_id = p_company_id and o.deleted_at is null
      and (o.created_at at time zone 'Europe/Rome') >= b.from_local
    group by 1
  ),
  inc as (
    select to_char(date_trunc('month', x.data::timestamp), 'YYYY-MM') as k, sum(x.importo) as v
    from private.rate_incassi(p_company_id) x cross join bounds b
    where x.data >= b.from_local::date
    group by 1
  ),
  costi as (
    select to_char(date_trunc('month', cc.paid_date::timestamp), 'YYYY-MM') as k,
           sum(coalesce(cc.amount, 0) * (1 + coalesce(cc.vat_rate, 0) / 100)) as v
    from public.company_costs cc, bounds b
    where cc.company_id = p_company_id
      and cc.is_paid = true
      and cc.paid_date >= b.from_local::date
      and not exists (select 1 from public.orders oc where oc.id = cc.order_id and oc.deleted_at is not null)
    group by 1
  )
  select m.k,
         round(coalesce(v.v, 0), 2)::numeric,
         round(coalesce(i.v, 0), 2)::numeric,
         round(coalesce(i.v, 0) - coalesce(c.v, 0), 2)::numeric
  from months m
  left join vend  v on v.k = m.k
  left join inc   i on i.k = m.k
  left join costi c on c.k = m.k
  order by m.k;
end $function$;
revoke all on function private.commercial_rls_rpc_171605(uuid) from public; grant execute on function private.commercial_rls_rpc_171605(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.diritti_economici_azienda(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 chiave text := 'eic_diritti.a' || md5(coalesce(auth.role(), '') || ':' || coalesce(auth.uid()::text, '') || ':' || coalesce(p_company::text, ''));
 salvato text := current_setting(chiave, true);
 diritti jsonb;
begin
 if salvato is not null and salvato <> '' then return salvato::jsonb; end if;
 diritti := case when coalesce(auth.role(), '') <> 'service_role' and public.utente_e_cliente_esterno()
   then jsonb_build_object('amounts', true, 'payments', true, 'costs', false, 'margins', false, 'personal', false)
   else coalesce(private.office_company_rights(p_company), '{}'::jsonb) end;
 perform set_config(chiave, diritti::text, true);
 return diritti;
end $function$;
revoke all on function private.diritti_economici_azienda(uuid) from public; grant execute on function private.diritti_economici_azienda(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.get_dashboard_kpis(p_company_id uuid, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_status_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_21627($1,$2,$3,$4); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$4]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_21627($1,$2,$3,$4); ELSE RETURN public.commercial_guard_rpc_21627($1,$2,$3,$4); END IF;END $function$;
revoke all on function public.get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid) from public; grant execute on function public.get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_21627(p_company_id uuid, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_status_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$4]::uuid[]);RETURN private.commercial_raw_rpc_21627($1,$2,$3,$4); END $function$;
revoke all on function public.commercial_guard_rpc_21627(uuid,timestamp with time zone,timestamp with time zone,uuid) from public; grant execute on function public.commercial_guard_rpc_21627(uuid,timestamp with time zone,timestamp with time zone,uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_21627(p_company_id uuid, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_status_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_now               TIMESTAMPTZ := NOW();
  v_month_start       TIMESTAMPTZ := date_trunc('month', NOW());
  v_month_end         TIMESTAMPTZ := date_trunc('month', NOW()) + INTERVAL '1 month';
  v_prev_month_start  TIMESTAMPTZ := date_trunc('month', NOW()) - INTERVAL '1 month';
  v_year_start        TIMESTAMPTZ := date_trunc('year', NOW());
  v_week_end          TIMESTAMPTZ := NOW() + INTERVAL '7 days';
  v_forecast_end      TIMESTAMPTZ := NOW() + INTERVAL '30 days';

  v_stats             JSONB;
  v_prev_stats        JSONB;
  v_recent_orders     JSONB;
  v_cash_flow         JSONB;
  v_ceo_strip         JSONB;
  v_urgent_items      JSONB;
  v_financial_alerts  JSONB;
  v_weekly_deadlines  JSONB;
  v_monthly_balance   JSONB;
  v_revenue_ytd       JSONB;
  v_aging             JSONB;

  v_has_invoice_payments BOOLEAN;
  v_has_paid_costs       BOOLEAN;
  v_has_real_data        BOOLEAN;

  v_real_income       NUMERIC(14,2) := 0;
  v_real_outflow      NUMERIC(14,2) := 0;
  v_forecast_in       NUMERIC(14,2) := 0;
  v_forecast_out      NUMERIC(14,2) := 0;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  IF auth.uid() IS NOT NULL AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_view_dashboard', p_company_id), false)
     AND NOT coalesce(public.user_can_read_accountant_company(p_company_id), false) THEN
    RAISE EXCEPTION 'Non puoi vedere il cruscotto di questa azienda' USING ERRCODE = '42501';
  END IF;
  -- da incassare e incassato per commessa, con la regola della scheda commessa
  DROP TABLE IF EXISTS pg_temp._da_incassare_kpi;
  DROP TABLE IF EXISTS pg_temp._rate_kpi;
  CREATE TEMP TABLE _rate_kpi ON COMMIT DROP AS
    SELECT x.order_id, x.expected_date, x.residuo, x.finanziamento
      FROM public.rate_da_incassare(p_company_id) x WHERE x.residuo > 0;
  CREATE TEMP TABLE _da_incassare_kpi ON COMMIT DROP AS
    SELECT x.order_id, sum(x.residuo) AS r FROM pg_temp._rate_kpi x GROUP BY x.order_id;
  DROP TABLE IF EXISTS pg_temp._incassato_kpi;
  DROP TABLE IF EXISTS pg_temp._incassi_kpi;
  CREATE TEMP TABLE _incassi_kpi ON COMMIT DROP AS
    SELECT x.order_id, x.data, x.importo FROM public.rate_incassi(p_company_id) x;
  CREATE TEMP TABLE _incassato_kpi ON COMMIT DROP AS
    SELECT x.order_id, sum(x.importo) AS i FROM pg_temp._incassi_kpi x GROUP BY x.order_id;
  ------------------------------------------------------------
  -- Flag: l'azienda ha dati di cassa reali?
  ------------------------------------------------------------
  -- incassi registrati: rate incassate o fatture senza rata
  v_has_invoice_payments := EXISTS(SELECT 1 FROM pg_temp._incassi_kpi)
    OR coalesce(public.incassi_fatture_senza_rata(p_company_id, date '2000-01-01'), 0) > 0;
  v_has_paid_costs := EXISTS(
    SELECT 1 FROM company_costs WHERE company_id = p_company_id AND is_paid = true LIMIT 1
  );
  v_has_real_data := v_has_invoice_payments OR v_has_paid_costs;

  ------------------------------------------------------------
  -- Cashflow REALE del mese corrente
  ------------------------------------------------------------
  -- incassi del mese: rate incassate (con le fatture collegate) e fatture senza rata, per data
  SELECT COALESCE(SUM(x.importo), 0) INTO v_real_income
    FROM pg_temp._incassi_kpi x
   WHERE x.data >= v_month_start::date AND x.data < v_month_end::date;
  v_real_income := v_real_income + coalesce(public.incassi_fatture_senza_rata(p_company_id, v_month_start::date), 0)
                                  - coalesce(public.incassi_fatture_senza_rata(p_company_id, v_month_end::date), 0);

  SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2), 0) INTO v_real_outflow
  FROM company_costs
  WHERE company_id = p_company_id
    AND is_paid = true
    AND paid_date BETWEEN v_month_start::date AND (v_month_end - INTERVAL '1 day')::date;

  ------------------------------------------------------------
  -- Forecast 30 giorni: crediti attesi - costi pianificati
  ------------------------------------------------------------
  -- incassi attesi: le rate con la data nei prossimi giorni
  SELECT COALESCE(SUM(rk.residuo), 0) INTO v_forecast_in
    FROM pg_temp._rate_kpi rk
   WHERE rk.expected_date BETWEEN v_now::date AND v_forecast_end::date;

  SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2), 0) INTO v_forecast_out
  FROM company_costs
  WHERE company_id = p_company_id
    AND is_paid = false
    AND due_date BETWEEN v_now::date AND v_forecast_end::date;

  ------------------------------------------------------------
  -- STATS & PREV STATS
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'totalOrders',        COUNT(*)::INT,
    'totalCustomers',     COUNT(DISTINCT o.customer_id)::INT,
    'openTickets',        (
      SELECT COUNT(*)::INT
      FROM tickets t
      WHERE t.company_id = p_company_id
        AND t.status::text NOT IN ('risolto','chiuso','closed','resolved','completato')
    ),
    'totalRevenue',       COALESCE(SUM(o.total_amount), 0),
    'collectedRevenue',   COALESCE(SUM(coalesce((select ik.i from pg_temp._incassato_kpi ik where ik.order_id = o.id), 0)), 0),
    'pendingRevenue',     COALESCE(SUM(coalesce((select dk.r from pg_temp._da_incassare_kpi dk where dk.order_id = o.id), 0)), 0),
    'pendingOrdersCount', COUNT(CASE WHEN coalesce((select dk.r from pg_temp._da_incassare_kpi dk where dk.order_id = o.id), 0) > 0 THEN 1 END)::INT
  ) INTO v_stats
  FROM public.commesse_valore_pattuito o
  WHERE o.company_id = p_company_id
    AND o.created_at BETWEEN p_date_from AND p_date_to
    AND (p_status_id IS NULL OR o.current_status_id = p_status_id);

  SELECT jsonb_build_object(
    'totalOrders',    COUNT(*)::INT,
    'totalCustomers', COUNT(DISTINCT customer_id)::INT
  ) INTO v_prev_stats
  FROM public.commesse_valore_pattuito
  WHERE company_id = p_company_id
    AND created_at BETWEEN (p_date_from - (p_date_to - p_date_from)) AND p_date_from
    AND (p_status_id IS NULL OR current_status_id = p_status_id);

  ------------------------------------------------------------
  -- RECENT ORDERS
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(rq), '[]'::jsonb) INTO v_recent_orders
  FROM (
    SELECT
      o.id,
      o.description,
      o.total_amount,
      o.created_at,
      jsonb_build_object(
        'first_name', COALESCE(p.first_name, ''),
        'last_name',  COALESCE(p.last_name, '')
      ) AS customer,
      CASE WHEN os.id IS NULL THEN NULL
        ELSE jsonb_build_object('name', os.name, 'color', os.color)
      END AS status
    FROM public.commesse_valore_pattuito o
    LEFT JOIN profiles p ON p.id = o.customer_id
    LEFT JOIN order_statuses os ON os.id = o.current_status_id
    WHERE o.company_id = p_company_id
      AND (p_status_id IS NULL OR o.current_status_id = p_status_id)
    ORDER BY o.created_at DESC
    LIMIT 5
  ) rq;

  ------------------------------------------------------------
  -- CASH FLOW — vecchi campi (commerciale) + nuovi (reale)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    -- Campi LEGACY (dato commerciale: ordinato vs pianificato)
    'thisMonthIncome',  (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_start AND v_month_end),
    'thisMonthOutflow', (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_start::date AND v_month_end::date),
    'netCashFlow',      (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_start AND v_month_end)
                      - (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_start::date AND v_month_end::date),
    'nextMonth',        (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_end AND (v_month_end + INTERVAL '1 month'))
                      - (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_end::date AND (v_month_end + INTERVAL '1 month')::date),
    -- NUOVI campi: cashflow REALE
    'realIncome',       v_real_income,
    'realOutflow',      v_real_outflow,
    'realNet',          v_real_income - v_real_outflow,
    'forecastNext30d',  v_forecast_in - v_forecast_out,
    'forecastInflow',   v_forecast_in,
    'forecastOutflow',  v_forecast_out,
    'hasRealData',      v_has_real_data
  ) INTO v_cash_flow;

  ------------------------------------------------------------
  -- CEO STRIP (invariato)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'revenueThisMonth',  COALESCE(SUM(CASE WHEN o.created_at >= v_month_start THEN o.total_amount ELSE 0 END), 0),
    'revenuePrevMonth',  COALESCE(SUM(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN o.total_amount ELSE 0 END), 0),
    'ordersThisMonth',   COUNT(CASE WHEN o.created_at >= v_month_start THEN 1 END)::INT,
    'ordersPrevMonth',   COUNT(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN 1 END)::INT,
    'marginThisMonth',   COALESCE(SUM(CASE WHEN o.created_at >= v_month_start THEN
                           o.total_amount
                           - COALESCE((SELECT SUM(oi.quantity * oi.purchase_price) FROM order_items oi WHERE oi.order_id = o.id), 0)
                           - COALESCE((SELECT SUM(oet.total_cost) FROM order_external_teams oet WHERE oet.order_id = o.id), 0)
                         ELSE 0 END), 0),
    'marginPrevMonth',   COALESCE(SUM(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN
                           o.total_amount
                           - COALESCE((SELECT SUM(oi.quantity * oi.purchase_price) FROM order_items oi WHERE oi.order_id = o.id), 0)
                           - COALESCE((SELECT SUM(oet.total_cost) FROM order_external_teams oet WHERE oet.order_id = o.id), 0)
                         ELSE 0 END), 0)
  ) INTO v_ceo_strip
  FROM public.commesse_valore_pattuito o
  WHERE o.company_id = p_company_id
    AND o.created_at >= v_prev_month_start;

  ------------------------------------------------------------
  -- URGENT WAREHOUSE ITEMS (invariato)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(uq), '[]'::jsonb) INTO v_urgent_items
  FROM (
    SELECT
      oi.id,
      oi.name,
      o.description                                                     AS "orderCode",
      COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
      GREATEST(0, (o.expected_date - v_now::date))                      AS "daysLeft"
    FROM order_items oi
    JOIN public.commesse_valore_pattuito o   ON o.id = oi.order_id
    LEFT JOIN profiles p ON p.id = o.customer_id
    WHERE o.company_id = p_company_id
      AND o.expected_date IS NOT NULL
      AND o.expected_date BETWEEN v_now::date AND (v_now + INTERVAL '7 days')::date
      AND oi.status IN ('da_ordinare', 'ordinato', 'in_arrivo')
    ORDER BY o.expected_date ASC
    LIMIT 20
  ) uq;

  ------------------------------------------------------------
  -- FINANCIAL ALERTS (aggiornati per usare dati REALI se disponibili)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(fa), '[]'::jsonb) INTO v_financial_alerts
  FROM (
    -- Alert: cashflow reale negativo (se dati reali disponibili)
    SELECT 'error' AS type,
           'Saldo di cassa del mese negativo: ' || translate(to_char(v_real_income - v_real_outflow, 'FM999,999,990.00'), ',.', '.,') || ' €' AS message
    WHERE v_has_real_data AND (v_real_income - v_real_outflow) < 0

    UNION ALL
    -- Alert: forecast 30gg negativo
    SELECT 'warning' AS type,
           'Forecast 30 giorni negativo: incassi previsti insufficienti per coprire i costi pianificati' AS message
    WHERE (v_forecast_in - v_forecast_out) < 0
      AND v_forecast_out > 0

    UNION ALL
    -- Alert: crediti scaduti importanti
    SELECT 'warning' AS type,
           'Crediti scaduti per ' || translate(to_char(
             (SELECT COALESCE(SUM(rk.residuo), 0) FROM pg_temp._rate_kpi rk
              WHERE rk.expected_date < v_now::date AND NOT rk.finanziamento), 'FM999,999,990.00'
           ), ',.', '.,') || ' €' AS message
    WHERE EXISTS (
      SELECT 1 FROM pg_temp._rate_kpi rk
      WHERE rk.expected_date < v_now::date AND NOT rk.finanziamento
      HAVING SUM(rk.residuo) > 1000
    )
  ) fa;

  ------------------------------------------------------------
  -- OPERATIONAL AGENDA (mantiene la chiave weeklyDeadlines per compatibilità,
  -- ma espone fino a 30 giorni così la dashboard può mostrare settimana/mese)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'receivables', COALESCE((
      SELECT jsonb_agg(r)
      FROM (
        SELECT
          o.description                          AS "orderDescription",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS "customerName",
          rk.residuo                             AS amount,
          rk.expected_date::text                 AS "expectedDate",
          GREATEST(0, (rk.expected_date - v_now::date))::int AS "daysLeft"
        FROM pg_temp._rate_kpi rk
        JOIN public.commesse_valore_pattuito o ON o.id = rk.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE rk.expected_date BETWEEN v_now::date AND v_forecast_end::date
        ORDER BY rk.expected_date ASC
        LIMIT 300
      ) r
    ), '[]'::jsonb),
    'companyCosts', COALESCE((
      SELECT jsonb_agg(c)
      FROM (
        SELECT
          name,
          round(amount * (1 + coalesce(vat_rate, 0) / 100), 2) AS amount,
          due_date::text                                       AS "dueDate",
          GREATEST(0, (due_date - v_now::date))::int           AS "daysLeft"
        FROM company_costs
        WHERE company_id = p_company_id
          AND is_paid = false
          AND due_date BETWEEN v_now::date AND v_forecast_end::date
        ORDER BY due_date ASC
        LIMIT 300
      ) c
    ), '[]'::jsonb),
    'upcomingWorks', COALESCE((
      SELECT jsonb_agg(w)
      FROM (
        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          CASE
            WHEN o.work_start_date <= v_now::date
             AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date
            THEN v_now::date
            ELSE o.work_start_date
          END::text                                                        AS "workDate",
          GREATEST(0, (
            CASE
              WHEN o.work_start_date <= v_now::date
               AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date
              THEN v_now::date
              ELSE o.work_start_date
            END - v_now::date
          ))::int                                                          AS "daysLeft",
          'order'                                                          AS source,
          CASE
            WHEN COALESCE(o.work_end_date, o.work_start_date) > o.work_start_date
            THEN 'Lavori in corso'
            ELSE 'Inizio lavori'
          END                                                             AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.work_start_date IS NOT NULL
          AND o.work_start_date <= v_forecast_end::date
          AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          o.expected_date::text                                            AS "workDate",
          GREATEST(0, (o.expected_date - v_now::date))::int                AS "daysLeft",
          'order'                                                          AS source,
          'Posa prevista'                                                  AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.expected_date IS NOT NULL
          AND o.expected_date BETWEEN v_now::date AND v_forecast_end::date
          AND (o.work_start_date IS NULL OR o.expected_date <> o.work_start_date)

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          o.warehouse_arrival_date::text                                   AS "workDate",
          GREATEST(0, (o.warehouse_arrival_date - v_now::date))::int       AS "daysLeft",
          'warehouse'                                                      AS source,
          'Arrivo materiali'                                               AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.warehouse_arrival_date IS NOT NULL
          AND o.warehouse_arrival_date BETWEEN v_now::date AND v_forecast_end::date

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, a.title, 'Appuntamento')    AS "orderCode",
          COALESCE(op.first_name || ' ' || op.last_name, cp.first_name || ' ' || cp.last_name, 'Cliente') AS "customerName",
          a.appointment_date::text                                         AS "workDate",
          GREATEST(0, (a.appointment_date - v_now::date))::int             AS "daysLeft",
          'appointment'                                                    AS source,
          CASE
            WHEN a.appointment_type IN ('inizio_lavori','fine_lavori','posa_prova','collaudo','verifica_cantiere')
            THEN 'Appuntamento lavori'
            ELSE 'Appuntamento'
          END                                                             AS "kindLabel"
        FROM appointments a
        LEFT JOIN public.commesse_valore_pattuito o ON o.id = a.order_id
        LEFT JOIN profiles op ON op.id = o.customer_id
        LEFT JOIN marketing_contacts cp ON cp.id = a.contact_id
        WHERE a.company_id = p_company_id
          AND a.appointment_date BETWEEN v_now::date AND v_forecast_end::date
          AND COALESCE(LOWER(a.status), '') NOT IN ('cancelled', 'canceled', 'annullato', 'annullata')
        ORDER BY "workDate" ASC
        LIMIT 80
      ) w
    ), '[]'::jsonb)
  ) INTO v_weekly_deadlines;

  ------------------------------------------------------------
  -- MONTHLY BALANCE: ora include sia commerciale che reale
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(mb ORDER BY mb.month), '[]'::jsonb)
  INTO v_monthly_balance
  FROM (
    SELECT
      TO_CHAR(m.month, 'Mon YY') AS month,
      -- Commerciale (legacy)
      COALESCE((SELECT SUM(total_amount) FROM public.commesse_valore_pattuito
                WHERE company_id = p_company_id AND date_trunc('month', created_at) = m.month), 0) AS entrate,
      COALESCE((SELECT ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = p_company_id AND date_trunc('month', due_date::timestamptz) = m.month), 0) AS uscite,
      -- Reale
      COALESCE((SELECT SUM(x.importo) FROM pg_temp._incassi_kpi x
                WHERE date_trunc('month', x.data::timestamptz) = m.month), 0)
        + coalesce(public.incassi_fatture_senza_rata(p_company_id, m.month::date), 0)
        - coalesce(public.incassi_fatture_senza_rata(p_company_id, (m.month + interval '1 month')::date), 0) AS "realEntrate",
      COALESCE((SELECT ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = p_company_id AND is_paid = true
                  AND date_trunc('month', paid_date::timestamptz) = m.month), 0) AS "realUscite"
    FROM (SELECT generate_series(
           date_trunc('month', NOW() - INTERVAL '5 months'),
           date_trunc('month', NOW()),
           INTERVAL '1 month') AS month) m
  ) mb;

  ------------------------------------------------------------
  -- REVENUE YTD (invariato)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(ry ORDER BY ry.month), '[]'::jsonb)
  INTO v_revenue_ytd
  FROM (
    SELECT
      TO_CHAR(m.month, 'Mon') AS month,
      COALESCE((SELECT SUM(total_amount) FROM public.commesse_valore_pattuito
                WHERE company_id = p_company_id
                  AND date_trunc('month', created_at) = m.month
                  AND (p_status_id IS NULL OR current_status_id = p_status_id)), 0) AS revenue
    FROM (SELECT generate_series(v_year_start, date_trunc('month', NOW()), INTERVAL '1 month') AS month) m
  ) ry;

  ------------------------------------------------------------
  -- AGING RECEIVABLES (invariato)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'overdue',   COALESCE(SUM(CASE WHEN expected_date < v_now::date THEN due_amount ELSE 0 END),0),
    'thisWeek',  COALESCE(SUM(CASE WHEN expected_date >= v_now::date AND expected_date <= v_week_end::date
                                     AND expected_date < v_month_end::date THEN due_amount ELSE 0 END),0),
    'thisMonth', COALESCE(SUM(CASE WHEN expected_date > v_week_end::date AND expected_date < v_month_end::date THEN due_amount ELSE 0 END),0),
    'future',    COALESCE(SUM(CASE WHEN expected_date >= v_month_end::date THEN due_amount ELSE 0 END),0),
    'undated',   COALESCE(SUM(CASE WHEN expected_date IS NULL THEN due_amount ELSE 0 END),0)
  ) INTO v_aging
  FROM (
    -- per data della rata; la rata della finanziaria non è un credito scaduto
    SELECT rk.expected_date, rk.residuo AS due_amount
      FROM pg_temp._rate_kpi rk
     WHERE NOT (rk.finanziamento AND rk.expected_date < v_now::date)
  ) normalized_orders
  WHERE due_amount > 0;

  ------------------------------------------------------------
  -- RESULT
  ------------------------------------------------------------
  RETURN jsonb_build_object(
    'stats',            v_stats,
    'prevStats',        v_prev_stats,
    'recentOrders',     COALESCE(v_recent_orders, '[]'::jsonb),
    'cashFlow',         v_cash_flow,
    'ceoStrip',         v_ceo_strip,
    'urgentItems',      COALESCE(v_urgent_items, '[]'::jsonb),
    'financialAlerts',  COALESCE(v_financial_alerts, '[]'::jsonb),
    'weeklyDeadlines',  v_weekly_deadlines,
    'monthlyBalance',   COALESCE(v_monthly_balance, '[]'::jsonb),
    'revenueYTD',       COALESCE(v_revenue_ytd, '[]'::jsonb),
    'agingReceivables', v_aging
  );
END;
$function$;
revoke all on function private.commercial_raw_rpc_21627(uuid,timestamp with time zone,timestamp with time zone,uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_21627(p_company_id uuid, p_date_from timestamp with time zone, p_date_to timestamp with time zone, p_status_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_now               TIMESTAMPTZ := NOW();
  v_month_start       TIMESTAMPTZ := date_trunc('month', NOW());
  v_month_end         TIMESTAMPTZ := date_trunc('month', NOW()) + INTERVAL '1 month';
  v_prev_month_start  TIMESTAMPTZ := date_trunc('month', NOW()) - INTERVAL '1 month';
  v_year_start        TIMESTAMPTZ := date_trunc('year', NOW());
  v_week_end          TIMESTAMPTZ := NOW() + INTERVAL '7 days';
  v_forecast_end      TIMESTAMPTZ := NOW() + INTERVAL '30 days';

  v_stats             JSONB;
  v_prev_stats        JSONB;
  v_recent_orders     JSONB;
  v_cash_flow         JSONB;
  v_ceo_strip         JSONB;
  v_urgent_items      JSONB;
  v_financial_alerts  JSONB;
  v_weekly_deadlines  JSONB;
  v_monthly_balance   JSONB;
  v_revenue_ytd       JSONB;
  v_aging             JSONB;

  v_has_invoice_payments BOOLEAN;
  v_has_paid_costs       BOOLEAN;
  v_has_real_data        BOOLEAN;

  v_real_income       NUMERIC(14,2) := 0;
  v_real_outflow      NUMERIC(14,2) := 0;
  v_forecast_in       NUMERIC(14,2) := 0;
  v_forecast_out      NUMERIC(14,2) := 0;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  IF auth.uid() IS NOT NULL AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_view_dashboard', p_company_id), false)
     AND NOT coalesce(public.user_can_read_accountant_company(p_company_id), false) THEN
    RAISE EXCEPTION 'Non puoi vedere il cruscotto di questa azienda' USING ERRCODE = '42501';
  END IF;
  -- da incassare e incassato per commessa, con la regola della scheda commessa
  DROP TABLE IF EXISTS pg_temp._da_incassare_kpi;
  DROP TABLE IF EXISTS pg_temp._rate_kpi;
  CREATE TEMP TABLE _rate_kpi ON COMMIT DROP AS
    SELECT x.order_id, x.expected_date, x.residuo, x.finanziamento
      FROM private.rate_da_incassare(p_company_id) x WHERE x.residuo > 0;
  CREATE TEMP TABLE _da_incassare_kpi ON COMMIT DROP AS
    SELECT x.order_id, sum(x.residuo) AS r FROM pg_temp._rate_kpi x GROUP BY x.order_id;
  DROP TABLE IF EXISTS pg_temp._incassato_kpi;
  DROP TABLE IF EXISTS pg_temp._incassi_kpi;
  CREATE TEMP TABLE _incassi_kpi ON COMMIT DROP AS
    SELECT x.order_id, x.data, x.importo FROM private.rate_incassi(p_company_id) x;
  CREATE TEMP TABLE _incassato_kpi ON COMMIT DROP AS
    SELECT x.order_id, sum(x.importo) AS i FROM pg_temp._incassi_kpi x GROUP BY x.order_id;
  ------------------------------------------------------------
  -- Flag: l'azienda ha dati di cassa reali?
  ------------------------------------------------------------
  -- incassi registrati: rate incassate o fatture senza rata
  v_has_invoice_payments := EXISTS(SELECT 1 FROM pg_temp._incassi_kpi)
    OR coalesce(public.incassi_fatture_senza_rata(p_company_id, date '2000-01-01'), 0) > 0;
  v_has_paid_costs := EXISTS(
    SELECT 1 FROM company_costs WHERE company_id = p_company_id AND is_paid = true LIMIT 1
  );
  v_has_real_data := v_has_invoice_payments OR v_has_paid_costs;

  ------------------------------------------------------------
  -- Cashflow REALE del mese corrente
  ------------------------------------------------------------
  -- incassi del mese: rate incassate (con le fatture collegate) e fatture senza rata, per data
  SELECT COALESCE(SUM(x.importo), 0) INTO v_real_income
    FROM pg_temp._incassi_kpi x
   WHERE x.data >= v_month_start::date AND x.data < v_month_end::date;
  v_real_income := v_real_income + coalesce(public.incassi_fatture_senza_rata(p_company_id, v_month_start::date), 0)
                                  - coalesce(public.incassi_fatture_senza_rata(p_company_id, v_month_end::date), 0);

  SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2), 0) INTO v_real_outflow
  FROM company_costs
  WHERE company_id = p_company_id
    AND is_paid = true
    AND paid_date BETWEEN v_month_start::date AND (v_month_end - INTERVAL '1 day')::date;

  ------------------------------------------------------------
  -- Forecast 30 giorni: crediti attesi - costi pianificati
  ------------------------------------------------------------
  -- incassi attesi: le rate con la data nei prossimi giorni
  SELECT COALESCE(SUM(rk.residuo), 0) INTO v_forecast_in
    FROM pg_temp._rate_kpi rk
   WHERE rk.expected_date BETWEEN v_now::date AND v_forecast_end::date;

  SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2), 0) INTO v_forecast_out
  FROM company_costs
  WHERE company_id = p_company_id
    AND is_paid = false
    AND due_date BETWEEN v_now::date AND v_forecast_end::date;

  ------------------------------------------------------------
  -- STATS & PREV STATS
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'totalOrders',        COUNT(*)::INT,
    'totalCustomers',     COUNT(DISTINCT o.customer_id)::INT,
    'openTickets',        (
      SELECT COUNT(*)::INT
      FROM tickets t
      WHERE t.company_id = p_company_id
        AND t.status::text NOT IN ('risolto','chiuso','closed','resolved','completato')
    ),
    'totalRevenue',       COALESCE(SUM(o.total_amount), 0),
    'collectedRevenue',   COALESCE(SUM(coalesce((select ik.i from pg_temp._incassato_kpi ik where ik.order_id = o.id), 0)), 0),
    'pendingRevenue',     COALESCE(SUM(coalesce((select dk.r from pg_temp._da_incassare_kpi dk where dk.order_id = o.id), 0)), 0),
    'pendingOrdersCount', COUNT(CASE WHEN coalesce((select dk.r from pg_temp._da_incassare_kpi dk where dk.order_id = o.id), 0) > 0 THEN 1 END)::INT
  ) INTO v_stats
  FROM public.commesse_valore_pattuito o
  WHERE o.company_id = p_company_id
    AND o.created_at BETWEEN p_date_from AND p_date_to
    AND (p_status_id IS NULL OR o.current_status_id = p_status_id);

  SELECT jsonb_build_object(
    'totalOrders',    COUNT(*)::INT,
    'totalCustomers', COUNT(DISTINCT customer_id)::INT
  ) INTO v_prev_stats
  FROM public.commesse_valore_pattuito
  WHERE company_id = p_company_id
    AND created_at BETWEEN (p_date_from - (p_date_to - p_date_from)) AND p_date_from
    AND (p_status_id IS NULL OR current_status_id = p_status_id);

  ------------------------------------------------------------
  -- RECENT ORDERS
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(rq), '[]'::jsonb) INTO v_recent_orders
  FROM (
    SELECT
      o.id,
      o.description,
      o.total_amount,
      o.created_at,
      jsonb_build_object(
        'first_name', COALESCE(p.first_name, ''),
        'last_name',  COALESCE(p.last_name, '')
      ) AS customer,
      CASE WHEN os.id IS NULL THEN NULL
        ELSE jsonb_build_object('name', os.name, 'color', os.color)
      END AS status
    FROM public.commesse_valore_pattuito o
    LEFT JOIN profiles p ON p.id = o.customer_id
    LEFT JOIN order_statuses os ON os.id = o.current_status_id
    WHERE o.company_id = p_company_id
      AND (p_status_id IS NULL OR o.current_status_id = p_status_id)
    ORDER BY o.created_at DESC
    LIMIT 5
  ) rq;

  ------------------------------------------------------------
  -- CASH FLOW — vecchi campi (commerciale) + nuovi (reale)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    -- Campi LEGACY (dato commerciale: ordinato vs pianificato)
    'thisMonthIncome',  (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_start AND v_month_end),
    'thisMonthOutflow', (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_start::date AND v_month_end::date),
    'netCashFlow',      (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_start AND v_month_end)
                      - (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_start::date AND v_month_end::date),
    'nextMonth',        (SELECT COALESCE(SUM(total_amount),0) FROM public.commesse_valore_pattuito
                         WHERE company_id = p_company_id AND created_at BETWEEN v_month_end AND (v_month_end + INTERVAL '1 month'))
                      - (SELECT COALESCE(ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2),0) FROM company_costs
                         WHERE company_id = p_company_id AND due_date BETWEEN v_month_end::date AND (v_month_end + INTERVAL '1 month')::date),
    -- NUOVI campi: cashflow REALE
    'realIncome',       v_real_income,
    'realOutflow',      v_real_outflow,
    'realNet',          v_real_income - v_real_outflow,
    'forecastNext30d',  v_forecast_in - v_forecast_out,
    'forecastInflow',   v_forecast_in,
    'forecastOutflow',  v_forecast_out,
    'hasRealData',      v_has_real_data
  ) INTO v_cash_flow;

  ------------------------------------------------------------
  -- CEO STRIP (invariato)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'revenueThisMonth',  COALESCE(SUM(CASE WHEN o.created_at >= v_month_start THEN o.total_amount ELSE 0 END), 0),
    'revenuePrevMonth',  COALESCE(SUM(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN o.total_amount ELSE 0 END), 0),
    'ordersThisMonth',   COUNT(CASE WHEN o.created_at >= v_month_start THEN 1 END)::INT,
    'ordersPrevMonth',   COUNT(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN 1 END)::INT,
    'marginThisMonth',   COALESCE(SUM(CASE WHEN o.created_at >= v_month_start THEN
                           o.total_amount
                           - COALESCE((SELECT SUM(oi.quantity * oi.purchase_price) FROM order_items oi WHERE oi.order_id = o.id), 0)
                           - COALESCE((SELECT SUM(oet.total_cost) FROM order_external_teams oet WHERE oet.order_id = o.id), 0)
                         ELSE 0 END), 0),
    'marginPrevMonth',   COALESCE(SUM(CASE WHEN o.created_at < v_month_start AND o.created_at >= v_prev_month_start THEN
                           o.total_amount
                           - COALESCE((SELECT SUM(oi.quantity * oi.purchase_price) FROM order_items oi WHERE oi.order_id = o.id), 0)
                           - COALESCE((SELECT SUM(oet.total_cost) FROM order_external_teams oet WHERE oet.order_id = o.id), 0)
                         ELSE 0 END), 0)
  ) INTO v_ceo_strip
  FROM public.commesse_valore_pattuito o
  WHERE o.company_id = p_company_id
    AND o.created_at >= v_prev_month_start;

  ------------------------------------------------------------
  -- URGENT WAREHOUSE ITEMS (invariato)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(uq), '[]'::jsonb) INTO v_urgent_items
  FROM (
    SELECT
      oi.id,
      oi.name,
      o.description                                                     AS "orderCode",
      COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
      GREATEST(0, (o.expected_date - v_now::date))                      AS "daysLeft"
    FROM order_items oi
    JOIN public.commesse_valore_pattuito o   ON o.id = oi.order_id
    LEFT JOIN profiles p ON p.id = o.customer_id
    WHERE o.company_id = p_company_id
      AND o.expected_date IS NOT NULL
      AND o.expected_date BETWEEN v_now::date AND (v_now + INTERVAL '7 days')::date
      AND oi.status IN ('da_ordinare', 'ordinato', 'in_arrivo')
    ORDER BY o.expected_date ASC
    LIMIT 20
  ) uq;

  ------------------------------------------------------------
  -- FINANCIAL ALERTS (aggiornati per usare dati REALI se disponibili)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(fa), '[]'::jsonb) INTO v_financial_alerts
  FROM (
    -- Alert: cashflow reale negativo (se dati reali disponibili)
    SELECT 'error' AS type,
           'Saldo di cassa del mese negativo: ' || translate(to_char(v_real_income - v_real_outflow, 'FM999,999,990.00'), ',.', '.,') || ' €' AS message
    WHERE v_has_real_data AND (v_real_income - v_real_outflow) < 0

    UNION ALL
    -- Alert: forecast 30gg negativo
    SELECT 'warning' AS type,
           'Forecast 30 giorni negativo: incassi previsti insufficienti per coprire i costi pianificati' AS message
    WHERE (v_forecast_in - v_forecast_out) < 0
      AND v_forecast_out > 0

    UNION ALL
    -- Alert: crediti scaduti importanti
    SELECT 'warning' AS type,
           'Crediti scaduti per ' || translate(to_char(
             (SELECT COALESCE(SUM(rk.residuo), 0) FROM pg_temp._rate_kpi rk
              WHERE rk.expected_date < v_now::date AND NOT rk.finanziamento), 'FM999,999,990.00'
           ), ',.', '.,') || ' €' AS message
    WHERE EXISTS (
      SELECT 1 FROM pg_temp._rate_kpi rk
      WHERE rk.expected_date < v_now::date AND NOT rk.finanziamento
      HAVING SUM(rk.residuo) > 1000
    )
  ) fa;

  ------------------------------------------------------------
  -- OPERATIONAL AGENDA (mantiene la chiave weeklyDeadlines per compatibilità,
  -- ma espone fino a 30 giorni così la dashboard può mostrare settimana/mese)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'receivables', COALESCE((
      SELECT jsonb_agg(r)
      FROM (
        SELECT
          o.description                          AS "orderDescription",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS "customerName",
          rk.residuo                             AS amount,
          rk.expected_date::text                 AS "expectedDate",
          GREATEST(0, (rk.expected_date - v_now::date))::int AS "daysLeft"
        FROM pg_temp._rate_kpi rk
        JOIN public.commesse_valore_pattuito o ON o.id = rk.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE rk.expected_date BETWEEN v_now::date AND v_forecast_end::date
        ORDER BY rk.expected_date ASC
        LIMIT 300
      ) r
    ), '[]'::jsonb),
    'companyCosts', COALESCE((
      SELECT jsonb_agg(c)
      FROM (
        SELECT
          name,
          round(amount * (1 + coalesce(vat_rate, 0) / 100), 2) AS amount,
          due_date::text                                       AS "dueDate",
          GREATEST(0, (due_date - v_now::date))::int           AS "daysLeft"
        FROM company_costs
        WHERE company_id = p_company_id
          AND is_paid = false
          AND due_date BETWEEN v_now::date AND v_forecast_end::date
        ORDER BY due_date ASC
        LIMIT 300
      ) c
    ), '[]'::jsonb),
    'upcomingWorks', COALESCE((
      SELECT jsonb_agg(w)
      FROM (
        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          CASE
            WHEN o.work_start_date <= v_now::date
             AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date
            THEN v_now::date
            ELSE o.work_start_date
          END::text                                                        AS "workDate",
          GREATEST(0, (
            CASE
              WHEN o.work_start_date <= v_now::date
               AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date
              THEN v_now::date
              ELSE o.work_start_date
            END - v_now::date
          ))::int                                                          AS "daysLeft",
          'order'                                                          AS source,
          CASE
            WHEN COALESCE(o.work_end_date, o.work_start_date) > o.work_start_date
            THEN 'Lavori in corso'
            ELSE 'Inizio lavori'
          END                                                             AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.work_start_date IS NOT NULL
          AND o.work_start_date <= v_forecast_end::date
          AND COALESCE(o.work_end_date, o.work_start_date) >= v_now::date

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          o.expected_date::text                                            AS "workDate",
          GREATEST(0, (o.expected_date - v_now::date))::int                AS "daysLeft",
          'order'                                                          AS source,
          'Posa prevista'                                                  AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.expected_date IS NOT NULL
          AND o.expected_date BETWEEN v_now::date AND v_forecast_end::date
          AND (o.work_start_date IS NULL OR o.expected_date <> o.work_start_date)

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, 'Commessa')                AS "orderCode",
          COALESCE(p.first_name || ' ' || p.last_name, 'Cliente')          AS "customerName",
          o.warehouse_arrival_date::text                                   AS "workDate",
          GREATEST(0, (o.warehouse_arrival_date - v_now::date))::int       AS "daysLeft",
          'warehouse'                                                      AS source,
          'Arrivo materiali'                                               AS "kindLabel"
        FROM public.commesse_valore_pattuito o
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = p_company_id
          AND o.warehouse_arrival_date IS NOT NULL
          AND o.warehouse_arrival_date BETWEEN v_now::date AND v_forecast_end::date

        UNION ALL

        SELECT
          COALESCE(o.order_code, o.description, a.title, 'Appuntamento')    AS "orderCode",
          COALESCE(op.first_name || ' ' || op.last_name, cp.first_name || ' ' || cp.last_name, 'Cliente') AS "customerName",
          a.appointment_date::text                                         AS "workDate",
          GREATEST(0, (a.appointment_date - v_now::date))::int             AS "daysLeft",
          'appointment'                                                    AS source,
          CASE
            WHEN a.appointment_type IN ('inizio_lavori','fine_lavori','posa_prova','collaudo','verifica_cantiere')
            THEN 'Appuntamento lavori'
            ELSE 'Appuntamento'
          END                                                             AS "kindLabel"
        FROM appointments a
        LEFT JOIN public.commesse_valore_pattuito o ON o.id = a.order_id
        LEFT JOIN profiles op ON op.id = o.customer_id
        LEFT JOIN marketing_contacts cp ON cp.id = a.contact_id
        WHERE a.company_id = p_company_id
          AND a.appointment_date BETWEEN v_now::date AND v_forecast_end::date
          AND COALESCE(LOWER(a.status), '') NOT IN ('cancelled', 'canceled', 'annullato', 'annullata')
        ORDER BY "workDate" ASC
        LIMIT 80
      ) w
    ), '[]'::jsonb)
  ) INTO v_weekly_deadlines;

  ------------------------------------------------------------
  -- MONTHLY BALANCE: ora include sia commerciale che reale
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(mb ORDER BY mb.month), '[]'::jsonb)
  INTO v_monthly_balance
  FROM (
    SELECT
      TO_CHAR(m.month, 'Mon YY') AS month,
      -- Commerciale (legacy)
      COALESCE((SELECT SUM(total_amount) FROM public.commesse_valore_pattuito
                WHERE company_id = p_company_id AND date_trunc('month', created_at) = m.month), 0) AS entrate,
      COALESCE((SELECT ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = p_company_id AND date_trunc('month', due_date::timestamptz) = m.month), 0) AS uscite,
      -- Reale
      COALESCE((SELECT SUM(x.importo) FROM pg_temp._incassi_kpi x
                WHERE date_trunc('month', x.data::timestamptz) = m.month), 0)
        + coalesce(public.incassi_fatture_senza_rata(p_company_id, m.month::date), 0)
        - coalesce(public.incassi_fatture_senza_rata(p_company_id, (m.month + interval '1 month')::date), 0) AS "realEntrate",
      COALESCE((SELECT ROUND(SUM(amount * (1 + coalesce(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = p_company_id AND is_paid = true
                  AND date_trunc('month', paid_date::timestamptz) = m.month), 0) AS "realUscite"
    FROM (SELECT generate_series(
           date_trunc('month', NOW() - INTERVAL '5 months'),
           date_trunc('month', NOW()),
           INTERVAL '1 month') AS month) m
  ) mb;

  ------------------------------------------------------------
  -- REVENUE YTD (invariato)
  ------------------------------------------------------------
  SELECT COALESCE(jsonb_agg(ry ORDER BY ry.month), '[]'::jsonb)
  INTO v_revenue_ytd
  FROM (
    SELECT
      TO_CHAR(m.month, 'Mon') AS month,
      COALESCE((SELECT SUM(total_amount) FROM public.commesse_valore_pattuito
                WHERE company_id = p_company_id
                  AND date_trunc('month', created_at) = m.month
                  AND (p_status_id IS NULL OR current_status_id = p_status_id)), 0) AS revenue
    FROM (SELECT generate_series(v_year_start, date_trunc('month', NOW()), INTERVAL '1 month') AS month) m
  ) ry;

  ------------------------------------------------------------
  -- AGING RECEIVABLES (invariato)
  ------------------------------------------------------------
  SELECT jsonb_build_object(
    'overdue',   COALESCE(SUM(CASE WHEN expected_date < v_now::date THEN due_amount ELSE 0 END),0),
    'thisWeek',  COALESCE(SUM(CASE WHEN expected_date >= v_now::date AND expected_date <= v_week_end::date
                                     AND expected_date < v_month_end::date THEN due_amount ELSE 0 END),0),
    'thisMonth', COALESCE(SUM(CASE WHEN expected_date > v_week_end::date AND expected_date < v_month_end::date THEN due_amount ELSE 0 END),0),
    'future',    COALESCE(SUM(CASE WHEN expected_date >= v_month_end::date THEN due_amount ELSE 0 END),0),
    'undated',   COALESCE(SUM(CASE WHEN expected_date IS NULL THEN due_amount ELSE 0 END),0)
  ) INTO v_aging
  FROM (
    -- per data della rata; la rata della finanziaria non è un credito scaduto
    SELECT rk.expected_date, rk.residuo AS due_amount
      FROM pg_temp._rate_kpi rk
     WHERE NOT (rk.finanziamento AND rk.expected_date < v_now::date)
  ) normalized_orders
  WHERE due_amount > 0;

  ------------------------------------------------------------
  -- RESULT
  ------------------------------------------------------------
  RETURN jsonb_build_object(
    'stats',            v_stats,
    'prevStats',        v_prev_stats,
    'recentOrders',     COALESCE(v_recent_orders, '[]'::jsonb),
    'cashFlow',         v_cash_flow,
    'ceoStrip',         v_ceo_strip,
    'urgentItems',      COALESCE(v_urgent_items, '[]'::jsonb),
    'financialAlerts',  COALESCE(v_financial_alerts, '[]'::jsonb),
    'weeklyDeadlines',  v_weekly_deadlines,
    'monthlyBalance',   COALESCE(v_monthly_balance, '[]'::jsonb),
    'revenueYTD',       COALESCE(v_revenue_ytd, '[]'::jsonb),
    'agingReceivables', v_aging
  );
END;
$function$;
revoke all on function private.commercial_rls_rpc_21627(uuid,timestamp with time zone,timestamp with time zone,uuid) from public; grant execute on function private.commercial_rls_rpc_21627(uuid,timestamp with time zone,timestamp with time zone,uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.get_metric(p_metric_id text, p_filters jsonb DEFAULT '{}'::jsonb, p_aggregation text DEFAULT NULL::text, p_breakdown text DEFAULT 'none'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

DECLARE
  v_user_id     UUID := auth.uid();
  v_company_id  UUID;
  v_catalog     public.metric_catalog%ROWTYPE;
  v_from        TIMESTAMPTZ;
  v_to          TIMESTAMPTZ;
  v_agg         TEXT;
  v_breakdown   TEXT := COALESCE(p_breakdown, 'none');
  v_value       NUMERIC;
  v_breakdown_rows JSONB := '[]'::jsonb;
  v_status_id   UUID;
  v_customer_id UUID;
BEGIN PERFORM private.commercial_assert_legacy_report(public.get_my_company_id());
  -- 1. Auth & company context
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  -- Azienda effettiva (vista cliente, multi-azienda); il blocco lo guardava get_user_company_id
  v_company_id := CASE WHEN public.utente_bloccato() THEN NULL ELSE public.get_my_company_id() END;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'No company context for user' USING ERRCODE = '42501';
  END IF;

  -- 2. Load metric from catalog
  SELECT * INTO v_catalog FROM public.metric_catalog
  WHERE id = p_metric_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Metric % not found or inactive', p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 3. Role check
  IF v_catalog.requires_role IS NOT NULL
     AND NOT public.has_role(v_user_id, v_catalog.requires_role::app_role) THEN
    RAISE EXCEPTION 'Insufficient role for metric %', p_metric_id USING ERRCODE = '42501';
  END IF;

  -- 3b. Il permesso della categoria (puo_vedere_metrica): lo stesso delle pagine.
  IF NOT public.puo_vedere_metrica(v_company_id, v_catalog.category) THEN
    RAISE EXCEPTION 'Non hai il permesso di vedere questo dato (%)', p_metric_id USING ERRCODE = '42501';
  END IF;

  -- 4. Aggregation validation
  v_agg := COALESCE(p_aggregation, v_catalog.default_aggregation);
  IF NOT (v_agg = ANY(v_catalog.allowed_aggregations)) THEN
    RAISE EXCEPTION 'Aggregation % not allowed for metric %', v_agg, p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 5. Breakdown validation
  IF NOT (v_breakdown = ANY(v_catalog.allowed_dimensions)) THEN
    RAISE EXCEPTION 'Breakdown % not allowed for metric %', v_breakdown, p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 6. Period parsing
  SELECT from_ts, to_ts INTO v_from, v_to FROM public._dashboard_parse_period(p_filters);

  -- 7. Optional filter IDs (validati come UUID)
  v_status_id   := NULLIF(p_filters->>'status_id', '')::UUID;
  v_customer_id := NULLIF(p_filters->>'customer_id', '')::UUID;

  -- ─────────── DISPATCHER ───────────

  -- ═══ FINANZA (storico) ═══
  IF p_metric_id = 'revenue_total' THEN
    IF v_breakdown = 'none' THEN
      SELECT COALESCE(SUM(total_amount + public.commessa_varianti_approvate(id)), 0) INTO v_value FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        AND (v_status_id IS NULL OR current_status_id = v_status_id)
        AND (v_customer_id IS NULL OR customer_id = v_customer_id);
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               SUM(total_amount + public.commessa_varianti_approvate(id)) AS value
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'order_status' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value)), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(os.id::text, 'none') AS key,
               COALESCE(os.name, 'Senza stato') AS label,
               SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o LEFT JOIN order_statuses os ON os.id = o.current_status_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY os.id, os.name
      ) r;
    END IF;

  ELSIF p_metric_id = 'revenue_real' THEN
    IF v_breakdown = 'none' THEN
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM (-- fatture importate: solo per chi non fattura dall'app (la Demo 2 le ha in tutti e due)
            select ip.amount, ip.payment_date, ip.company_id from invoice_payments ip
             where not exists (select 1 from public.movimenti_cassa_native mm
                                where mm.company_id = ip.company_id and mm.tipo = 'incasso' and mm.documento_id is not null)
            union all
            -- fatture emesse dall'app
            select m.importo, m.data_movimento, m.company_id from public.movimenti_cassa_native m
             where m.tipo = 'incasso' and m.documento_id is not null
            union all
            -- rate pagate senza fattura, con l'importo che conta (il saldo è il residuo)
            select x.importo, x.paid_date, v_company_id from public.rate_importi(v_company_id) x
             where x.is_paid and x.paid_date is not null
               and x.documento_fiscale_id is null and x.invoice_id is null) incassi
      WHERE company_id = v_company_id AND payment_date BETWEEN v_from::date AND v_to::date;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', payment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM payment_date)::int] || to_char(payment_date, ' YY')  AS label,
               SUM(amount) AS value
        FROM (-- fatture importate: solo per chi non fattura dall'app (la Demo 2 le ha in tutti e due)
            select ip.amount, ip.payment_date, ip.company_id from invoice_payments ip
             where not exists (select 1 from public.movimenti_cassa_native mm
                                where mm.company_id = ip.company_id and mm.tipo = 'incasso' and mm.documento_id is not null)
            union all
            -- fatture emesse dall'app
            select m.importo, m.data_movimento, m.company_id from public.movimenti_cassa_native m
             where m.tipo = 'incasso' and m.documento_id is not null
            union all
            -- rate pagate senza fattura, con l'importo che conta (il saldo è il residuo)
            select x.importo, x.paid_date, v_company_id from public.rate_importi(v_company_id) x
             where x.is_paid and x.paid_date is not null
               and x.documento_fiscale_id is null and x.invoice_id is null) incassi WHERE company_id = v_company_id AND payment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    END IF;

  ELSIF p_metric_id = 'margin_total' THEN
    SELECT round(COALESCE(SUM(vm.margine), 0), 2) INTO v_value
      FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o JOIN public.v_ordine_marginalita vm ON vm.id = o.id
    WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'payments_real' THEN
    IF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value)), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(category, 'senza categoria') AS key,
               COALESCE(category, 'senza categoria') AS label,
               SUM(amount) AS value
        FROM company_costs WHERE company_id = v_company_id AND is_paid = true
          AND paid_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM company_costs
      WHERE company_id = v_company_id AND is_paid = true
        AND paid_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'overdue_receivables' THEN
    -- Rate scadute da incassare, con la regola della scheda commessa (public.rate_da_incassare).
    IF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               COALESCE(SUM(x.residuo), 0) AS value
        FROM public.rate_da_incassare(v_company_id) x
        JOIN public.orders o ON o.id = x.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE x.expected_date < CURRENT_DATE AND x.residuo > 0 AND NOT x.finanziamento
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COALESCE(SUM(x.residuo), 0) INTO v_value
        FROM public.rate_da_incassare(v_company_id) x
       WHERE x.expected_date < CURRENT_DATE AND NOT x.finanziamento;
    END IF;

  ELSIF p_metric_id = 'cashflow_forecast_30d' THEN
    -- Rate da incassare nei prossimi 30 giorni meno i costi da pagare, tutto IVA inclusa.
    SELECT
      COALESCE((SELECT SUM(x.residuo) FROM public.rate_da_incassare(v_company_id) x
                 WHERE x.expected_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'), 0)
      -
      COALESCE((SELECT round(SUM(amount * (1 + COALESCE(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = v_company_id AND is_paid = false
                  AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'), 0)
    INTO v_value;



  -- ═══ ORDINI (storico) ═══
  ELSIF p_metric_id = 'orders_count' THEN
    IF v_breakdown = 'none' THEN
      SELECT COUNT(*) INTO v_value FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        AND (v_status_id IS NULL OR current_status_id = v_status_id);
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'order_status' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(os.id::text, 'none') AS key,
               COALESCE(os.name, 'Senza stato') AS label,
               COUNT(*) AS value
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o LEFT JOIN order_statuses os ON os.id = o.current_status_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY os.id, os.name
      ) r;
    END IF;

  ELSIF p_metric_id = 'orders_open' THEN
    SELECT COUNT(*) INTO v_value FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o
    WHERE o.company_id = v_company_id
      AND public.commessa_aperta(o.company_id, o.current_status_id, o.status, o.fulfillment_status);

  ELSIF p_metric_id = 'order_avg_value' THEN
    SELECT COALESCE(AVG(total_amount + public.commessa_varianti_approvate(id)), 0) INTO v_value FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'order_avg_duration' THEN
    SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (expected_date::timestamptz - created_at)) / 86400), 0) INTO v_value
    FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id
      AND expected_date IS NOT NULL
      AND created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'orders_by_status' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
      SELECT COALESCE(os.id::text, 'none') AS key,
             COALESCE(os.name, 'Senza stato') AS label,
             COUNT(*) AS value
      FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o LEFT JOIN order_statuses os ON os.id = o.current_status_id
      WHERE o.company_id = v_company_id
      GROUP BY os.id, os.name
    ) r;

  -- ═══ CLIENTI (storico) ═══
  ELSIF p_metric_id = 'customers_total' THEN
    SELECT COUNT(DISTINCT customer_id) INTO v_value FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id;

  ELSIF p_metric_id = 'customers_new' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', first_order), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM first_order)::int] || to_char(first_order, ' YY')  AS label,
               COUNT(*) AS value
        FROM (
          SELECT customer_id, MIN(created_at) AS first_order
          FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id
          GROUP BY customer_id
        ) x
        WHERE first_order BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (
        SELECT customer_id, MIN(created_at) AS first_order
        FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') orders WHERE company_id = v_company_id
        GROUP BY customer_id
      ) x WHERE first_order BETWEEN v_from AND v_to;
    END IF;

  ELSIF p_metric_id = 'customers_top' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
      SELECT o.customer_id::text AS key,
             COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
             SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
      FROM (select * from public.orders where deleted_at is null and order_type <> 'interna') o LEFT JOIN profiles p ON p.id = o.customer_id
      WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
      GROUP BY o.customer_id, p.first_name, p.last_name
      ORDER BY 3 DESC
      LIMIT 10
    ) r;

  -- ═══ MARKETING (NUOVO) ═══
  ELSIF p_metric_id = 'leads_new' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', created_at), 'YYYY-WW') AS key,
               to_char(date_trunc('week', created_at), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS key,
               to_char(date_trunc('day', created_at), 'DD/MM') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(source), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(source), ''), 'Senza fonte') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM marketing_contacts
      WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to;
    END IF;

  ELSIF p_metric_id = 'opportunities_open' THEN
    IF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'bucket' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(s.id::text, 'none') AS key,
               COALESCE(s.name, 'Nessuna fase') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN marketing_pipeline_stages s ON s.id = o.stage_id
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY s.id, s.name
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'open';
    END IF;

  ELSIF p_metric_id = 'pipeline_value' THEN
    IF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COALESCE(SUM(o.value), 0) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'bucket' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(s.id::text, 'none') AS key,
               COALESCE(s.name, 'Nessuna fase') AS label,
               COALESCE(SUM(o.value), 0) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN marketing_pipeline_stages s ON s.id = o.stage_id
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY s.id, s.name
      ) r;
    ELSE
      SELECT COALESCE(SUM(value), 0) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'open';
    END IF;

  ELSIF p_metric_id = 'opportunities_won' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', won_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM won_at)::int] || to_char(won_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
        WHERE company_id = v_company_id AND status = 'won'
          AND won_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'won'
          AND o.won_at BETWEEN v_from AND v_to
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'won'
        AND won_at BETWEEN v_from AND v_to;
    END IF;

  -- ═══ APPUNTAMENTI (NUOVO) ═══
  ELSIF p_metric_id = 'appointments_count' THEN
    IF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(appointment_date, 'YYYY-MM-DD') AS key,
               to_char(appointment_date, 'DD/MM') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', appointment_date), 'YYYY-WW') AS key,
               to_char(date_trunc('week', appointment_date), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', appointment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM appointment_date)::int] || to_char(appointment_date, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.status IS DISTINCT FROM 'annullato' AND a.cancelled_at IS NULL AND a.appointment_type IS DISTINCT FROM 'blocked'
          AND a.appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(appointment_type, ''), 'Generico') AS key,
               COALESCE(NULLIF(appointment_type, ''), 'Generico') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY appointment_type
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
        AND appointment_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'appointments_completed' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', appointment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM appointment_date)::int] || to_char(appointment_date, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked' AND (is_completed = true OR status IN ('completato','presentato'))
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.status IS DISTINCT FROM 'annullato' AND a.cancelled_at IS NULL AND a.appointment_type IS DISTINCT FROM 'blocked' AND (a.is_completed = true OR a.status IN ('completato','presentato'))
          AND a.appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked' AND (is_completed = true OR status IN ('completato','presentato'))
        AND appointment_date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- ═══ TESORERIA (NUOVO) ═══
  ELSIF p_metric_id = 'cash_balance' THEN
 PERFORM public.richiedi_saldi_bancari(v_company_id);
    IF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(account_type, ''), 'altro') AS key,
               COALESCE(NULLIF(account_type, ''), 'Altro') AS label,
               COALESCE(SUM(current_balance), 0) AS value
        FROM bank_accounts
        WHERE company_id = v_company_id AND COALESCE(is_active, true) = true
        GROUP BY account_type
      ) r;
    ELSE
      SELECT COALESCE(SUM(current_balance), 0) INTO v_value FROM bank_accounts
      WHERE company_id = v_company_id AND COALESCE(is_active, true) = true;
    END IF;

  ELSIF p_metric_id = 'bank_inflows' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', booking_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM booking_date)::int] || to_char(booking_date, ' YY') AS label,
               COALESCE(SUM(amount), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'credit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(category, ''), 'Senza categoria') AS key,
               COALESCE(NULLIF(category, ''), 'Senza categoria') AS label,
               COALESCE(SUM(amount), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'credit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM bank_transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'credit'
        AND booking_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'bank_outflows' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', booking_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM booking_date)::int] || to_char(booking_date, ' YY') AS label,
               COALESCE(SUM(ABS(amount)), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'debit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(category, ''), 'Senza categoria') AS key,
               COALESCE(NULLIF(category, ''), 'Senza categoria') AS label,
               COALESCE(SUM(ABS(amount)), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'debit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(ABS(amount)), 0) INTO v_value FROM bank_transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'debit'
        AND booking_date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- ═══ MAGAZZINO (NUOVO) ═══
  ELSIF p_metric_id = 'stock_low' THEN
    SELECT COUNT(*) INTO v_value FROM warehouse_stock
    WHERE company_id = v_company_id
      AND COALESCE(min_stock_level, 0) > 0
      AND quantity <= min_stock_level;

  -- ═══ INSTALLMENTS (NUOVO) ═══
  ELSIF p_metric_id = 'installments_overdue' THEN
    -- Rate scadute con la regola della scheda commessa (senza la rata della finanziaria).
    IF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               COALESCE(SUM(x.residuo), 0) AS value
        FROM public.rate_da_incassare(v_company_id) x
        JOIN public.orders o ON o.id = x.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE x.expected_date < CURRENT_DATE AND x.residuo > 0 AND NOT x.finanziamento
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COALESCE(SUM(x.residuo), 0) INTO v_value
        FROM public.rate_da_incassare(v_company_id) x
       WHERE x.expected_date < CURRENT_DATE AND NOT x.finanziamento;
    END IF;

  -- ═══ KPI COMMERCIALI (tappa 5, 18/12/2026) ═══
  -- Spesa pubblicitaria: la stessa fonte della dashboard Marketing (campaign_costs, per giorno).
  -- Senza righe nel periodo il valore è NULL («nessun dato»), non 0: un costo per contatto a 0 € sarebbe falso.
  ELSIF p_metric_id = 'ad_spend' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', cc.date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM cc.date)::int] || to_char(cc.date, ' YY') AS label,
               SUM(cc.spend_amount) AS value
        FROM campaign_costs cc
        WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(cc.source), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(cc.source), ''), 'Senza fonte') AS label,
               SUM(cc.spend_amount) AS value
        FROM campaign_costs cc
        WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSE
      SELECT SUM(cc.spend_amount) INTO v_value FROM campaign_costs cc
      WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- Contratti firmati, numero e valore: la stessa regola della dashboard Marketing
  -- (marketing_vendite_periodo: preventivi accettati o convertiti + opportunità vinte senza preventivo),
  -- con le stesse restrizioni di chi guarda: solo i propri se «solo assegnati», fuori le pipeline nascoste.
  ELSIF p_metric_id IN ('contracts_signed', 'contracts_value') THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', v.quando), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM v.quando)::int] || to_char(v.quando, ' YY') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(v.fonte), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(v.fonte), ''), 'Senza fonte') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(v.venditore::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        LEFT JOIN profiles p ON p.id = v.venditore
        GROUP BY v.venditore, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT CASE WHEN p_metric_id = 'contracts_value' THEN COALESCE(SUM(v.valore), 0) ELSE COUNT(*) END INTO v_value
      FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v;
    END IF;

  -- Appuntamenti fissati: contano per il giorno in cui sono stati PRESI (created_at), non per la data
  -- dell'appuntamento. Fuori gli slot bloccati; gli annullati restano, perché erano stati fissati.
  ELSIF p_metric_id = 'appointments_booked' THEN
    IF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(created_at, 'YYYY-MM-DD') AS key,
               to_char(created_at, 'DD/MM') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', created_at), 'YYYY-WW') AS key,
               to_char(date_trunc('week', created_at), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(a.is_blocked_slot, false)
          AND a.created_at BETWEEN v_from AND v_to
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
        AND created_at BETWEEN v_from AND v_to;
    END IF;


  ELSE
    RAISE EXCEPTION 'Metric % not implemented yet', p_metric_id USING ERRCODE = '22023';
  END IF;

  -- ─────────── Return ───────────
  RETURN jsonb_build_object(
    'value',     v_value,
    'breakdown', v_breakdown_rows,
    'meta', jsonb_build_object(
      'metric_id',     p_metric_id,
      'aggregation',   v_agg,
      'breakdown_dim', v_breakdown,
      'period_from',   v_from,
      'period_to',     v_to,
      'generated_at',  NOW()
    )
  );
END 
$function$;
revoke all on function public.get_metric(text,jsonb,text,text) from public; grant execute on function public.get_metric(text,jsonb,text,text) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.incassato_rate_periodo(p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_956219($1,$2); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_956219($1,$2); ELSE RETURN public.commercial_guard_rpc_956219($1,$2); END IF;END $function$;
revoke all on function public.incassato_rate_periodo(date,date) from public; grant execute on function public.incassato_rate_periodo(date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.incassato_rate_periodo(p_company_id uuid, p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1129838($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1129838($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_1129838($1,$2,$3); END IF;END $function$;
revoke all on function public.incassato_rate_periodo(uuid,date,date) from public; grant execute on function public.incassato_rate_periodo(uuid,date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_956219(p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]);RETURN private.commercial_raw_rpc_956219($1,$2); END $function$;
revoke all on function public.commercial_guard_rpc_956219(date,date) from public; grant execute on function public.commercial_guard_rpc_956219(date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1129838(p_company_id uuid, p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_1129838($1,$2,$3); END $function$;
revoke all on function public.commercial_guard_rpc_1129838(uuid,date,date) from public; grant execute on function public.commercial_guard_rpc_1129838(uuid,date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_956219(p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid := public.get_my_company_id();
begin
  if auth.uid() is null or v_company is null or public.utente_bloccato()
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', v_company), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), v_company), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', v_company), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return coalesce((select round(sum(x.importo), 2) from public.rate_incassi(v_company) x
                    where x.data between p_da and p_a), 0);
end $function$;
revoke all on function private.commercial_raw_rpc_956219(date,date) from public;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1129838(p_company_id uuid, p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if auth.uid() is null or public.utente_bloccato()
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), p_company_id), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return coalesce((select round(sum(x.importo), 2) from public.rate_incassi(p_company_id) x
                    where x.data between p_da and p_a), 0);
end $function$;
revoke all on function private.commercial_raw_rpc_1129838(uuid,date,date) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1129838(p_company_id uuid, p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if auth.uid() is null or public.utente_bloccato()
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), p_company_id), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return coalesce((select round(sum(x.importo), 2) from private.rate_incassi(p_company_id) x
                    where x.data between p_da and p_a), 0);
end $function$;
revoke all on function private.commercial_rls_rpc_1129838(uuid,date,date) from public; grant execute on function private.commercial_rls_rpc_1129838(uuid,date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_956219(p_da date, p_a date)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_company uuid := public.get_my_company_id();
begin
  if auth.uid() is null or v_company is null or public.utente_bloccato()
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', v_company), false)
             or coalesce(public.puo_vedere_costi(auth.uid(), v_company), false)
             or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', v_company), false)) then
    raise exception 'Non puoi vedere gli incassi di questa azienda.' using errcode = '42501';
  end if;
  return coalesce((select round(sum(x.importo), 2) from private.rate_incassi(v_company) x
                    where x.data between p_da and p_a), 0);
end $function$;
revoke all on function private.commercial_rls_rpc_956219(date,date) from public; grant execute on function private.commercial_rls_rpc_956219(date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.previsionale_rate_commesse(p_company_id uuid)
 RETURNS TABLE(id uuid, order_id uuid, amount numeric, label text, type text, expected_date date, is_paid boolean, paid_date date, invoice_id uuid, documento_fiscale_id uuid, order_code text, order_deleted_at timestamp with time zone, client_name text, client_company text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_1201551($1);RETURN; END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_1201551($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_1201551($1);RETURN; END IF;END $function$;
revoke all on function public.previsionale_rate_commesse(uuid) from public; grant execute on function public.previsionale_rate_commesse(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1201551(p_company_id uuid)
 RETURNS TABLE(id uuid, order_id uuid, amount numeric, label text, type text, expected_date date, is_paid boolean, paid_date date, invoice_id uuid, documento_fiscale_id uuid, order_code text, order_deleted_at timestamp with time zone, client_name text, client_company text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_1201551($1); RETURN; END $function$;
revoke all on function public.commercial_guard_rpc_1201551(uuid) from public; grant execute on function public.commercial_guard_rpc_1201551(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1201551(p_company_id uuid)
 RETURNS TABLE(id uuid, order_id uuid, amount numeric, label text, type text, expected_date date, is_paid boolean, paid_date date, invoice_id uuid, documento_fiscale_id uuid, order_code text, order_deleted_at timestamp with time zone, client_name text, client_company text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_forecast', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_controllo_gestione', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false) then
    raise exception 'Non puoi vedere le rate di questa azienda' using errcode = '42501';
  end if;
  return query
    select i.id, i.order_id, i.amount::numeric, i.label::text, i.type::text, i.expected_date::date,
           i.is_paid, i.paid_date::date, i.invoice_id, i.documento_fiscale_id,
           o.order_code::text, o.deleted_at, o.client_name::text, o.client_company::text
      from public.order_installments i
      join public.orders o on o.id = i.order_id
     where o.company_id = p_company_id;
end
$function$;
revoke all on function private.commercial_raw_rpc_1201551(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1201551(p_company_id uuid)
 RETURNS TABLE(id uuid, order_id uuid, amount numeric, label text, type text, expected_date date, is_paid boolean, paid_date date, invoice_id uuid, documento_fiscale_id uuid, order_code text, order_deleted_at timestamp with time zone, client_name text, client_company text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role()
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_forecast', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_controllo_gestione', p_company_id), false)
     and not coalesce(public.has_permission_for_company(auth.uid(), 'can_view_cruscotto', p_company_id), false)
     and not coalesce(public.user_can_read_accountant_company(p_company_id), false) then
    raise exception 'Non puoi vedere le rate di questa azienda' using errcode = '42501';
  end if;
  return query
    select i.id, i.order_id, i.amount::numeric, i.label::text, i.type::text, i.expected_date::date,
           i.is_paid, i.paid_date::date, i.invoice_id, i.documento_fiscale_id,
           o.order_code::text, o.deleted_at, o.client_name::text, o.client_company::text
      from public.order_installments i
      join public.orders o on o.id = i.order_id
     where o.company_id = p_company_id;
end
$function$;
revoke all on function private.commercial_rls_rpc_1201551(uuid) from public; grant execute on function private.commercial_rls_rpc_1201551(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.riepilogo_mattino(p_company_id uuid, p_giorni_preventivo integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_601680($1,$2); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_601680($1,$2); ELSE RETURN public.commercial_guard_rpc_601680($1,$2); END IF;END $function$;
revoke all on function public.riepilogo_mattino(uuid,integer) from public; grant execute on function public.riepilogo_mattino(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_601680(p_company_id uuid, p_giorni_preventivo integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_601680($1,$2); END $function$;
revoke all on function public.commercial_guard_rpc_601680(uuid,integer) from public; grant execute on function public.commercial_guard_rpc_601680(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_601680(p_company_id uuid, p_giorni_preventivo integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_scadenze   jsonb;
  v_cantieri   jsonb;
  v_preventivi jsonb;
  v_silenzi    jsonb;
BEGIN
  IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  -- ── 1. Quello che è scaduto e non è stato incassato ───────────────────────
  -- Le fatture al netto delle note di credito: una fattura stornata non è un
  -- credito, e sollecitarla è il modo migliore per perdere un cliente.
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'scaduta_da' DESC), '[]'::jsonb)
    INTO v_scadenze
    FROM (
      SELECT jsonb_build_object(
               'tipo', 'fattura',
               'riferimento', coalesce(d.numero, '—'),
               'cliente', coalesce(nullif(btrim(d.cliente_snapshot ->> 'denominazione'), ''), 'senza nome'),
               'importo', round(coalesce(d.totale_da_pagare, d.totale_documento, 0)
                                - coalesce(d.importo_pagato, 0)
                                - public.documento_stornato(d.id), 2),
               'scadenza', d.data_scadenza,
               'scaduta_da', (CURRENT_DATE - d.data_scadenza),
               'azione', 'Sollecita il pagamento',
               'dove', '/azienda/documenti/' || d.id::text) AS x
        FROM public.documenti_fiscali d
       WHERE d.company_id = p_company_id AND d.deleted_at IS NULL
         AND public.documento_segno(d.tipo) = 1
         AND d.data_scadenza IS NOT NULL AND d.data_scadenza < CURRENT_DATE
         AND coalesce(d.totale_da_pagare, d.totale_documento, 0)
             - coalesce(d.importo_pagato, 0) - public.documento_stornato(d.id) > 0
       UNION ALL
      SELECT jsonb_build_object(
               'tipo', 'rata di commessa',
               'riferimento', r.label,
               'cliente', r.cliente,
               'importo', round(r.residuo, 2),
               'scadenza', r.expected_date,
               'scaduta_da', (CURRENT_DATE - r.expected_date),
               'azione', 'Verifica l''incasso della rata',
               'dove', '/azienda/commesse/' || r.order_id::text)
        FROM public.rate_da_incassare_dettaglio(p_company_id) r
       WHERE r.residuo > 0 AND NOT r.finanziamento
         AND r.expected_date IS NOT NULL AND r.expected_date < CURRENT_DATE
       ORDER BY 1 DESC
       LIMIT 15
    ) s;

  -- ── 2. I cantieri che stanno perdendo ─────────────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'margine_perc')::numeric ASC), '[]'::jsonb)
    INTO v_cantieri
    FROM (
      SELECT jsonb_build_object(
               'commessa', coalesce(v.order_code, '—'),
               'cliente', nullif(btrim(v.cliente_nome), ''),
               'preventivo', round(v.preventivo_totale, 2),
               'consuntivo', round(v.consuntivo, 2),
               'margine', round(v.margine, 2),
               'margine_perc', round(v.margine_perc, 2),
               'stato', coalesce(st.semaforo,
                          CASE WHEN v.margine_perc < 0 THEN 'rosso' ELSE 'giallo' END),
               'ultima_causa', st.ultima_causa,
               'azione', CASE WHEN v.margine_perc < 0
                              THEN 'Il cantiere è in perdita: rivedi i costi o chiedi una variante'
                              ELSE 'Margine sotto soglia: controlla le voci di costo' END,
               'dove', '/azienda/commesse/' || v.id::text) AS x
        FROM public.v_ordine_marginalita v
        LEFT JOIN public.ordine_margine_stato st ON st.order_id = v.id
       WHERE v.company_id = p_company_id
         AND v.preventivo_totale > 0
         AND v.margine_perc < coalesce(
               (SELECT g.marginalita_soglia_perc FROM public.company_governance_settings g
                 WHERE g.company_id = p_company_id), 15)
       ORDER BY v.margine_perc ASC
       LIMIT 10
    ) s;

  -- ── 3. I preventivi fermi ─────────────────────────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'fermo_da')::int DESC), '[]'::jsonb)
    INTO v_preventivi
    FROM (
      SELECT jsonb_build_object(
               'cliente', coalesce(nullif(btrim(q.client_name), ''),
                                   nullif(btrim(q.client_company), ''), 'senza nome'),
               'importo', round(coalesce(q.total, 0), 2),
               'stato', q.status,
               'visto_dal_cliente', q.viewed_at IS NOT NULL,
               'inviato_il', q.sent_at::date,
               'fermo_da', (CURRENT_DATE - q.sent_at::date),
               'scade_il', q.expires_at::date,
               -- «visto» non è uno stato: il normalizzatore lo riporta a
               -- 'inviata' e segna viewed_at. La differenza sta lì.
               'azione', CASE WHEN q.viewed_at IS NOT NULL
                              THEN 'L''ha aperto e non ha risposto: chiama'
                              ELSE 'Inviato e nessuna risposta: fai un sollecito' END,
               'dove', '/azienda/preventivi/' || q.id::text) AS x
        FROM public.quotes q
       WHERE q.company_id = p_company_id
         AND public.normalizza_stato_preventivo(q.status) = 'inviata'
         AND q.sent_at IS NOT NULL
         AND q.sent_at::date <= CURRENT_DATE - greatest(p_giorni_preventivo, 1)
       ORDER BY q.sent_at ASC
       LIMIT 10
    ) s;

  -- ── 4. Chi ha scritto e non ha avuto risposta ─────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'da_ore')::numeric DESC), '[]'::jsonb)
    INTO v_silenzi
    FROM (
      SELECT jsonb_build_object(
               'canale', 'WhatsApp',
               'da', m.from_phone,
               'ricevuto', m.created_at,
               'da_ore', round(extract(epoch FROM (now() - m.created_at)) / 3600.0, 1),
               'azione', 'Nessuna risposta dopo questo messaggio: rispondi',
               'dove', '/azienda/marketing/whatsapp') AS x
        FROM public.whatsapp_messages m
       WHERE m.company_id = p_company_id
         AND m.direction = 'inbound'
         AND m.created_at > now() - interval '7 days'
         AND NOT EXISTS (
               SELECT 1 FROM public.whatsapp_messages o
                WHERE o.company_id = m.company_id
                  AND o.direction <> 'inbound'
                  AND o.to_phone = m.from_phone
                  AND o.created_at > m.created_at)
       ORDER BY m.created_at ASC
       LIMIT 10
    ) s;

  RETURN jsonb_build_object(
    'company_id', p_company_id,
    'generato_il', now(),
    'scadenze_non_incassate', coalesce(v_scadenze, '[]'::jsonb),
    'cantieri_sotto_soglia', coalesce(v_cantieri, '[]'::jsonb),
    'preventivi_fermi', coalesce(v_preventivi, '[]'::jsonb),
    'messaggi_senza_risposta', coalesce(v_silenzi, '[]'::jsonb),
    'quante', jsonb_build_object(
      'scadenze', jsonb_array_length(coalesce(v_scadenze, '[]'::jsonb)),
      'cantieri', jsonb_array_length(coalesce(v_cantieri, '[]'::jsonb)),
      'preventivi', jsonb_array_length(coalesce(v_preventivi, '[]'::jsonb)),
      'messaggi', jsonb_array_length(coalesce(v_silenzi, '[]'::jsonb))),
    'nota', 'Ogni voce porta l''azione e dove si va. Le fatture sono al netto delle note di credito emesse.');
END $function$;
revoke all on function private.commercial_raw_rpc_601680(uuid,integer) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_601680(p_company_id uuid, p_giorni_preventivo integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_scadenze   jsonb;
  v_cantieri   jsonb;
  v_preventivi jsonb;
  v_silenzi    jsonb;
BEGIN
  IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  -- ── 1. Quello che è scaduto e non è stato incassato ───────────────────────
  -- Le fatture al netto delle note di credito: una fattura stornata non è un
  -- credito, e sollecitarla è il modo migliore per perdere un cliente.
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'scaduta_da' DESC), '[]'::jsonb)
    INTO v_scadenze
    FROM (
      SELECT jsonb_build_object(
               'tipo', 'fattura',
               'riferimento', coalesce(d.numero, '—'),
               'cliente', coalesce(nullif(btrim(d.cliente_snapshot ->> 'denominazione'), ''), 'senza nome'),
               'importo', round(coalesce(d.totale_da_pagare, d.totale_documento, 0)
                                - coalesce(d.importo_pagato, 0)
                                - public.documento_stornato(d.id), 2),
               'scadenza', d.data_scadenza,
               'scaduta_da', (CURRENT_DATE - d.data_scadenza),
               'azione', 'Sollecita il pagamento',
               'dove', '/azienda/documenti/' || d.id::text) AS x
        FROM public.documenti_fiscali d
       WHERE d.company_id = p_company_id AND d.deleted_at IS NULL
         AND public.documento_segno(d.tipo) = 1
         AND d.data_scadenza IS NOT NULL AND d.data_scadenza < CURRENT_DATE
         AND coalesce(d.totale_da_pagare, d.totale_documento, 0)
             - coalesce(d.importo_pagato, 0) - public.documento_stornato(d.id) > 0
       UNION ALL
      SELECT jsonb_build_object(
               'tipo', 'rata di commessa',
               'riferimento', r.label,
               'cliente', r.cliente,
               'importo', round(r.residuo, 2),
               'scadenza', r.expected_date,
               'scaduta_da', (CURRENT_DATE - r.expected_date),
               'azione', 'Verifica l''incasso della rata',
               'dove', '/azienda/commesse/' || r.order_id::text)
        FROM private.rate_da_incassare_dettaglio(p_company_id) r
       WHERE r.residuo > 0 AND NOT r.finanziamento
         AND r.expected_date IS NOT NULL AND r.expected_date < CURRENT_DATE
       ORDER BY 1 DESC
       LIMIT 15
    ) s;

  -- ── 2. I cantieri che stanno perdendo ─────────────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'margine_perc')::numeric ASC), '[]'::jsonb)
    INTO v_cantieri
    FROM (
      SELECT jsonb_build_object(
               'commessa', coalesce(v.order_code, '—'),
               'cliente', nullif(btrim(v.cliente_nome), ''),
               'preventivo', round(v.preventivo_totale, 2),
               'consuntivo', round(v.consuntivo, 2),
               'margine', round(v.margine, 2),
               'margine_perc', round(v.margine_perc, 2),
               'stato', coalesce(st.semaforo,
                          CASE WHEN v.margine_perc < 0 THEN 'rosso' ELSE 'giallo' END),
               'ultima_causa', st.ultima_causa,
               'azione', CASE WHEN v.margine_perc < 0
                              THEN 'Il cantiere è in perdita: rivedi i costi o chiedi una variante'
                              ELSE 'Margine sotto soglia: controlla le voci di costo' END,
               'dove', '/azienda/commesse/' || v.id::text) AS x
        FROM public.v_ordine_marginalita v
        LEFT JOIN public.ordine_margine_stato st ON st.order_id = v.id
       WHERE v.company_id = p_company_id
         AND v.preventivo_totale > 0
         AND v.margine_perc < coalesce(
               (SELECT g.marginalita_soglia_perc FROM public.company_governance_settings g
                 WHERE g.company_id = p_company_id), 15)
       ORDER BY v.margine_perc ASC
       LIMIT 10
    ) s;

  -- ── 3. I preventivi fermi ─────────────────────────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'fermo_da')::int DESC), '[]'::jsonb)
    INTO v_preventivi
    FROM (
      SELECT jsonb_build_object(
               'cliente', coalesce(nullif(btrim(q.client_name), ''),
                                   nullif(btrim(q.client_company), ''), 'senza nome'),
               'importo', round(coalesce(q.total, 0), 2),
               'stato', q.status,
               'visto_dal_cliente', q.viewed_at IS NOT NULL,
               'inviato_il', q.sent_at::date,
               'fermo_da', (CURRENT_DATE - q.sent_at::date),
               'scade_il', q.expires_at::date,
               -- «visto» non è uno stato: il normalizzatore lo riporta a
               -- 'inviata' e segna viewed_at. La differenza sta lì.
               'azione', CASE WHEN q.viewed_at IS NOT NULL
                              THEN 'L''ha aperto e non ha risposto: chiama'
                              ELSE 'Inviato e nessuna risposta: fai un sollecito' END,
               'dove', '/azienda/preventivi/' || q.id::text) AS x
        FROM public.quotes q
       WHERE q.company_id = p_company_id
         AND public.normalizza_stato_preventivo(q.status) = 'inviata'
         AND q.sent_at IS NOT NULL
         AND q.sent_at::date <= CURRENT_DATE - greatest(p_giorni_preventivo, 1)
       ORDER BY q.sent_at ASC
       LIMIT 10
    ) s;

  -- ── 4. Chi ha scritto e non ha avuto risposta ─────────────────────────────
  SELECT coalesce(jsonb_agg(x ORDER BY (x ->> 'da_ore')::numeric DESC), '[]'::jsonb)
    INTO v_silenzi
    FROM (
      SELECT jsonb_build_object(
               'canale', 'WhatsApp',
               'da', m.from_phone,
               'ricevuto', m.created_at,
               'da_ore', round(extract(epoch FROM (now() - m.created_at)) / 3600.0, 1),
               'azione', 'Nessuna risposta dopo questo messaggio: rispondi',
               'dove', '/azienda/marketing/whatsapp') AS x
        FROM public.whatsapp_messages m
       WHERE m.company_id = p_company_id
         AND m.direction = 'inbound'
         AND m.created_at > now() - interval '7 days'
         AND NOT EXISTS (
               SELECT 1 FROM public.whatsapp_messages o
                WHERE o.company_id = m.company_id
                  AND o.direction <> 'inbound'
                  AND o.to_phone = m.from_phone
                  AND o.created_at > m.created_at)
       ORDER BY m.created_at ASC
       LIMIT 10
    ) s;

  RETURN jsonb_build_object(
    'company_id', p_company_id,
    'generato_il', now(),
    'scadenze_non_incassate', coalesce(v_scadenze, '[]'::jsonb),
    'cantieri_sotto_soglia', coalesce(v_cantieri, '[]'::jsonb),
    'preventivi_fermi', coalesce(v_preventivi, '[]'::jsonb),
    'messaggi_senza_risposta', coalesce(v_silenzi, '[]'::jsonb),
    'quante', jsonb_build_object(
      'scadenze', jsonb_array_length(coalesce(v_scadenze, '[]'::jsonb)),
      'cantieri', jsonb_array_length(coalesce(v_cantieri, '[]'::jsonb)),
      'preventivi', jsonb_array_length(coalesce(v_preventivi, '[]'::jsonb)),
      'messaggi', jsonb_array_length(coalesce(v_silenzi, '[]'::jsonb))),
    'nota', 'Ogni voce porta l''azione e dove si va. Le fatture sono al netto delle note di credito emesse.');
END $function$;
revoke all on function private.commercial_rls_rpc_601680(uuid,integer) from public; grant execute on function private.commercial_rls_rpc_601680(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.scadenzario_fonti(p_company_id uuid)
 RETURNS SETOF scadenze
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Saldi letti una volta (20290822170600): la vista costa circa 6 s su mille scadenze e prima si leggeva tre volte.
  v_saldi public.scadenze_saldi_operativi[];
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role() and not public.puo_vedere_scadenze(p_company_id) then
    raise exception 'Non hai il permesso di vedere le scadenze.' using errcode = '42501';
  end if;

  select coalesce(array_agg(s), array[]::public.scadenze_saldi_operativi[]) into v_saldi
    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;

  return query select r.*
    from unnest(v_saldi) s
    cross join lateral jsonb_populate_record(null::public.scadenze,
      to_jsonb(s) || jsonb_build_object('due_date', coalesce((select dc.data_concordata from public.scadenze_date_concordate dc where dc.scadenza_id=s.id and dc.company_id=s.company_id),nullif(s.due_date, date '9999-12-31')))) r
    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

  -- Native Scadenzario permission is sufficient for the finite financial hints.
  -- No raw invoice SELECT or invoice header is needed for this review source.
  if exists(select 1 from unnest(v_saldi) s where s.company_id=p_company_id and s.piano_nc_da_verificare
    group by s.invoice_id having s.invoice_id is null or count(s.fattura_netto_canonico)<>count(*)or count(s.fattura_incassato_canonico)<>count(*)
      or min(s.fattura_netto_canonico)<>max(s.fattura_netto_canonico)or min(s.fattura_incassato_canonico)<>max(s.fattura_incassato_canonico)
      or min(s.fattura_netto_canonico)<0 or min(s.fattura_incassato_canonico)<0)then
    raise exception 'Saldo scadenze non disponibile'using errcode='42501';end if;
  return query
  with source as materialized(
    select s.company_id,s.invoice_id,min(s.description)description,
      max(s.fattura_netto_canonico)netto,max(s.fattura_incassato_canonico)incassato,
      min(s.created_at)created_at,max(s.updated_at)updated_at
    from unnest(v_saldi) s
    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null
      and s.fattura_netto_canonico is not null and s.fattura_incassato_canonico is not null
    group by s.company_id,s.invoice_id
    having min(s.fattura_netto_canonico)=max(s.fattura_netto_canonico)
      and min(s.fattura_incassato_canonico)=max(s.fattura_incassato_canonico)
  )
  select built.* from source s
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:fattura_importata:verificare:'||s.company_id::text||':'||s.invoice_id::text)::uuid,
    'company_id',s.company_id,'invoice_id',s.invoice_id,'tipo','incasso_cliente','direction','entrata',
    'description',coalesce(s.description,'Fattura')||' – piano scadenze da verificare',
    'amount',s.netto,'paid_amount',s.incassato,
    'status',case when s.incassato>=s.netto then 'pagata'when s.incassato>0 then 'parziale'else 'da_pagare'end,
    'due_date',null,'is_auto_generated',true,'auto_source','fonte_fattura_importata',
    'created_at',s.created_at,'updated_at',s.updated_at))built;

  return query execute $costi$
  -- Il piano si prepara sull'azienda vera. Quello generico, che Postgres può scegliere dalla sesta chiamata sulla stessa
  -- connessione, si aspetta i costi di un'azienda media e può confrontare ogni costo con ogni quota.
  with permesso_fonti as materialized (
    select $1 company_id where not private.commercial_rpc_restricted($1,array[$1]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null)
  ), costi_base as materialized (
    select c.*
    from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where c.company_id=$1 and c.annullato_il is null and c.amount>0
      and not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id)
  ), fatture as (
    select f.company_cost_id, sum(case
      when f.tipo_documento in ('TD04','TD08','passive_credit_note')
        then -abs(f.totale_documento) else f.totale_documento end) as totale
    from public.fatture_ricevute f
    join costi_base c on c.id=f.company_cost_id
    where f.company_id=$1
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
    group by f.company_cost_id
  ), pagamenti as (
    select p.cost_id, sum(case when p.direction='uscita' then p.amount else -p.amount end) as totale
    from public.prima_nota_entries p
    join costi_base c on c.id=p.cost_id
    where p.company_id=$1
    group by p.cost_id
  ), storni as (
    select s.company_cost_id, sum(s.importo) as totale
    from public.note_credito_storni s
    join costi_base c on c.id=s.company_cost_id
    join public.fatture_ricevute n on n.id=s.nota_id
    where n.company_cost_id is null
    group by s.company_cost_id
  ), compensazioni as materialized (
    select a.cost_id, sum(a.amount) as totale
    from public.previsionale_compensazioni_anticipi($1,(now() at time zone 'Europe/Rome')::date) a
    group by a.cost_id
  ), costi as materialized (
    select c.*,
      round(coalesce(f.totale,c.amount*(1+coalesce(c.vat_rate,0)/100))
        -coalesce(s.totale,0),2) as lordo,
      coalesce(p.totale,0)+coalesce(a.totale,0) as versato
    from costi_base c
    left join fatture f on f.company_cost_id=c.id
    left join pagamenti p on p.cost_id=c.id
    left join storni s on s.company_cost_id=c.id
    left join compensazioni a on a.cost_id=c.id
  ), banca as materialized (
    select quote.* from permesso_fonti permission
    cross join lateral public.fornitore_quote_per_scadenze(permission.company_id)quote
  ), rate as materialized (
    select r.*,coalesce(b.importo,0) quota_banca
    from public.rate_fornitori r
    left join banca b on b.rata_id=r.id and b.costo_id=r.company_cost_id
    join costi_base c on c.id=r.company_cost_id
    where r.company_id=$1 and r.stato<>'stornata'
  ), quote as (
    select c.id as costo, r.id::text as chiave, r.importo as importo,
      nullif(r.scadenza,date '9999-12-31') as data, r.metodo as metodo,
      r.stato='pagata' as pagata,r.quota_banca,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato='pagata') over(partition by c.id),0) as chiuse,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato<>'pagata') over(partition by c.id order by r.scadenza nulls last,r.numero,r.id
        rows between unbounded preceding and 1 preceding),0) as precedente
    from costi c join rate r on r.company_cost_id=c.id
    where r.importo>0
    union all
    select c.id,'totale',c.lordo+coalesce(b.rettifica_totale,0),nullif(c.due_date,date '9999-12-31'),c.payment_method,false,
      coalesce(b.importo,0),0,0
    from costi c left join banca b on b.costo_id=c.id and b.rata_id is null where not exists(select 1 from rate r where r.company_cost_id=c.id)
  )
  select costruita.*
  from costi c join quote q on q.costo=c.id
  cross join lateral (select case when c.is_paid or q.pagata then q.importo
    else least(q.importo,q.quota_banca+greatest(0,c.versato-q.chiuse-q.precedente)) end as importo) p
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:costo:'||c.id::text||':'||q.chiave)::uuid,'company_id',c.company_id,
    'tipo',case when c.supplier_id is null then 'costo_aziendale' else 'pagamento_fornitore' end,
    'direction','uscita','description',c.name,'amount',q.importo,'due_date',q.data,
    'paid_amount',p.importo,
    'status',case when p.importo>=q.importo then 'pagata' when p.importo>0 then 'parziale' else 'da_pagare' end,
    'paid_date',c.paid_date,'payment_method',q.metodo,'cost_id',c.id,'order_id',c.order_id,
    'supplier_id',c.supplier_id,'is_auto_generated',true,'auto_source','fonte_costo',
    'created_at',c.created_at,'updated_at',c.updated_at)) costruita
  where q.importo>0$costi$ using p_company_id;

  -- Fatture ricevute non ancora registrate a costo: il pagamento lo dice già la
  -- fattura. Una riga per rata; se il piano non ha importi utili, una riga sola
  -- per il netto a pagare. Senza scadenza la riga entra con la data vuota.
  return query
  with f as (
    select fr.id, fr.company_id, fr.numero_fattura, fr.cedente_ragione_sociale, fr.fornitore_id,
           fr.pagata_il, fr.created_at, fr.updated_at,
           coalesce(fr.netto_a_pagare, fr.totale_documento) as netto,
           case when jsonb_typeof(fr.piano_pagamento) = 'array' then fr.piano_pagamento else '[]'::jsonb end as piano
    from public.fatture_ricevute fr
    where fr.company_id = p_company_id
      and fr.company_cost_id is null
      and coalesce(fr.tipo_documento,'') not in ('TD04','TD08','passive_credit_note')
      and not public.e_autofattura_ricevuta(fr.tipo_documento)
      and coalesce(fr.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
      and coalesce(fr.netto_a_pagare, fr.totale_documento, 0) > 0
      and exists (
        select 1 from public.company_acquisti_impostazioni i
         where i.company_id = p_company_id
           and i.scadenzario_fatture_non_registrate)
  ), righe as (
    select f.*, x.ord,
           nullif((x.e->>'scadenza'), '')::date as data,
           (x.e->>'importo')::numeric as importo,
           public.metodo_da_codice_mp(x.e->>'modalita') as metodo
    from f
    cross join lateral jsonb_array_elements(f.piano) with ordinality as x(e, ord)
    where (x.e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (x.e->>'importo')::numeric > 0
    union all
    select f.*, 1 as ord,
           (select nullif((e->>'scadenza'), '')::date from jsonb_array_elements(f.piano) e
             where (e->>'scadenza') is not null order by (e->>'scadenza')::date limit 1) as data,
           f.netto as importo,
           (select public.metodo_da_codice_mp(e->>'modalita') from jsonb_array_elements(f.piano) e
             where (e->>'modalita') is not null limit 1) as metodo
    from f
    where not exists (
      select 1 from jsonb_array_elements(f.piano) e
       where (e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (e->>'importo')::numeric > 0)
  )
  select costruita.*
  from righe r
  cross join lateral jsonb_populate_record(null::public.scadenze, jsonb_build_object(
    'id', md5('scadenzario:fattura:'||r.id::text||':'||r.ord::text)::uuid,
    'company_id', r.company_id,
    'tipo', 'pagamento_fornitore',
    'direction', 'uscita',
    'description', 'Fattura ' || coalesce(nullif(r.numero_fattura,''), 's/n')
                   || ' - ' || coalesce(nullif(r.cedente_ragione_sociale,''), 'Fornitore'),
    'amount', r.importo,
    'due_date', r.data,
    'paid_amount', case when r.pagata_il is not null then r.importo else 0 end,
    'status', case when r.pagata_il is not null then 'pagata' else 'da_pagare' end,
    'paid_date', r.pagata_il,
    'payment_method', r.metodo,
    'supplier_id', r.fornitore_id,
    'fattura_ricevuta_id', r.id,
    'rata_numero', r.ord,
    'is_auto_generated', true,
    'auto_source', 'fonte_fattura',
    'created_at', r.created_at,
    'updated_at', r.updated_at)) costruita;

  if public.ai_is_service_role() or public.user_can_read_accountant_company(p_company_id)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false) then
    return query
    with permesso_commesse as materialized (
      select p_company_id company_id where
       (public.ai_is_service_role()or public.user_can_read_accountant_company(p_company_id)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false))
       and(not private.commercial_rpc_restricted(p_company_id,array[p_company_id]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null))
    ), rate_commesse as materialized (
      -- Calcolate una volta (20290822170600): dentro il giro riga per riga costavano 9 s.
      select r.* from permesso_commesse permission
      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id=any(array(select r.order_id from rate_commesse r))
    ), rate_ordini as materialized (
      -- Solo le rate delle commesse da incassare: confrontando gli id come testo si leggeva
      -- tutta la tabella, di ogni azienda, con le regole di accesso riga per riga.
      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.order_id=any(array(select r.order_id from rate_commesse r))
    ), scadenze_azienda as materialized (
      -- Lette una volta: il confronto per fattura o per nota rileggeva la tabella a ogni rata (3,6 s).
      select s.order_id, s.direction, s.status, s.invoice_id, s.notes from public.scadenze s where s.company_id=p_company_id
    )
    select costruita.*
    from rate_commesse r
    join ordini o on o.id=r.order_id
    left join rate_ordini i on i.id=r.id and i.order_id=o.id
    cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
      'id',md5('scadenzario:rata:'||r.id)::uuid,'company_id',o.company_id,
      'tipo','incasso_cliente','direction','entrata',
      'description',concat_ws(' — ',coalesce(i.label,'Importo da pianificare'),o.order_code,
        coalesce(o.client_company,o.client_name)),
      'amount',r.amount,'due_date',nullif(r.expected_date,date '9999-12-31'),
      'paid_amount',0,'status','da_pagare','order_id',o.id,'payment_method',o.payment_type,
      'is_auto_generated',true,'auto_source','fonte_commessa',
      'created_at',o.created_at,'updated_at',o.updated_at)) costruita
    where r.amount>0
      and not exists(select 1 from scadenze_azienda s
        where s.order_id=o.id and s.direction='entrata' and s.status<>'annullata')
      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)
      and not exists(select 1 from scadenze_azienda s where s.notes like '%[DOC:'||coalesce(i.documento_fiscale_id::text,r.id)||']%');
  end if;
end;
$function$;
revoke all on function public.scadenzario_fonti(uuid) from public; grant execute on function public.scadenzario_fonti(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.scadenzario_intervallo(p_company_id uuid, p_dal date, p_al date)
 RETURNS SETOF scadenze
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Saldi letti una volta (20290822170600): la vista costa circa 6 s su mille scadenze e prima si leggeva tre volte.
  v_saldi public.scadenze_saldi_operativi[];
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role() and not public.puo_vedere_scadenze(p_company_id) then
    raise exception 'Non hai il permesso di vedere le scadenze.' using errcode = '42501';
  end if;

  with visible as materialized (
 select raw as r,row_number() over(order by raw.id) rn from public.scadenze raw
 left join public.scadenze_date_concordate dc on dc.company_id=raw.company_id and dc.scadenza_id=raw.id
 where raw.company_id=p_company_id and coalesce(dc.data_concordata,nullif(raw.due_date,date '9999-12-31')) between p_dal and p_al
), chunks as materialized (
 select array_agg((r).id order by (r).id) ids from visible group by (rn-1)/5000
), economic as materialized (
 select d.* from chunks c cross join lateral private.scadenze_saldi_autorizzati(p_company_id,c.ids) d
)
select coalesce(array_agg(jsonb_populate_record(null::public.scadenze_saldi_operativi,to_jsonb(v.r)||to_jsonb(e))),array[]::public.scadenze_saldi_operativi[])
into v_saldi from visible v join economic e on e.id=(v.r).id;

  return query select r.*
    from unnest(v_saldi) s
    cross join lateral jsonb_populate_record(null::public.scadenze,
      to_jsonb(s) || jsonb_build_object('due_date', coalesce((select dc.data_concordata from public.scadenze_date_concordate dc where dc.scadenza_id=s.id and dc.company_id=s.company_id),nullif(s.due_date, date '9999-12-31')))) r
    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

  -- Native Scadenzario permission is sufficient for the finite financial hints.
  -- No raw invoice SELECT or invoice header is needed for this review source.
  if exists(select 1 from unnest(v_saldi) s where s.company_id=p_company_id and s.piano_nc_da_verificare
    group by s.invoice_id having s.invoice_id is null or count(s.fattura_netto_canonico)<>count(*)or count(s.fattura_incassato_canonico)<>count(*)
      or min(s.fattura_netto_canonico)<>max(s.fattura_netto_canonico)or min(s.fattura_incassato_canonico)<>max(s.fattura_incassato_canonico)
      or min(s.fattura_netto_canonico)<0 or min(s.fattura_incassato_canonico)<0)then
    raise exception 'Saldo scadenze non disponibile'using errcode='42501';end if;
  return query
  with source as materialized(
    select s.company_id,s.invoice_id,min(s.description)description,
      max(s.fattura_netto_canonico)netto,max(s.fattura_incassato_canonico)incassato,
      min(s.created_at)created_at,max(s.updated_at)updated_at
    from unnest(v_saldi) s
    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null
      and s.fattura_netto_canonico is not null and s.fattura_incassato_canonico is not null
    group by s.company_id,s.invoice_id
    having min(s.fattura_netto_canonico)=max(s.fattura_netto_canonico)
      and min(s.fattura_incassato_canonico)=max(s.fattura_incassato_canonico)
  )
  select built.* from source s
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:fattura_importata:verificare:'||s.company_id::text||':'||s.invoice_id::text)::uuid,
    'company_id',s.company_id,'invoice_id',s.invoice_id,'tipo','incasso_cliente','direction','entrata',
    'description',coalesce(s.description,'Fattura')||' – piano scadenze da verificare',
    'amount',s.netto,'paid_amount',s.incassato,
    'status',case when s.incassato>=s.netto then 'pagata'when s.incassato>0 then 'parziale'else 'da_pagare'end,
    'due_date',null,'is_auto_generated',true,'auto_source','fonte_fattura_importata',
    'created_at',s.created_at,'updated_at',s.updated_at))built;

  return query execute $costi$
  -- Il piano si prepara sull'azienda vera. Quello generico, che Postgres può scegliere dalla sesta chiamata sulla stessa
  -- connessione, si aspetta i costi di un'azienda media e può confrontare ogni costo con ogni quota.
  with permesso_fonti as materialized (
    select $1 company_id where not private.commercial_rpc_restricted($1,array[$1]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null)
  ), costi_base as materialized (
    select c.*
    from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where c.company_id=$1 and c.annullato_il is null and c.amount>0
      and (nullif(c.due_date,date '9999-12-31') between $2 and $3
        or c.id in (select rf.company_cost_id from public.rate_fornitori rf where rf.company_id=$1
          and rf.stato<>'stornata' and nullif(rf.scadenza,date '9999-12-31') between $2 and $3))
      and not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id)
  ), fatture as (
    select f.company_cost_id, sum(case
      when f.tipo_documento in ('TD04','TD08','passive_credit_note')
        then -abs(f.totale_documento) else f.totale_documento end) as totale
    from public.fatture_ricevute f
    join costi_base c on c.id=f.company_cost_id
    where f.company_id=$1
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
    group by f.company_cost_id
  ), pagamenti as (
    select p.cost_id, sum(case when p.direction='uscita' then p.amount else -p.amount end) as totale
    from public.prima_nota_entries p
    join costi_base c on c.id=p.cost_id
    where p.company_id=$1
    group by p.cost_id
  ), storni as (
    select s.company_cost_id, sum(s.importo) as totale
    from public.note_credito_storni s
    join costi_base c on c.id=s.company_cost_id
    join public.fatture_ricevute n on n.id=s.nota_id
    where n.company_cost_id is null
    group by s.company_cost_id
  ), compensazioni as materialized (
    select a.cost_id, sum(a.amount) as totale
    from public.previsionale_compensazioni_anticipi($1,(now() at time zone 'Europe/Rome')::date) a
    group by a.cost_id
  ), costi as materialized (
    select c.*,
      round(coalesce(f.totale,c.amount*(1+coalesce(c.vat_rate,0)/100))
        -coalesce(s.totale,0),2) as lordo,
      coalesce(p.totale,0)+coalesce(a.totale,0) as versato
    from costi_base c
    left join fatture f on f.company_cost_id=c.id
    left join pagamenti p on p.cost_id=c.id
    left join storni s on s.company_cost_id=c.id
    left join compensazioni a on a.cost_id=c.id
  ), banca as materialized (
    select quote.* from permesso_fonti permission
    cross join lateral public.fornitore_quote_per_scadenze(permission.company_id)quote
  ), rate as materialized (
    select r.*,coalesce(b.importo,0) quota_banca
    from public.rate_fornitori r
    left join banca b on b.rata_id=r.id and b.costo_id=r.company_cost_id
    join costi_base c on c.id=r.company_cost_id
    where r.company_id=$1 and r.stato<>'stornata'
  ), quote as (
    select c.id as costo, r.id::text as chiave, r.importo as importo,
      nullif(r.scadenza,date '9999-12-31') as data, r.metodo as metodo,
      r.stato='pagata' as pagata,r.quota_banca,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato='pagata') over(partition by c.id),0) as chiuse,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato<>'pagata') over(partition by c.id order by r.scadenza nulls last,r.numero,r.id
        rows between unbounded preceding and 1 preceding),0) as precedente
    from costi c join rate r on r.company_cost_id=c.id
    where r.importo>0
    union all
    select c.id,'totale',c.lordo+coalesce(b.rettifica_totale,0),nullif(c.due_date,date '9999-12-31'),c.payment_method,false,
      coalesce(b.importo,0),0,0
    from costi c left join banca b on b.costo_id=c.id and b.rata_id is null where not exists(select 1 from rate r where r.company_cost_id=c.id)
  )
  select costruita.*
  from costi c join quote q on q.costo=c.id
  cross join lateral (select case when c.is_paid or q.pagata then q.importo
    else least(q.importo,q.quota_banca+greatest(0,c.versato-q.chiuse-q.precedente)) end as importo) p
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:costo:'||c.id::text||':'||q.chiave)::uuid,'company_id',c.company_id,
    'tipo',case when c.supplier_id is null then 'costo_aziendale' else 'pagamento_fornitore' end,
    'direction','uscita','description',c.name,'amount',q.importo,'due_date',q.data,
    'paid_amount',p.importo,
    'status',case when p.importo>=q.importo then 'pagata' when p.importo>0 then 'parziale' else 'da_pagare' end,
    'paid_date',c.paid_date,'payment_method',q.metodo,'cost_id',c.id,'order_id',c.order_id,
    'supplier_id',c.supplier_id,'is_auto_generated',true,'auto_source','fonte_costo',
    'created_at',c.created_at,'updated_at',c.updated_at)) costruita
  where q.importo>0$costi$ using p_company_id,p_dal,p_al;

  -- Fatture ricevute non ancora registrate a costo: il pagamento lo dice già la
  -- fattura. Una riga per rata; se il piano non ha importi utili, una riga sola
  -- per il netto a pagare. Senza scadenza la riga entra con la data vuota.
  return query
  with f as (
    select fr.id, fr.company_id, fr.numero_fattura, fr.cedente_ragione_sociale, fr.fornitore_id,
           fr.pagata_il, fr.created_at, fr.updated_at,
           coalesce(fr.netto_a_pagare, fr.totale_documento) as netto,
           case when jsonb_typeof(fr.piano_pagamento) = 'array' then fr.piano_pagamento else '[]'::jsonb end as piano
    from public.fatture_ricevute fr
    where fr.company_id = p_company_id
      and fr.company_cost_id is null
      and coalesce(fr.tipo_documento,'') not in ('TD04','TD08','passive_credit_note')
      and not public.e_autofattura_ricevuta(fr.tipo_documento)
      and coalesce(fr.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
      and coalesce(fr.netto_a_pagare, fr.totale_documento, 0) > 0
      and exists (
        select 1 from public.company_acquisti_impostazioni i
         where i.company_id = p_company_id
           and i.scadenzario_fatture_non_registrate)
  ), righe as (
    select f.*, x.ord,
           nullif((x.e->>'scadenza'), '')::date as data,
           (x.e->>'importo')::numeric as importo,
           public.metodo_da_codice_mp(x.e->>'modalita') as metodo
    from f
    cross join lateral jsonb_array_elements(f.piano) with ordinality as x(e, ord)
    where (x.e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (x.e->>'importo')::numeric > 0
    union all
    select f.*, 1 as ord,
           (select nullif((e->>'scadenza'), '')::date from jsonb_array_elements(f.piano) e
             where (e->>'scadenza') is not null order by (e->>'scadenza')::date limit 1) as data,
           f.netto as importo,
           (select public.metodo_da_codice_mp(e->>'modalita') from jsonb_array_elements(f.piano) e
             where (e->>'modalita') is not null limit 1) as metodo
    from f
    where not exists (
      select 1 from jsonb_array_elements(f.piano) e
       where (e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (e->>'importo')::numeric > 0)
  )
  select costruita.*
  from (select * from righe where data between p_dal and p_al) r
  cross join lateral jsonb_populate_record(null::public.scadenze, jsonb_build_object(
    'id', md5('scadenzario:fattura:'||r.id::text||':'||r.ord::text)::uuid,
    'company_id', r.company_id,
    'tipo', 'pagamento_fornitore',
    'direction', 'uscita',
    'description', 'Fattura ' || coalesce(nullif(r.numero_fattura,''), 's/n')
                   || ' - ' || coalesce(nullif(r.cedente_ragione_sociale,''), 'Fornitore'),
    'amount', r.importo,
    'due_date', r.data,
    'paid_amount', case when r.pagata_il is not null then r.importo else 0 end,
    'status', case when r.pagata_il is not null then 'pagata' else 'da_pagare' end,
    'paid_date', r.pagata_il,
    'payment_method', r.metodo,
    'supplier_id', r.fornitore_id,
    'fattura_ricevuta_id', r.id,
    'rata_numero', r.ord,
    'is_auto_generated', true,
    'auto_source', 'fonte_fattura',
    'created_at', r.created_at,
    'updated_at', r.updated_at)) costruita;

  if public.ai_is_service_role() or public.user_can_read_accountant_company(p_company_id)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false) then
    return query
    with permesso_commesse as materialized (
      select p_company_id company_id where
       (public.ai_is_service_role()or public.user_can_read_accountant_company(p_company_id)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false))
       and(not private.commercial_rpc_restricted(p_company_id,array[p_company_id]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null))
    ), rate_commesse as materialized (
      -- Calcolate una volta (20290822170600): dentro il giro riga per riga costavano 9 s.
      select r.* from permesso_commesse permission
      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r where nullif(r.expected_date,date '9999-12-31') between p_dal and p_al
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id in (select order_id from rate_commesse)
    ), rate_ordini as materialized (
      -- Solo le rate delle commesse da incassare: confrontando gli id come testo si leggeva
      -- tutta la tabella, di ogni azienda, con le regole di accesso riga per riga.
      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.order_id=any(array(select r.order_id from rate_commesse r))
    ), scadenze_azienda as materialized (
      -- Lette una volta: il confronto per fattura o per nota rileggeva la tabella a ogni rata (3,6 s).
      select s.order_id, s.direction, s.status, s.invoice_id, s.notes from public.scadenze s where s.company_id=p_company_id
    )
    select costruita.*
    from rate_commesse r
    join lateral (select ov.* from public.orders_visibili ov where ov.company_id=p_company_id and ov.id=r.order_id and ov.deleted_at is null offset 0) o on true
    left join rate_ordini i on i.id=r.id and i.order_id=o.id
    cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
      'id',md5('scadenzario:rata:'||r.id)::uuid,'company_id',o.company_id,
      'tipo','incasso_cliente','direction','entrata',
      'description',concat_ws(' — ',coalesce(i.label,'Importo da pianificare'),o.order_code,
        coalesce(o.client_company,o.client_name)),
      'amount',r.amount,'due_date',nullif(r.expected_date,date '9999-12-31'),
      'paid_amount',0,'status','da_pagare','order_id',o.id,'payment_method',o.payment_type,
      'is_auto_generated',true,'auto_source','fonte_commessa',
      'created_at',o.created_at,'updated_at',o.updated_at)) costruita
    where r.amount>0
      and not exists(select 1 from scadenze_azienda s
        where s.order_id=o.id and s.direction='entrata' and s.status<>'annullata')
      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)
      and not exists(select 1 from scadenze_azienda s where s.notes like '%[DOC:'||coalesce(i.documento_fiscale_id::text,r.id)||']%');
  end if;
end;
$function$;
revoke all on function private.scadenzario_intervallo(uuid,date,date) from public; grant execute on function private.scadenzario_intervallo(uuid,date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.scadenzario_periodo(p_company_id uuid, p_dal date, p_al date)
 RETURNS SETOF scadenze
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
    begin
      if p_dal is null or p_al is null or p_al<p_dal then return; end if;
      if (select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)='2078802fc08394df106071f7ea47cc85'
        and md5(pg_get_viewdef('public.scadenze_saldi_operativi'::regclass,true))='55a99445342dbfaa416fb2dc7d7116c2' then
        return query select * from private.scadenzario_intervallo(p_company_id,p_dal,p_al) s
          where s.company_id=p_company_id and s.due_date between p_dal and p_al;
      else
        return query select * from public.scadenzario_fonti(p_company_id) s
          where s.company_id=p_company_id and s.due_date between p_dal and p_al;
      end if;
    end $function$;
revoke all on function public.scadenzario_periodo(uuid,date,date) from public; grant execute on function public.scadenzario_periodo(uuid,date,date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.scadenzario_riepilogo_fonti(p_company_id uuid, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_includi_senza_data boolean DEFAULT true, p_solo_senza_data boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with tutte as materialized (select * from public.scadenzario_fonti(p_company_id) where status<>'annullata'),
  s as (select * from tutte where (not p_solo_senza_data or due_date is null) and (
    (due_date is null and p_includi_senza_data)
    or (due_date is not null and (p_date_from is null or due_date>=p_date_from)
        and (p_date_to is null or due_date<=p_date_to))))
  select jsonb_build_object(
    'senza_data_count',(select count(*) from tutte where due_date is null and status in ('da_pagare','parziale')),
    'tutte_count',count(*),'da_incassare_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale')),
    'da_pagare_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale')),
    'pagate_count',count(*) filter(where status='pagata'),
    'entrate_previste',coalesce(sum(amount-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale')),0),
    'uscite_previste',coalesce(sum(amount-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale')),0),
    'scadute_count',count(*) filter(where status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date<current_date),0),
    'scadute_entrata_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_entrata_amount',coalesce(sum(amount-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),0),
    'scadute_uscita_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_uscita_amount',coalesce(sum(amount-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),0),
    'questa_settimana_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),
    'questa_settimana_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),0),
    'prossimi_30gg_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),
    'prossimi_30gg_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),0),
    'questo_mese_count',count(*) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),
    'questo_mese_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),0)
  ) from s;
$function$;
revoke all on function public.scadenzario_riepilogo_fonti(uuid,date,date,boolean,boolean) from public; grant execute on function public.scadenzario_riepilogo_fonti(uuid,date,date,boolean,boolean) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.scadenzario_totali(p_company_id uuid, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_includi_senza_data boolean DEFAULT true, p_solo_senza_data boolean DEFAULT false, p_anno integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with tutte as materialized (
    select * from public.scadenzario_fonti(p_company_id) where status <> 'annullata'
  ),
  s as (
    select * from tutte
     where (not p_solo_senza_data or due_date is null)
       and (
         (due_date is null and p_includi_senza_data)
         or (due_date is not null
             and (p_date_from is null or due_date >= p_date_from)
             and (p_date_to is null or due_date <= p_date_to))
       )
  )
  select jsonb_build_object(
    'riepilogo', (
      select jsonb_build_object(
        'senza_data_count',(select count(*) from tutte where due_date is null and status in ('da_pagare','parziale')),
        'tutte_count',count(*),'da_incassare_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale')),
        'da_pagare_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale')),
        'pagate_count',count(*) filter(where status='pagata'),
        'entrate_previste',coalesce(sum(amount-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale')),0),
        'uscite_previste',coalesce(sum(amount-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale')),0),
        'scadute_count',count(*) filter(where status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date<current_date),0),
        'scadute_entrata_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_entrata_amount',coalesce(sum(amount-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),0),
        'scadute_uscita_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_uscita_amount',coalesce(sum(amount-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),0),
        'questa_settimana_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),
        'questa_settimana_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),0),
        'prossimi_30gg_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),
        'prossimi_30gg_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),0),
        'questo_mese_count',count(*) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),
        'questo_mese_amount',coalesce(sum(amount-paid_amount) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),0)
      ) from s
    ),
    'mesi', case when p_anno is null then null::jsonb else (
      select jsonb_agg(jsonb_build_object('entrate', m.entrate, 'uscite', m.uscite) order by m.mese)
        from (
          select g.mese,
                 coalesce(sum(t.amount) filter (where t.direction='entrata'), 0) as entrate,
                 coalesce(sum(t.amount) filter (where t.direction='uscita'), 0) as uscite
            from generate_series(1, 12) g(mese)
            left join tutte t
              on t.due_date is not null
             and extract(year from t.due_date) = p_anno
             and extract(month from t.due_date) = g.mese
           group by g.mese
        ) m
    ) end
  );
$function$;
revoke all on function public.scadenzario_totali(uuid,date,date,boolean,boolean,integer) from public; grant execute on function public.scadenzario_totali(uuid,date,date,boolean,boolean,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.silvio_compute_customer_ltv(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_98441($1); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_raw_rpc_98441($1); ELSE RETURN public.commercial_guard_rpc_98441($1); END IF;END $function$;
revoke all on function public.silvio_compute_customer_ltv(uuid) from public; grant execute on function public.silvio_compute_customer_ltv(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_98441(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_98441($1); END $function$;
revoke all on function public.commercial_guard_rpc_98441(uuid) from public; grant execute on function public.commercial_guard_rpc_98441(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_98441(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count int := 0;
  v_total_pred_12m numeric := 0;
  v_top_client text;
  v_top_value numeric;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  -- Aggregazione per cliente
  WITH agg AS (
    SELECT
      lower(trim(COALESCE(client_company, client_name, ''))) AS client_key,
      MAX(COALESCE(client_company, client_name)) AS display_name,
      COUNT(*) AS ordini,
      SUM(COALESCE(total_amount, 0)) AS fatturato,
      MIN(created_at::date) AS primo_ordine,
      MAX(created_at::date) AS ultimo_ordine,
      AVG(COALESCE(total_amount, 0)) AS ticket_medio,
      AVG(
        CASE WHEN balance_paid_date IS NOT NULL AND balance_expected_date IS NOT NULL
          THEN (balance_paid_date::date - balance_expected_date)
          ELSE NULL
        END
      )::int AS payment_delay_avg
    FROM public.commesse_valore_pattuito
    WHERE company_id = p_company_id
      AND COALESCE(NULLIF(client_company, ''), client_name) IS NOT NULL
    GROUP BY lower(trim(COALESCE(client_company, client_name, '')))
    HAVING COUNT(*) >= 1
  ),
  enriched AS (
    SELECT
      a.client_key, a.display_name, a.ordini, a.fatturato,
      a.primo_ordine, a.ultimo_ordine, a.ticket_medio, a.payment_delay_avg,
      (CURRENT_DATE - a.ultimo_ordine) AS gg_dall_ultimo,
      CASE
        WHEN a.ordini > 1 THEN
          (a.ultimo_ordine - a.primo_ordine)::numeric / NULLIF(a.ordini - 1, 0) / 30.0
        ELSE NULL
      END AS frequenza_mesi,
      -- Predizione semplice: ticket_medio * (12 / frequenza_mesi) se freq nota
      -- altrimenti: 1 ordine in 12m se non dormiente, 0 se dormiente
      CASE
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 365 THEN 0
        WHEN a.ordini = 1 THEN
          CASE WHEN (CURRENT_DATE - a.ultimo_ordine) < 90
            THEN a.ticket_medio * 0.5  -- 50% prob nuovo ordine
            ELSE a.ticket_medio * 0.2  -- 20% prob
          END
        ELSE
          a.ticket_medio * GREATEST(0.1, LEAST(4.0,
            12.0 / NULLIF((a.ultimo_ordine - a.primo_ordine)::numeric / NULLIF(a.ordini - 1, 0) / 30.0, 0)
          ))
      END AS ltv_12m,
      CASE
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 730 THEN 'perso'
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 365 THEN 'alto'
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 180 THEN 'medio'
        ELSE 'basso'
      END AS churn_risk,
      CASE
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 365 THEN 'Riattiva con offerta dedicata o sconto'
        WHEN (CURRENT_DATE - a.ultimo_ordine) > 180 THEN 'Chiamata/email follow-up'
        WHEN a.ordini >= 3 THEN 'Cliente VIP: proposte upsell/cross-sell'
        WHEN a.ordini = 1 AND a.ticket_medio > 10000 THEN 'Cliente alto-valore: contatto personale'
        ELSE 'Mantieni relazione attiva'
      END AS azione
    FROM agg a
  )
  INSERT INTO public.customer_ltv_snapshots (
    company_id, client_key, client_display_name,
    ordini_totali, fatturato_storico_eur, ultimo_ordine_data, primo_ordine_data,
    giorni_dall_ultimo_ordine, frequenza_ordini_mesi, ticket_medio_eur,
    payment_delay_avg_gg, ltv_predetto_12m_eur, ltv_predetto_24m_eur,
    churn_risk, azione_consigliata, ai_model_used, computed_at
  )
  SELECT
    p_company_id, e.client_key, e.display_name,
    e.ordini, e.fatturato, e.ultimo_ordine, e.primo_ordine,
    e.gg_dall_ultimo, e.frequenza_mesi, e.ticket_medio,
    e.payment_delay_avg, ROUND(e.ltv_12m::numeric, 2), ROUND((e.ltv_12m * 1.7)::numeric, 2),
    e.churn_risk, e.azione, 'deterministic_v1', now()
  FROM enriched e
  ON CONFLICT (company_id, client_key) DO UPDATE
    SET client_display_name = EXCLUDED.client_display_name,
        ordini_totali = EXCLUDED.ordini_totali,
        fatturato_storico_eur = EXCLUDED.fatturato_storico_eur,
        ultimo_ordine_data = EXCLUDED.ultimo_ordine_data,
        primo_ordine_data = EXCLUDED.primo_ordine_data,
        giorni_dall_ultimo_ordine = EXCLUDED.giorni_dall_ultimo_ordine,
        frequenza_ordini_mesi = EXCLUDED.frequenza_ordini_mesi,
        ticket_medio_eur = EXCLUDED.ticket_medio_eur,
        payment_delay_avg_gg = EXCLUDED.payment_delay_avg_gg,
        ltv_predetto_12m_eur = EXCLUDED.ltv_predetto_12m_eur,
        ltv_predetto_24m_eur = EXCLUDED.ltv_predetto_24m_eur,
        churn_risk = EXCLUDED.churn_risk,
        azione_consigliata = EXCLUDED.azione_consigliata,
        computed_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  SELECT SUM(ltv_predetto_12m_eur), MAX(client_display_name), MAX(ltv_predetto_12m_eur)
    INTO v_total_pred_12m, v_top_client, v_top_value
  FROM public.customer_ltv_snapshots
  WHERE company_id = p_company_id;

  RETURN jsonb_build_object(
    'success', true,
    'clienti_analizzati', v_count,
    'ltv_totale_12m_eur', ROUND(COALESCE(v_total_pred_12m, 0), 2),
    'top_cliente', v_top_client,
    'top_cliente_ltv_eur', v_top_value
  );
END;
$function$;
revoke all on function private.commercial_raw_rpc_98441(uuid) from public; grant execute on function private.commercial_raw_rpc_98441(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.silvio_detect_frodi_anomalie(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_98504($1); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_98504($1); ELSE RETURN public.commercial_guard_rpc_98504($1); END IF;END $function$;
revoke all on function public.silvio_detect_frodi_anomalie(uuid) from public; grant execute on function public.silvio_detect_frodi_anomalie(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_98504(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_98504($1); END $function$;
revoke all on function public.commercial_guard_rpc_98504(uuid) from public; grant execute on function public.commercial_guard_rpc_98504(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_98504(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_anomalie jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  -- 1) Ordini con sconto >50% (potenziale errore o frode)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'sconto_anomalo',
      'severita', 'media',
      'order_id', id,
      'order_code', order_code,
      'cliente', COALESCE(client_company, client_name),
      'descrizione', format('Ordine con sconto > 50%% rispetto importo medio'),
      'importo_eur', total_amount
    ))
    FROM public.orders
    WHERE company_id = p_company_id AND deleted_at IS NULL
      AND created_at > now() - interval '90 days'
      AND total_amount > 0
      AND total_amount < (
        SELECT AVG(total_amount) * 0.4
        FROM public.orders
        WHERE company_id = p_company_id AND deleted_at IS NULL
          AND total_amount > 0
      )
    LIMIT 5
  ), '[]'::jsonb);

  -- 2) Fatture passive duplicate (sfrutta anomalie_rilevate)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'fattura_duplicata',
      'severita', 'alta',
      'fattura_id', id,
      'cedente', cedente_ragione_sociale,
      'numero', numero_fattura,
      'data', data_fattura,
      'importo_eur', totale_documento,
      'descrizione', 'Possibile fattura duplicata (stesso cedente+numero+data)'
    ))
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND COALESCE(anomalie_rilevate, '[]'::jsonb) ? 'duplicato_sospetto'
    LIMIT 5
  ), '[]'::jsonb);

  -- 3) Fatture importi anomali
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'importo_anomalo',
      'severita', 'media',
      'fattura_id', id,
      'cedente', cedente_ragione_sociale,
      'importo_eur', totale_documento,
      'descrizione', 'Importo anomalo rispetto storico cedente (>3 sigma)'
    ))
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND COALESCE(anomalie_rilevate, '[]'::jsonb) ? 'importo_anomalo'
    LIMIT 5
  ), '[]'::jsonb);

  -- 4) Pagamenti molto in ritardo (rate scadute >180gg)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'pagamento_molto_in_ritardo',
      'severita', 'alta',
      'order_id', x.order_id,
      'order_code', x.order_code,
      'cliente', x.cliente,
      'importo_scaduto_eur', x.importo,
      'gg_ritardo', x.gg,
      'descrizione', 'Rate scadute da oltre 180 giorni'
    ))
    FROM (
      SELECT r.order_id, r.order_code, r.cliente, round(SUM(r.residuo), 2) AS importo,
             (CURRENT_DATE - MIN(r.expected_date)) AS gg
        FROM public.rate_da_incassare_dettaglio(p_company_id) r
       WHERE r.expected_date < CURRENT_DATE - 180 AND r.residuo > 0 AND NOT r.finanziamento
       GROUP BY 1, 2, 3
       ORDER BY 4 DESC
       LIMIT 5
    ) x
  ), '[]'::jsonb);

  RETURN jsonb_build_object(
    'anomalie_count', jsonb_array_length(v_anomalie),
    'anomalie', v_anomalie,
    'computed_at', now()
  );
END;
$function$;
revoke all on function private.commercial_raw_rpc_98504(uuid) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_98504(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_anomalie jsonb := '[]'::jsonb;
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  -- 1) Ordini con sconto >50% (potenziale errore o frode)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'sconto_anomalo',
      'severita', 'media',
      'order_id', id,
      'order_code', order_code,
      'cliente', COALESCE(client_company, client_name),
      'descrizione', format('Ordine con sconto > 50%% rispetto importo medio'),
      'importo_eur', total_amount
    ))
    FROM public.orders_visibili
    WHERE company_id = p_company_id AND deleted_at IS NULL
      AND created_at > now() - interval '90 days'
      AND total_amount > 0
      AND total_amount < (
        SELECT AVG(total_amount) * 0.4
        FROM public.orders_visibili
        WHERE company_id = p_company_id AND deleted_at IS NULL
          AND total_amount > 0
      )
    LIMIT 5
  ), '[]'::jsonb);

  -- 2) Fatture passive duplicate (sfrutta anomalie_rilevate)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'fattura_duplicata',
      'severita', 'alta',
      'fattura_id', id,
      'cedente', cedente_ragione_sociale,
      'numero', numero_fattura,
      'data', data_fattura,
      'importo_eur', totale_documento,
      'descrizione', 'Possibile fattura duplicata (stesso cedente+numero+data)'
    ))
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND COALESCE(anomalie_rilevate, '[]'::jsonb) ? 'duplicato_sospetto'
    LIMIT 5
  ), '[]'::jsonb);

  -- 3) Fatture importi anomali
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'importo_anomalo',
      'severita', 'media',
      'fattura_id', id,
      'cedente', cedente_ragione_sociale,
      'importo_eur', totale_documento,
      'descrizione', 'Importo anomalo rispetto storico cedente (>3 sigma)'
    ))
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND COALESCE(anomalie_rilevate, '[]'::jsonb) ? 'importo_anomalo'
    LIMIT 5
  ), '[]'::jsonb);

  -- 4) Pagamenti molto in ritardo (rate scadute >180gg)
  v_anomalie := v_anomalie || COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'tipo', 'pagamento_molto_in_ritardo',
      'severita', 'alta',
      'order_id', x.order_id,
      'order_code', x.order_code,
      'cliente', x.cliente,
      'importo_scaduto_eur', x.importo,
      'gg_ritardo', x.gg,
      'descrizione', 'Rate scadute da oltre 180 giorni'
    ))
    FROM (
      SELECT r.order_id, r.order_code, r.cliente, round(SUM(r.residuo), 2) AS importo,
             (CURRENT_DATE - MIN(r.expected_date)) AS gg
        FROM private.rate_da_incassare_dettaglio(p_company_id) r
       WHERE r.expected_date < CURRENT_DATE - 180 AND r.residuo > 0 AND NOT r.finanziamento
       GROUP BY 1, 2, 3
       ORDER BY 4 DESC
       LIMIT 5
    ) x
  ), '[]'::jsonb);

  RETURN jsonb_build_object(
    'anomalie_count', jsonb_array_length(v_anomalie),
    'anomalie', v_anomalie,
    'computed_at', now()
  );
END;
$function$;
revoke all on function private.commercial_rls_rpc_98504(uuid) from public; grant execute on function private.commercial_rls_rpc_98504(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.silvio_tool_serie_grafico(p_company_id uuid, p_metric text DEFAULT 'fatturato_mensile'::text, p_mesi integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_162893($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_162893($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_162893($1,$2,$3); END IF;END $function$;
revoke all on function public.silvio_tool_serie_grafico(uuid,text,integer) from public; grant execute on function public.silvio_tool_serie_grafico(uuid,text,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_162893(p_company_id uuid, p_metric text DEFAULT 'fatturato_mensile'::text, p_mesi integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_162893($1,$2,$3); END $function$;
revoke all on function public.commercial_guard_rpc_162893(uuid,text,integer) from public; grant execute on function public.commercial_guard_rpc_162893(uuid,text,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_162893(p_company_id uuid, p_metric text DEFAULT 'fatturato_mensile'::text, p_mesi integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  n int := greatest(3, least(coalesce(p_mesi, 12), 36));
  da date := (date_trunc('month', now()) - ((greatest(3, least(coalesce(p_mesi,12),36)) - 1) || ' months')::interval)::date;
  mese_abbr text[] := ARRAY['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic'];
  res jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  IF p_company_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'company_id mancante');
  END IF;

  IF p_metric = 'fatturato_mensile' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    agg AS (
      SELECT date_trunc('month', coalesce(data_emissione, created_at::date))::date AS m, sum(coalesce(totale_documento,0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL
        AND tipo IN ('fattura','fattura_pa','nota_credito','autofattura','fattura_riepilogativa')
        AND coalesce(data_emissione, created_at::date) >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Fatturato per mese','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'), 'value', round(coalesce(agg.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'nota','Solo fatture emesse in EiC. Se è tutto zero l''azienda probabilmente fattura fuori piattaforma: usa venduto_mensile (commesse) e incassi_mensili prima di concludere che non c''è attività.')
    INTO res FROM months LEFT JOIN agg ON agg.m = months.m;

  ELSIF p_metric = 'venduto_mensile' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    agg AS (
      SELECT date_trunc('month', created_at)::date AS m, sum(coalesce(total_amount,0)) AS v
      FROM public.commesse_valore_pattuito
      WHERE company_id = p_company_id AND created_at >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Venduto per mese (commesse firmate)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'), 'value', round(coalesce(agg.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'nota','Valore commesse create nel mese: è il VENDUTO, non il fatturato né l''incassato.')
    INTO res FROM months LEFT JOIN agg ON agg.m = months.m;

  ELSIF p_metric = 'incassi_mensili' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    fatture AS (
      SELECT date_trunc('month', pagato_at)::date AS m, sum(coalesce(importo_pagato,0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND pagato_at IS NOT NULL AND pagato_at >= da
      GROUP BY 1),
    rate AS (
      SELECT date_trunc('month', paid_date)::date AS m, sum(amount) AS v
      FROM v_rate_commesse_unificate
      WHERE company_id = p_company_id AND is_paid AND paid_date IS NOT NULL AND paid_date >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Incassi per mese (fatture + rate commesse)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'),
        'value', round(coalesce(fatture.v,0) + coalesce(rate.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'fonti', jsonb_build_object(
        'fatture_incassate_eur', round(coalesce((SELECT sum(v) FROM fatture),0),2),
        'rate_commesse_incassate_eur', round(coalesce((SELECT sum(v) FROM rate),0),2)),
      'nota','Somma di incassi fatture e rate commesse segnate pagate (dedup: per le commesse con rate DB le colonne legacy sono ignorate). Se la stessa entrata fosse registrata sia come fattura sia come rata può contare doppio: confronta le fonti.')
    INTO res FROM months LEFT JOIN fatture ON fatture.m = months.m LEFT JOIN rate ON rate.m = months.m;

  ELSIF p_metric = 'cantieri_per_stato' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Commesse per stato','unita',null,'x_label','stato',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', stato, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(status,'(n/d)') AS stato, count(*) AS c FROM public.commesse_valore_pattuito WHERE company_id = p_company_id GROUP BY 1) q;

  ELSIF p_metric = 'documenti_per_tipo' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Documenti per tipo','unita',null,'x_label','tipo',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', tipo, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(tipo,'(n/d)') AS tipo, count(*) AS c FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND coalesce(data_emissione, created_at::date) >= da GROUP BY 1) q;

  ELSIF p_metric = 'preventivi_per_stato' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Preventivi per stato','unita',null,'x_label','stato',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', stato, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(stato,'(n/d)') AS stato, count(*) AS c FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND tipo = 'preventivo' GROUP BY 1) q;

  ELSIF p_metric = 'lead_per_fonte' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Lead per fonte','unita',null,'x_label','fonte',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', fonte, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(source,'(n/d)') AS fonte, count(*) AS c FROM marketing_contacts
      WHERE company_id = p_company_id GROUP BY 1) q;

  ELSIF p_metric = 'scadenze_incassi' THEN
    WITH months AS (
      SELECT generate_series(date_trunc('month', now())::date,
                             (date_trunc('month', now()) + ((n-1) || ' months')::interval)::date, '1 month')::date AS m),
    fatture AS (
      SELECT date_trunc('month', data_scadenza)::date AS m,
             sum(greatest(coalesce(totale_documento,0) - coalesce(importo_pagato,0), 0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL
        AND tipo IN ('fattura','proforma','fattura_pa','fattura_riepilogativa')
        AND data_scadenza IS NOT NULL AND data_scadenza >= date_trunc('month', now())::date
        AND coalesce(totale_documento,0) - coalesce(importo_pagato,0) > 0
      GROUP BY 1),
    rate AS (
      SELECT date_trunc('month', expected_date)::date AS m, sum(amount) AS v
      FROM v_rate_commesse_unificate
      WHERE company_id = p_company_id AND NOT is_paid
        AND expected_date IS NOT NULL AND expected_date >= date_trunc('month', now())::date
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Incassi attesi per scadenza (fatture + rate commesse)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'),
        'value', round(coalesce(fatture.v,0) + coalesce(rate.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'fonti', jsonb_build_object(
        'fatture_residuo_eur', round(coalesce((SELECT sum(v) FROM fatture),0),2),
        'rate_commesse_future_eur', round(coalesce((SELECT sum(v) FROM rate),0),2)))
    INTO res FROM months LEFT JOIN fatture ON fatture.m = months.m LEFT JOIN rate ON rate.m = months.m;

  ELSE
    res := jsonb_build_object('ok', false, 'error', 'metric non supportata',
      'metriche_disponibili', jsonb_build_array('fatturato_mensile','venduto_mensile','incassi_mensili','cantieri_per_stato','documenti_per_tipo','preventivi_per_stato','lead_per_fonte','scadenze_incassi'));
  END IF;

  RETURN res;
END $function$;
revoke all on function private.commercial_raw_rpc_162893(uuid,text,integer) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_162893(p_company_id uuid, p_metric text DEFAULT 'fatturato_mensile'::text, p_mesi integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  n int := greatest(3, least(coalesce(p_mesi, 12), 36));
  da date := (date_trunc('month', now()) - ((greatest(3, least(coalesce(p_mesi,12),36)) - 1) || ' months')::interval)::date;
  mese_abbr text[] := ARRAY['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic'];
  res jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  IF p_company_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'company_id mancante');
  END IF;

  IF p_metric = 'fatturato_mensile' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    agg AS (
      SELECT date_trunc('month', coalesce(data_emissione, created_at::date))::date AS m, sum(coalesce(totale_documento,0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL
        AND tipo IN ('fattura','fattura_pa','nota_credito','autofattura','fattura_riepilogativa')
        AND coalesce(data_emissione, created_at::date) >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Fatturato per mese','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'), 'value', round(coalesce(agg.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'nota','Solo fatture emesse in EiC. Se è tutto zero l''azienda probabilmente fattura fuori piattaforma: usa venduto_mensile (commesse) e incassi_mensili prima di concludere che non c''è attività.')
    INTO res FROM months LEFT JOIN agg ON agg.m = months.m;

  ELSIF p_metric = 'venduto_mensile' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    agg AS (
      SELECT date_trunc('month', created_at)::date AS m, sum(coalesce(total_amount,0)) AS v
      FROM public.commesse_valore_pattuito
      WHERE company_id = p_company_id AND created_at >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Venduto per mese (commesse firmate)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'), 'value', round(coalesce(agg.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'nota','Valore commesse create nel mese: è il VENDUTO, non il fatturato né l''incassato.')
    INTO res FROM months LEFT JOIN agg ON agg.m = months.m;

  ELSIF p_metric = 'incassi_mensili' THEN
    WITH months AS (SELECT generate_series(da, date_trunc('month', now())::date, '1 month')::date AS m),
    fatture AS (
      SELECT date_trunc('month', pagato_at)::date AS m, sum(coalesce(importo_pagato,0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND pagato_at IS NOT NULL AND pagato_at >= da
      GROUP BY 1),
    rate AS (
      SELECT date_trunc('month', paid_date)::date AS m, sum(amount) AS v
      FROM v_rate_commesse_unificate
      WHERE company_id = p_company_id AND is_paid AND paid_date IS NOT NULL AND paid_date >= da
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Incassi per mese (fatture + rate commesse)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'),
        'value', round(coalesce(fatture.v,0) + coalesce(rate.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'fonti', jsonb_build_object(
        'fatture_incassate_eur', round(coalesce((SELECT sum(v) FROM fatture),0),2),
        'rate_commesse_incassate_eur', round(coalesce((SELECT sum(v) FROM rate),0),2)),
      'nota','Somma di incassi fatture e rate commesse segnate pagate (dedup: per le commesse con rate DB le colonne legacy sono ignorate). Se la stessa entrata fosse registrata sia come fattura sia come rata può contare doppio: confronta le fonti.')
    INTO res FROM months LEFT JOIN fatture ON fatture.m = months.m LEFT JOIN rate ON rate.m = months.m;

  ELSIF p_metric = 'cantieri_per_stato' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Commesse per stato','unita',null,'x_label','stato',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', stato, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(status,'(n/d)') AS stato, count(*) AS c FROM public.commesse_valore_pattuito WHERE company_id = p_company_id GROUP BY 1) q;

  ELSIF p_metric = 'documenti_per_tipo' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Documenti per tipo','unita',null,'x_label','tipo',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', tipo, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(tipo,'(n/d)') AS tipo, count(*) AS c FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND coalesce(data_emissione, created_at::date) >= da GROUP BY 1) q;

  ELSIF p_metric = 'preventivi_per_stato' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Preventivi per stato','unita',null,'x_label','stato',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', stato, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(stato,'(n/d)') AS stato, count(*) AS c FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL AND tipo = 'preventivo' GROUP BY 1) q;

  ELSIF p_metric = 'lead_per_fonte' THEN
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Lead per fonte','unita',null,'x_label','fonte',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', fonte, 'value', c) ORDER BY c DESC), '[]'::jsonb))
    INTO res FROM (SELECT coalesce(source,'(n/d)') AS fonte, count(*) AS c FROM marketing_contacts
      WHERE company_id = p_company_id GROUP BY 1) q;

  ELSIF p_metric = 'scadenze_incassi' THEN
    WITH months AS (
      SELECT generate_series(date_trunc('month', now())::date,
                             (date_trunc('month', now()) + ((n-1) || ' months')::interval)::date, '1 month')::date AS m),
    fatture AS (
      SELECT date_trunc('month', data_scadenza)::date AS m,
             sum(greatest(coalesce(totale_documento,0) - coalesce(importo_pagato,0), 0)) AS v
      FROM documenti_fiscali
      WHERE company_id = p_company_id AND deleted_at IS NULL
        AND tipo IN ('fattura','proforma','fattura_pa','fattura_riepilogativa')
        AND data_scadenza IS NOT NULL AND data_scadenza >= date_trunc('month', now())::date
        AND coalesce(totale_documento,0) - coalesce(importo_pagato,0) > 0
      GROUP BY 1),
    rate AS (
      SELECT date_trunc('month', expected_date)::date AS m, sum(amount) AS v
      FROM v_rate_commesse_unificate
      WHERE company_id = p_company_id AND NOT is_paid
        AND expected_date IS NOT NULL AND expected_date >= date_trunc('month', now())::date
      GROUP BY 1)
    SELECT jsonb_build_object('ok',true,'metric',p_metric,'titolo','Incassi attesi per scadenza (fatture + rate commesse)','unita','€','x_label','mese',
      'data', coalesce(jsonb_agg(jsonb_build_object('label', mese_abbr[extract(month from months.m)::int]||' '||to_char(months.m,'YY'),
        'value', round(coalesce(fatture.v,0) + coalesce(rate.v,0),2)) ORDER BY months.m), '[]'::jsonb),
      'fonti', jsonb_build_object(
        'fatture_residuo_eur', round(coalesce((SELECT sum(v) FROM fatture),0),2),
        'rate_commesse_future_eur', round(coalesce((SELECT sum(v) FROM rate),0),2)))
    INTO res FROM months LEFT JOIN fatture ON fatture.m = months.m LEFT JOIN rate ON rate.m = months.m;

  ELSE
    res := jsonb_build_object('ok', false, 'error', 'metric non supportata',
      'metriche_disponibili', jsonb_build_array('fatturato_mensile','venduto_mensile','incassi_mensili','cantieri_per_stato','documenti_per_tipo','preventivi_per_stato','lead_per_fonte','scadenze_incassi'));
  END IF;

  RETURN res;
END $function$;
revoke all on function private.commercial_rls_rpc_162893(uuid,text,integer) from public; grant execute on function private.commercial_rls_rpc_162893(uuid,text,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.silvio_top_at_risk_customers(p_company_id uuid, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.ordine), '[]'::jsonb) INTO v_result
  FROM (
    SELECT
      client_display_name AS cliente,
      ordini_totali,
      ROUND(fatturato_storico_eur::numeric, 2) AS fatturato_storico,
      ultimo_ordine_data,
      giorni_dall_ultimo_ordine AS gg_inattivo,
      churn_risk,
      ROUND(ltv_predetto_12m_eur::numeric, 2) AS ltv_12m,
      azione_consigliata,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE churn_risk
            WHEN 'alto' THEN 1
            WHEN 'medio' THEN 2
            WHEN 'perso' THEN 3
            ELSE 4
          END,
          fatturato_storico_eur DESC
      ) AS ordine
    FROM public.customer_ltv_snapshots
    WHERE company_id = p_company_id
      AND churn_risk IN ('medio','alto','perso')
    LIMIT p_limit
  ) s;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$;
revoke all on function public.silvio_top_at_risk_customers(uuid,integer) from public; grant execute on function public.silvio_top_at_risk_customers(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.silvio_top_value_customers(p_company_id uuid, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.ordine), '[]'::jsonb) INTO v_result
  FROM (
    SELECT
      client_display_name AS cliente,
      ordini_totali,
      ROUND(fatturato_storico_eur::numeric, 2) AS fatturato_storico,
      ROUND(ticket_medio_eur::numeric, 2) AS ticket_medio,
      ROUND(ltv_predetto_12m_eur::numeric, 2) AS ltv_12m,
      churn_risk,
      azione_consigliata,
      ROW_NUMBER() OVER (ORDER BY ltv_predetto_12m_eur DESC NULLS LAST) AS ordine
    FROM public.customer_ltv_snapshots
    WHERE company_id = p_company_id
      AND ltv_predetto_12m_eur > 0
    LIMIT p_limit
  ) s;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$function$;
revoke all on function public.silvio_top_value_customers(uuid,integer) from public; grant execute on function public.silvio_top_value_customers(uuid,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.silvio_universal_search(p_company_id uuid, p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_98501($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_98501($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_98501($1,$2,$3); END IF;END $function$;
revoke all on function public.silvio_universal_search(uuid,text,integer) from public; grant execute on function public.silvio_universal_search(uuid,text,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_98501(p_company_id uuid, p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_98501($1,$2,$3); END $function$;
revoke all on function public.commercial_guard_rpc_98501(uuid,text,integer) from public; grant execute on function public.commercial_guard_rpc_98501(uuid,text,integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_98501(p_company_id uuid, p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pattern text := '%' || lower(p_query) || '%';
  v_orders jsonb;
  v_contacts jsonb;
  v_fatture jsonb;
  v_contratti jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.created_at DESC), '[]'::jsonb) INTO v_orders
  FROM (
    SELECT id, order_code, client_name, client_company, COALESCE(description,'') AS descrizione,
           total_amount, status, COALESCE(work_address, client_address, indirizzo_lavori) AS indirizzo, created_at
    FROM public.orders
    WHERE company_id = p_company_id
      AND (lower(COALESCE(client_name,'')) LIKE v_pattern
        OR lower(COALESCE(client_company,'')) LIKE v_pattern
        OR lower(COALESCE(description,'')) LIKE v_pattern
        OR lower(COALESCE(work_address,'')) LIKE v_pattern
        OR lower(COALESCE(client_address,'')) LIKE v_pattern
        OR lower(COALESCE(indirizzo_lavori,'')) LIKE v_pattern
        OR lower(COALESCE(order_code,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_contacts
  FROM (
    SELECT id, first_name, last_name, company_name, email, phone, city, source, ai_score, ai_score_tier
    FROM public.marketing_contacts
    WHERE company_id = p_company_id
      AND (lower(COALESCE(first_name,'')) LIKE v_pattern
        OR lower(COALESCE(last_name,'')) LIKE v_pattern
        OR lower(COALESCE(company_name,'')) LIKE v_pattern
        OR lower(COALESCE(email,'')) LIKE v_pattern
        OR lower(COALESCE(phone,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_fatture
  FROM (
    SELECT id, numero_fattura, data_fattura, cedente_ragione_sociale, totale_documento, categoria_ai
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND (lower(COALESCE(cedente_ragione_sociale,'')) LIKE v_pattern
        OR lower(COALESCE(numero_fattura,'')) LIKE v_pattern
        OR lower(COALESCE(cedente_piva,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_contratti
  FROM (
    SELECT id, numero_contratto, oggetto_lavori, importo_totale_eur, status, created_at
    FROM public.contratti_documents
    WHERE company_id = p_company_id
      AND (lower(COALESCE(numero_contratto,'')) LIKE v_pattern
        OR lower(COALESCE(oggetto_lavori,'')) LIKE v_pattern
        OR lower(COALESCE(committente_nome,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  RETURN jsonb_build_object(
    'query', p_query,
    'orders', v_orders, 'contacts', v_contacts, 'fatture', v_fatture, 'contratti', v_contratti,
    'totali', jsonb_build_object(
      'orders', jsonb_array_length(v_orders),
      'contacts', jsonb_array_length(v_contacts),
      'fatture', jsonb_array_length(v_fatture),
      'contratti', jsonb_array_length(v_contratti)
    )
  );
END;
$function$;
revoke all on function private.commercial_raw_rpc_98501(uuid,text,integer) from public;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_98501(p_company_id uuid, p_query text, p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pattern text := '%' || lower(p_query) || '%';
  v_orders jsonb;
  v_contacts jsonb;
  v_fatture jsonb;
  v_contratti jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  SELECT COALESCE(jsonb_agg(row_to_json(s) ORDER BY s.created_at DESC), '[]'::jsonb) INTO v_orders
  FROM (
    SELECT id, order_code, client_name, client_company, COALESCE(description,'') AS descrizione,
           total_amount, status, COALESCE(work_address, client_address, indirizzo_lavori) AS indirizzo, created_at
    FROM public.orders_visibili
    WHERE company_id = p_company_id
      AND (lower(COALESCE(client_name,'')) LIKE v_pattern
        OR lower(COALESCE(client_company,'')) LIKE v_pattern
        OR lower(COALESCE(description,'')) LIKE v_pattern
        OR lower(COALESCE(work_address,'')) LIKE v_pattern
        OR lower(COALESCE(client_address,'')) LIKE v_pattern
        OR lower(COALESCE(indirizzo_lavori,'')) LIKE v_pattern
        OR lower(COALESCE(order_code,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_contacts
  FROM (
    SELECT id, first_name, last_name, company_name, email, phone, city, source, ai_score, ai_score_tier
    FROM public.marketing_contacts
    WHERE company_id = p_company_id
      AND (lower(COALESCE(first_name,'')) LIKE v_pattern
        OR lower(COALESCE(last_name,'')) LIKE v_pattern
        OR lower(COALESCE(company_name,'')) LIKE v_pattern
        OR lower(COALESCE(email,'')) LIKE v_pattern
        OR lower(COALESCE(phone,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_fatture
  FROM (
    SELECT id, numero_fattura, data_fattura, cedente_ragione_sociale, totale_documento, categoria_ai
    FROM public.fatture_ricevute
    WHERE company_id = p_company_id
      AND (lower(COALESCE(cedente_ragione_sociale,'')) LIKE v_pattern
        OR lower(COALESCE(numero_fattura,'')) LIKE v_pattern
        OR lower(COALESCE(cedente_piva,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  SELECT COALESCE(jsonb_agg(row_to_json(s)), '[]'::jsonb) INTO v_contratti
  FROM (
    SELECT id, numero_contratto, oggetto_lavori, importo_totale_eur, status, created_at
    FROM public.contratti_documents
    WHERE company_id = p_company_id
      AND (lower(COALESCE(numero_contratto,'')) LIKE v_pattern
        OR lower(COALESCE(oggetto_lavori,'')) LIKE v_pattern
        OR lower(COALESCE(committente_nome,'')) LIKE v_pattern)
    LIMIT p_limit
  ) s;

  RETURN jsonb_build_object(
    'query', p_query,
    'orders', v_orders, 'contacts', v_contacts, 'fatture', v_fatture, 'contratti', v_contratti,
    'totali', jsonb_build_object(
      'orders', jsonb_array_length(v_orders),
      'contacts', jsonb_array_length(v_contacts),
      'fatture', jsonb_array_length(v_fatture),
      'contratti', jsonb_array_length(v_contratti)
    )
  );
END;
$function$;
revoke all on function private.commercial_rls_rpc_98501(uuid,text,integer) from public; grant execute on function private.commercial_rls_rpc_98501(uuid,text,integer) to authenticated, service_role;
