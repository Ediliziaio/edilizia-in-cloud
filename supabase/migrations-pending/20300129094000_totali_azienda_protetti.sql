-- I totali dell'azienda arrivano solo a chi ha il permesso di vederli.
--
-- IN ATTESA DEL SÌ DEL TITOLARE. Prima di spostarla in supabase/migrations/ ricontrollare che la versione sia ancora
-- libera e successiva all'ultima registrata. Va online PRIMA l'app (che scrive «—» dove il numero manca), poi questa.
--
-- Prima: chi non ha «Venduto e importi» vedeva la commessa senza prezzo, ma le funzioni che sommano le commesse gli
-- davano lo stesso il totale dell'impresa: il venduto a dodici mesi, l'incassato, il da incassare, il valore di ogni
-- cliente. Misurato il 24/12/2026 sulla Demo 2 con un profilo «Operativo»: 18.097.224,19 € di venduto.
--
-- Adesso ogni numero segue il proprio permesso (`private.vede_totali`), e dove manca arriva VUOTO, mai zero: uno zero si
-- legge come «non hai venduto niente». Tutto il resto della risposta è identico: righe, nomi, date, stati, conteggi.
-- A chi il permesso ce l'ha arrivano gli stessi numeri di prima, al centesimo.
--
-- Le funzioni dietro il controllo commerciale hanno due copie, quella ufficiale e quella che gira coi permessi di chi
-- chiama: si correggono tutte e due. Si cambia solo il pezzo indicato, sulla versione che c'è; se il pezzo non c'è una
-- volta sola la migrazione si ferma e non cambia niente. Si può rilanciare: riconosce il lavoro già fatto.
-- Funziona prima e dopo `importi_varianti_protetti` e `scadenzario_fonti_lette_una_volta`, in attesa anche loro.
--
-- Per tornare indietro: supabase/rollback/20300129094000_totali_azienda_protetti.sql
-- La prova: src/test/security/totaliAziendaProtetti.test.ts
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1. Chi vede cosa ─────────────────────────────────────────────────────────────────────────────────────────
-- importi     venduto, incassato, da incassare              «Venduto e importi»
-- costi       costi e pagamenti                             «Costi» (o acquisti)
-- margini     margine                                       «Margini»
-- cassa       incassi meno costi: li contiene tutti e due   importi e costi insieme
-- fatture     totale delle fatture emesse                   «Venduto e importi» o «Fatturazione»
-- fornitori   totale delle fatture ricevute                 la stessa regola della loro tabella
-- preventivi  importo dei preventivi                        «Venduto e importi» o «Preventivi»
-- Il punto di riferimento resta `private.diritti_economici_azienda`. Una voce sconosciuta è chiusa.
create or replace function private.vede_totali(p_company uuid, p_cosa text)
returns boolean language plpgsql stable security definer set search_path to ''
as $funzione$
declare
  v_utente uuid := auth.uid();
  v_diritti jsonb;
begin
  -- Il servizio, i cron e i conti interni non hanno un utente davanti: leggono tutto, come prima.
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return true; end if;
  -- Il cliente del portale vede gli importi delle sue commesse, mai i totali dell'impresa.
  if v_utente is null or public.utente_e_cliente_esterno() then return false; end if;
  v_diritti := private.diritti_economici_azienda(p_company);
  return coalesce(case p_cosa
    when 'importi' then (v_diritti ->> 'amounts')::boolean
    when 'costi' then (v_diritti ->> 'costs')::boolean
    when 'margini' then (v_diritti ->> 'margins')::boolean
    when 'cassa' then (v_diritti ->> 'amounts')::boolean and (v_diritti ->> 'costs')::boolean
    when 'fatture' then (v_diritti ->> 'amounts')::boolean
      or public.has_permission_for_company(v_utente, 'can_view_billing', p_company)
    when 'preventivi' then (v_diritti ->> 'amounts')::boolean
      or public.has_permission_for_company(v_utente, 'can_view_preventivi', p_company)
    when 'fornitori' then (v_diritti ->> 'costs')::boolean
      or public.has_permission_for_company(v_utente, 'can_view_billing', p_company)
      or public.has_permission_for_company(v_utente, 'can_manage_suppliers', p_company)
      or public.has_permission_for_company(v_utente, 'can_view_prima_nota', p_company)
      or public.has_permission_for_company(v_utente, 'can_view_tesoreria', p_company)
  end, false);
end
$funzione$;

-- Svuota le voci indicate di un oggetto, o di ogni oggetto di un elenco. Quelle che non ci sono non le aggiunge.
create or replace function private.senza_numeri(p_valore jsonb, p_chiavi text[])
returns jsonb language sql immutable set search_path to ''
as $funzione$
  select case jsonb_typeof(p_valore)
    when 'object' then p_valore
      || coalesce((select jsonb_object_agg(k, null::text) from unnest(p_chiavi) k where p_valore ? k), '{}'::jsonb)
    when 'array' then coalesce((
      select jsonb_agg(case when jsonb_typeof(e.v) = 'object' then e.v
                 || coalesce((select jsonb_object_agg(k, null::text) from unnest(p_chiavi) k where e.v ? k), '{}'::jsonb)
               else e.v end order by e.n)
        from jsonb_array_elements(p_valore) with ordinality e(v, n)), '[]'::jsonb)
    else p_valore end
$funzione$;

revoke all on function private.vede_totali(uuid, text), private.senza_numeri(jsonb, text[]) from public, anon;
grant execute on function private.vede_totali(uuid, text), private.senza_numeri(jsonb, text[]) to authenticated, service_role;

-- ── 2. Come si cambia una funzione senza cambiarle altro ─────────────────────────────────────────────────────
-- Stesso proprietario, stessi permessi, stessa firma. Aggiorna anche i due registri che ne conservano il testo:
-- quello delle versioni ufficiali e quello di chi legge gli importi delle commesse, che ne tiene l'impronta.
create or replace function pg_temp.riscrivi(p_copia regprocedure, p_corpo text, p_api text default null)
returns void language plpgsql as $riscrivi$
declare
  prima record;
  dopo record;
begin
  select p.*, n.nspname || '.' || p.proname as lettore into strict prima
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where p.oid = p_copia;
  if prima.prosrc = p_corpo then return; end if;
  execute replace(pg_get_functiondef(p_copia), prima.prosrc, p_corpo);
  select * into strict dopo from pg_catalog.pg_proc where oid = p_copia;
  if dopo.prosrc is distinct from p_corpo
     or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
        is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
  then raise exception 'Contratto di % alterato.', p_copia using errcode = '55000'; end if;

  if to_regclass('private.commessa_importi_lettori_verificati') is not null then
    if exists (select 1 from private.commessa_importi_lettori_verificati v
                where v.funzione = prima.lettore and v.body_md5 is not null and v.body_md5 <> md5(prima.prosrc)) then
      raise exception 'Il lettore % ha altre modifiche da verificare.', prima.lettore using errcode = '55000';
    end if;
    update private.commessa_importi_lettori_verificati v
       set body_md5 = md5(p_corpo), verificato_il = current_date,
           motivo = v.motivo || ' · totali_azienda_protetti: i totali arrivano solo a chi ne ha il permesso.'
     where v.funzione = prima.lettore and v.body_md5 = md5(prima.prosrc);
  end if;

  if p_api is not null and to_regclass('private.commercial_rpc_versions') is not null then
    update private.commercial_rpc_versions v
       set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12) || p_corpo || E'$function$\n'
     where v.signature = replace(p_api, 'public.', '')
       and strpos(v.original_definition, 'AS $function$') > 0 and strpos(v.original_definition, p_corpo) = 0;
  end if;
end
$riscrivi$;

-- ── 3. Le funzioni, un pezzo alla volta: prima → dopo ────────────────────────────────────────────────────────
-- `raw` è la copia ufficiale, `rls` quella coi permessi di chi chiama, `guard` la porta della copia ufficiale,
-- `sola` una funzione senza copie.
do $totali$
declare
  avanti constant boolean := true;
  passo record;
  quale text;
  pubblica regprocedure;
  argomenti text;
  numero text;
  copia regprocedure;
  corpo text;
  quanti integer;
  posto integer;
  da text;
  a text;
begin
  for passo in select * from (values
    -- Cruscotto, andamento a 12 mesi: venduto e incassato; la cassa contiene anche i costi.
    ('public.cruscotto_trend_12m(uuid)', array['raw','rls'], array[
[$v$  return query
  with bounds as (
$v$, $n$  return query
  with diritti as materialized (
    select private.vede_totali(p_company_id, 'importi') as vede_importi,
           private.vede_totali(p_company_id, 'cassa') as vede_cassa
  ),
  bounds as (
$n$],
[$v$         round(coalesce(v.v, 0), 2)::numeric,
         round(coalesce(i.v, 0), 2)::numeric,
         round(coalesce(i.v, 0) - coalesce(c.v, 0), 2)::numeric
  from months m
$v$, $n$         case when d.vede_importi then round(coalesce(v.v, 0), 2)::numeric end,
         case when d.vede_importi then round(coalesce(i.v, 0), 2)::numeric end,
         case when d.vede_cassa then round(coalesce(i.v, 0) - coalesce(c.v, 0), 2)::numeric end
  from months m
  cross join diritti d
$n$]]),
    -- Cruscotto, indicatori guida: il permesso si chiede una volta, non per ogni commessa del portafoglio.
    ('public.cruscotto_indicatori(uuid)', array['raw','rls'], array[
[$v$  v_risultato jsonb;
begin
$v$, $n$  v_risultato jsonb;
  v_importi boolean;
begin
$n$],
[$v$  with app as (
$v$, $n$  v_importi := private.vede_totali(p_company_id, 'importi');
  with app as (
$n$],
[$v$sum(case when coalesce((private.office_order_rights(c.id) ->> 'amounts')::boolean, false)
$v$, $n$sum(case when v_importi
$n$],
[$v$
  return v_risultato;
$v$, $n$
  if not v_importi then
    v_risultato := private.senza_numeri(v_risultato, array['venduto_12m', 'portafoglio', 'acconti_90', 'saldi_90']);
  end if;
  if not private.vede_totali(p_company_id, 'fatture') then
    v_risultato := private.senza_numeri(v_risultato, array['fatturato_12m', 'note_credito_12m'])
      || jsonb_build_object('primo_cliente', private.senza_numeri(v_risultato -> 'primo_cliente', array['totale']));
  end if;

  return v_risultato;
$n$]]),
    -- Numeri della dashboard: ogni gruppo segue il proprio permesso; negli avvisi la cifra diventa «—».
    ('public.get_dashboard_kpis(uuid,timestamp with time zone,timestamp with time zone,uuid)', array['raw','rls'], array[
[$v$  RETURN jsonb_build_object(
    'stats',            v_stats,
$v$, $n$  DECLARE
    v_importi boolean := private.vede_totali(p_company_id, 'importi');
    v_costi   boolean := private.vede_totali(p_company_id, 'costi');
  BEGIN
    IF NOT v_importi THEN
      v_stats            := private.senza_numeri(v_stats, ARRAY['totalRevenue', 'collectedRevenue', 'pendingRevenue']);
      v_recent_orders    := private.senza_numeri(v_recent_orders, ARRAY['total_amount']);
      v_cash_flow        := private.senza_numeri(v_cash_flow, ARRAY['thisMonthIncome', 'realIncome', 'forecastInflow']);
      v_ceo_strip        := private.senza_numeri(v_ceo_strip, ARRAY['revenueThisMonth', 'revenuePrevMonth']);
      v_weekly_deadlines := v_weekly_deadlines
        || jsonb_build_object('receivables', private.senza_numeri(v_weekly_deadlines -> 'receivables', ARRAY['amount']));
      v_monthly_balance  := private.senza_numeri(v_monthly_balance, ARRAY['entrate', 'realEntrate']);
      v_revenue_ytd      := private.senza_numeri(v_revenue_ytd, ARRAY['revenue']);
      v_aging            := private.senza_numeri(v_aging, ARRAY['overdue', 'thisWeek', 'thisMonth', 'future', 'undated']);
    END IF;
    IF NOT v_costi THEN
      v_cash_flow        := private.senza_numeri(v_cash_flow, ARRAY['thisMonthOutflow', 'realOutflow', 'forecastOutflow']);
      v_weekly_deadlines := v_weekly_deadlines
        || jsonb_build_object('companyCosts', private.senza_numeri(v_weekly_deadlines -> 'companyCosts', ARRAY['amount']));
      v_monthly_balance  := private.senza_numeri(v_monthly_balance, ARRAY['uscite', 'realUscite']);
    END IF;
    IF NOT (v_importi AND v_costi) THEN
      v_cash_flow := private.senza_numeri(v_cash_flow, ARRAY['netCashFlow', 'nextMonth', 'realNet', 'forecastNext30d']);
      SELECT COALESCE(jsonb_agg(CASE
               WHEN v_importi AND a.avviso ->> 'message' LIKE 'Crediti scaduti per %' THEN a.avviso
               ELSE a.avviso || jsonb_build_object('message', regexp_replace(a.avviso ->> 'message', '-?[0-9][0-9.,]* €', '—', 'g'))
             END ORDER BY a.posto), '[]'::jsonb)
        INTO v_financial_alerts
        FROM jsonb_array_elements(v_financial_alerts) WITH ORDINALITY a(avviso, posto);
    END IF;
    IF NOT private.vede_totali(p_company_id, 'margini') THEN
      v_ceo_strip := private.senza_numeri(v_ceo_strip, ARRAY['marginThisMonth', 'marginPrevMonth']);
    END IF;
  END;

  RETURN jsonb_build_object(
    'stats',            v_stats,
$n$]]),
    -- Dashboard componibile: gli stessi periodi, clienti e stati, col valore vuoto.
    ('public.get_metric(text,jsonb,text,text)', array['sola'], array[
[$v$  RETURN jsonb_build_object(
    'value',     v_value,
$v$, $n$  DECLARE
    v_serve text := CASE
      WHEN p_metric_id IN ('revenue_total', 'revenue_real', 'order_avg_value', 'customers_top', 'overdue_receivables', 'installments_overdue') THEN 'importi'
      WHEN p_metric_id = 'cashflow_forecast_30d' THEN 'cassa'
      WHEN p_metric_id = 'payments_real' THEN 'costi'
      WHEN p_metric_id = 'margin_total' THEN 'margini' END;
  BEGIN
    IF v_serve IS NOT NULL AND NOT private.vede_totali(v_company_id, v_serve) THEN
      v_value := NULL;
      v_breakdown_rows := private.senza_numeri(v_breakdown_rows, ARRAY['value']);
    END IF;
  END;

  RETURN jsonb_build_object(
    'value',     v_value,
$n$]]),
    -- Rate da incassare: righe, commesse e date restano.
    ('public.cruscotto_rate_da_incassare(uuid)', array['raw','rls'], array[
[$v$x.order_id, x.residuo,
$v$, $n$x.order_id,
           case when (select private.vede_totali(p_company_id, 'importi')) then x.residuo end,
$n$]]),
    -- Rate incassate: righe, commesse e date restano.
    ('public.cruscotto_rate_incassi(uuid)', array['raw','rls'], array[
[$v$x.data, x.importo, oi.documento_fiscale_id
$v$, $n$x.data,
           case when (select private.vede_totali(p_company_id, 'importi')) then x.importo end, oi.documento_fiscale_id
$n$]]),
    -- Tutte le rate, una per una: sommate danno il venduto. La legge il previsionale, ma risponde anche a chi ha solo
    -- «Commesse».
    ('public.previsionale_rate_commesse(uuid)', array['raw','rls'], array[
[$v$select i.id, i.order_id, i.amount::numeric, i.label::text,$v$, $n$select i.id, i.order_id, case when (select private.vede_totali(p_company_id, 'importi')) then i.amount::numeric end, i.label::text,$n$]]),
    -- Incassato in un periodo.
    ('public.incassato_rate_periodo(uuid,date,date)', array['raw','rls'], array[
[$v$  return coalesce((select round(sum(x.importo), 2) from $v$, $n$  if not private.vede_totali(p_company_id, 'importi') then return null; end if;
  return coalesce((select round(sum(x.importo), 2) from $n$]]),
    ('public.incassato_rate_periodo(date,date)', array['raw','rls'], array[
[$v$  return coalesce((select round(sum(x.importo), 2) from $v$, $n$  if not private.vede_totali(v_company, 'importi') then return null; end if;
  return coalesce((select round(sum(x.importo), 2) from $n$]]),
    -- Incassi di una commessa.
    ('public.commessa_incassi(uuid)', array['raw','rls'], array[
[$v$  return jsonb_build_object(
    'incassato', coalesce($v$, $n$  if not private.vede_totali(v_company, 'importi') then
    return jsonb_build_object('incassato', null, 'da_incassare', null, 'scaduto', null);
  end if;
  return jsonb_build_object(
    'incassato', coalesce($n$]]),
    -- Lavori in corso: le rimanenze sono una scrittura di bilancio e seguono il permesso della pagina.
    ('public.cg_lavori_in_corso(uuid,integer)', array['raw','rls'], array[
[$v$  return jsonb_build_object(
    'anno', p_anno,
$v$, $n$  if not private.vede_totali(v_company_id, 'importi') then
    v_maturato := null; v_lavori := null; v_anticipi := null; v_valore_senza_base := null;
  end if;
  if not private.vede_totali(v_company_id, 'fatture') then v_fatturato := null; end if;

  return jsonb_build_object(
    'anno', p_anno,
$n$]]),
    -- Scadenze aperte per età: una rata senza importo resta in elenco e svuota i totali di cui fa parte.
    ('public.cg_get_aging(uuid,text)', array['raw','rls'], array[
[$v$       AND s.amount > coalesce(s.paid_amount,0)
$v$, $n$       AND (s.amount > coalesce(s.paid_amount,0) OR (s.amount IS NULL AND s.auto_source = 'fonte_commessa'))
$n$],
[$v$    SELECT fascia, sum(residuo) AS totale FROM dovuto GROUP BY fascia
$v$, $n$    SELECT fascia, CASE WHEN bool_or(residuo IS NULL) THEN NULL ELSE sum(residuo) END AS totale FROM dovuto GROUP BY fascia
$n$],
[$v$'totale', coalesce(sum(residuo),0), 'n_aperte'$v$, $n$'totale', CASE WHEN bool_or(residuo IS NULL) THEN NULL ELSE coalesce(sum(residuo),0) END, 'n_aperte'$n$],
[$v$'totale_scaduto', coalesce(sum(residuo) FILTER (WHERE due_date < v_oggi),0),
$v$, $n$'totale_scaduto', CASE WHEN bool_or(residuo IS NULL) FILTER (WHERE due_date < v_oggi) THEN NULL
      ELSE coalesce(sum(residuo) FILTER (WHERE due_date < v_oggi),0) END,
$n$]]),
    -- Serie per i grafici: quelle in euro arrivano coi mesi e senza valori; i conteggi restano.
    ('public.silvio_tool_serie_grafico(uuid,text,integer)', array['raw','rls'], array[
[$v$
  RETURN res;
$v$, $n$
  IF res ->> 'unita' = '€' AND NOT private.vede_totali(p_company_id, CASE p_metric WHEN 'fatturato_mensile' THEN 'fatture' ELSE 'importi' END) THEN
    res := res || jsonb_build_object('data', private.senza_numeri(res -> 'data', ARRAY['value']));
    IF res ? 'fonti' THEN
      res := res || jsonb_build_object('fonti', private.senza_numeri(res -> 'fonti',
        ARRAY['fatture_incassate_eur', 'rate_commesse_incassate_eur', 'fatture_residuo_eur', 'rate_commesse_future_eur']));
    END IF;
  END IF;

  RETURN res;
$n$]]),
    -- Valore dei clienti: chi non vede gli importi non ricalcola, perché leggerebbe prezzi vuoti e li salverebbe come
    -- zeri.
    ('public.silvio_compute_customer_ltv(uuid)', array['raw','rls'], array[
[$v$  PERFORM public.assert_company_access(p_company_id);
$v$, $n$  PERFORM public.assert_company_access(p_company_id);
  IF NOT private.vede_totali(p_company_id, 'importi') THEN
    RETURN (
      SELECT jsonb_build_object(
        'success', true,
        'clienti_analizzati', count(DISTINCT lower(trim(COALESCE(c.client_company, c.client_name, '')))),
        'ltv_totale_12m_eur', NULL,
        'top_cliente', GREATEST(max(COALESCE(c.client_company, c.client_name)),
          (SELECT max(s.client_display_name) FROM public.customer_ltv_snapshots s WHERE s.company_id = p_company_id)),
        'top_cliente_ltv_eur', NULL)
        FROM public.commesse_valore_pattuito c
       WHERE c.company_id = p_company_id AND COALESCE(NULLIF(c.client_company, ''), c.client_name) IS NOT NULL);
  END IF;
$n$]]),
    -- Clienti migliori e clienti a rischio: nomi, ordine e consigli restano.
    ('public.silvio_top_value_customers(uuid,integer)', array['sola'], array[
[$v$  v_result jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
$v$, $n$  v_result jsonb;
  v_importi boolean;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  v_importi := private.vede_totali(p_company_id, 'importi');
$n$],
[$v$ROUND(fatturato_storico_eur::numeric, 2) AS fatturato_storico$v$, $n$CASE WHEN v_importi THEN ROUND(fatturato_storico_eur::numeric, 2) END AS fatturato_storico$n$],
[$v$ROUND(ticket_medio_eur::numeric, 2) AS ticket_medio$v$, $n$CASE WHEN v_importi THEN ROUND(ticket_medio_eur::numeric, 2) END AS ticket_medio$n$],
[$v$ROUND(ltv_predetto_12m_eur::numeric, 2) AS ltv_12m$v$, $n$CASE WHEN v_importi THEN ROUND(ltv_predetto_12m_eur::numeric, 2) END AS ltv_12m$n$],
[$v$      azione_consigliata,
$v$, $n$      CASE WHEN v_importi OR azione_consigliata !~* '€|euro|[0-9]{4}|[0-9][.,][0-9]{3}' THEN azione_consigliata END AS azione_consigliata,
$n$]]),
    ('public.silvio_top_at_risk_customers(uuid,integer)', array['sola'], array[
[$v$  v_result jsonb;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
$v$, $n$  v_result jsonb;
  v_importi boolean;
BEGIN
  PERFORM public.assert_company_access(p_company_id);
  v_importi := private.vede_totali(p_company_id, 'importi');
$n$],
[$v$ROUND(fatturato_storico_eur::numeric, 2) AS fatturato_storico$v$, $n$CASE WHEN v_importi THEN ROUND(fatturato_storico_eur::numeric, 2) END AS fatturato_storico$n$],
[$v$ROUND(ltv_predetto_12m_eur::numeric, 2) AS ltv_12m$v$, $n$CASE WHEN v_importi THEN ROUND(ltv_predetto_12m_eur::numeric, 2) END AS ltv_12m$n$],
[$v$      azione_consigliata,
$v$, $n$      CASE WHEN v_importi OR azione_consigliata !~* '€|euro|[0-9]{4}|[0-9][.,][0-9]{3}' THEN azione_consigliata END AS azione_consigliata,
$n$]]),
    -- Ricerca di Silvio: il prezzo di ogni commessa e contratto, e il totale delle fatture dei fornitori.
    ('public.silvio_universal_search(uuid,text,integer)', array['raw','rls'], array[
[$v$           total_amount, status, COALESCE(work_address$v$, $n$           CASE WHEN (SELECT private.vede_totali(p_company_id, 'importi')) THEN total_amount END AS total_amount, status, COALESCE(work_address$n$],
[$v$cedente_ragione_sociale, totale_documento, categoria_ai
$v$, $n$cedente_ragione_sociale,
           CASE WHEN (SELECT private.vede_totali(p_company_id, 'fornitori')) THEN totale_documento END AS totale_documento, categoria_ai
$n$],
[$v$oggetto_lavori, importo_totale_eur, status, created_at
$v$, $n$oggetto_lavori,
           CASE WHEN (SELECT private.vede_totali(p_company_id, 'importi')) THEN importo_totale_eur END AS importo_totale_eur, status, created_at
$n$]]),
    -- Anomalie: la segnalazione resta, senza la cifra.
    ('public.silvio_detect_frodi_anomalie(uuid)', array['raw','rls'], array[
[$v$      'importo_eur', total_amount
$v$, $n$      'importo_eur', CASE WHEN (SELECT private.vede_totali(p_company_id, 'importi')) THEN total_amount END
$n$],
[$v$      'data', data_fattura,
      'importo_eur', totale_documento,
$v$, $n$      'data', data_fattura,
      'importo_eur', CASE WHEN (SELECT private.vede_totali(p_company_id, 'fornitori')) THEN totale_documento END,
$n$],
[$v$      'cedente', cedente_ragione_sociale,
      'importo_eur', totale_documento,
$v$, $n$      'cedente', cedente_ragione_sociale,
      'importo_eur', CASE WHEN (SELECT private.vede_totali(p_company_id, 'fornitori')) THEN totale_documento END,
$n$],
[$v$      'importo_scaduto_eur', x.importo,
$v$, $n$      'importo_scaduto_eur', CASE WHEN (SELECT private.vede_totali(p_company_id, 'importi')) THEN x.importo END,
$n$]]),
    -- Riepilogo del mattino.
    ('public.riepilogo_mattino(uuid,integer)', array['raw','rls'], array[
[$v$               'importo', round(coalesce(d.totale_da_pagare, d.totale_documento, 0)
                                - coalesce(d.importo_pagato, 0)
                                - public.documento_stornato(d.id), 2),
$v$, $n$               'importo', CASE WHEN (SELECT private.vede_totali(p_company_id, 'fatture'))
                               THEN round(coalesce(d.totale_da_pagare, d.totale_documento, 0)
                                - coalesce(d.importo_pagato, 0)
                                - public.documento_stornato(d.id), 2) END,
$n$],
[$v$               'importo', round(r.residuo, 2),
$v$, $n$               'importo', CASE WHEN (SELECT private.vede_totali(p_company_id, 'importi')) THEN round(r.residuo, 2) END,
$n$],
[$v$               'importo', round(coalesce(q.total, 0), 2),
$v$, $n$               'importo', CASE WHEN (SELECT private.vede_totali(p_company_id, 'preventivi')) THEN round(coalesce(q.total, 0), 2) END,
$n$]]),
    -- Provvigione in percentuale: con il 100% restituisce il prezzo della commessa. Si ferma la porta da cui chiama il
    -- browser, non il calcolo: lo stesso calcolo lo usano i salvataggi, che devono scrivere il numero vero.
    ('public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)', array['guard'], array[
[$v$;RETURN private.commercial_raw_rpc_$v$, $n$;RETURN (CASE WHEN $3 IS DISTINCT FROM 'fixed' AND EXISTS(SELECT 1 FROM public.orders o WHERE o.id=$1 AND NOT private.vede_totali(o.company_id,'importi')) THEN NULL ELSE 0 END)+private.commercial_raw_rpc_$n$]])
  ) v(funzione, copie, pezzi)
  loop
    pubblica := to_regprocedure(passo.funzione);
    if pubblica is null then raise exception 'Manca %.', passo.funzione using errcode = '55000'; end if;
    argomenti := substring(passo.funzione from '\(.*$');
    select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
      from pg_catalog.pg_proc p where p.oid = pubblica;

    foreach quale in array passo.copie loop
      copia := case
        when quale = 'sola' or numero is null then pubblica
        when quale = 'guard' then to_regprocedure('public.commercial_guard_rpc_' || numero || argomenti)
        else to_regprocedure('private.commercial_' || quale || '_rpc_' || numero || argomenti) end;
      if copia is null then
        -- Chi non arriva all'area commerciale passa sempre dalla copia ufficiale: l'altra può non esserci.
        continue when quale = 'rls' and not exists (select 1 from pg_catalog.pg_proc p
                       where p.oid = pubblica and strpos(p.prosrc, 'commercial_rls_rpc_' || numero) > 0);
        raise exception 'Manca la copia «%» di %.', quale, passo.funzione using errcode = '55000';
      end if;
      select p.prosrc into strict corpo from pg_catalog.pg_proc p where p.oid = copia;

      quanti := array_length(passo.pezzi, 1);
      for giro in 1..quanti loop
        posto := case when avanti then giro else quanti + 1 - giro end;
        da := passo.pezzi[posto][case when avanti then 1 else 2 end];
        a := passo.pezzi[posto][case when avanti then 2 else 1 end];
        if giro = 1 and strpos(corpo, a) > 0 and (strpos(a, da) > 0 or strpos(corpo, da) = 0) then
          corpo := null;  -- già fatta
          exit;
        end if;
        if cardinality(string_to_array(corpo, da)) <> 2 then
          raise exception 'Versione inattesa di %: il pezzo % non c''è una volta sola.', copia, posto using errcode = '55000';
        end if;
        corpo := replace(corpo, da, a);
      end loop;
      continue when corpo is null;
      perform pg_temp.riscrivi(copia, corpo, case when quale = 'raw' then passo.funzione end);
    end loop;
  end loop;
end
$totali$;

-- ── 4. Gli indicatori del cruscotto, dal sesto uso in poi ────────────────────────────────────────────────────
-- Nella copia coi permessi di chi chiama Postgres, dal sesto uso nella stessa connessione, passava a un piano unico per
-- tutti: da mezzo secondo a oltre cinque. La lettura è la stessa; si prepara ogni volta coi valori veri.
do $sesta$
declare
  copia regprocedure;
  corpo text;
  lettura text;
  inizio integer;
  fine integer;
  apre constant text := E'  with app as (\n';
  chiude constant text := E'\n  ) into v_risultato;\n';
begin
  select to_regprocedure('private.commercial_rls_rpc_' || substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') || '(uuid)')
    into copia from pg_catalog.pg_proc p where p.oid = 'public.cruscotto_indicatori(uuid)'::regprocedure;
  if copia is null then return; end if;
  select p.prosrc into strict corpo from pg_catalog.pg_proc p where p.oid = copia;
  if strpos(corpo, 'execute $lettura$') > 0 then return; end if;
  inizio := strpos(corpo, apre);
  fine := strpos(corpo, chiude);
  if inizio = 0 or fine < inizio or cardinality(string_to_array(corpo, chiude)) <> 2 then
    raise exception 'Versione inattesa di %.', copia using errcode = '55000';
  end if;
  lettura := substr(corpo, inizio, fine - inizio) || E'\n  )';
  lettura := replace(replace(replace(lettura, 'p_company_id', '$1'), 'v_oggi', '$2'), 'v_importi', '$3');
  perform pg_temp.riscrivi(copia, left(corpo, inizio - 1)
    || E'  execute $lettura$\n' || lettura || E'\n  $lettura$ into v_risultato using p_company_id, v_oggi, v_importi;\n'
    || substr(corpo, fine + length(chiude)));
end
$sesta$;

-- ── 5. Lo Scadenzario ────────────────────────────────────────────────────────────────────────────────────────
-- Le rate delle commesse arrivano da `cruscotto_rate_da_incassare`: senza permesso restano in elenco, con l'importo vuoto.
-- Si cambia ogni punto in cui si scartavano le rate a zero, uno o due che siano. La lettura di un periodo riconosce la
-- lettura completa dalla sua impronta: le si scrive quella nuova, altrimenti passerebbe alla strada lenta.
do $scadenzario$
declare
  copia regprocedure;
  corpo text;
  impronta_prima text;
  impronta_dopo text;
begin
  select md5(p.prosrc) into strict impronta_prima from pg_catalog.pg_proc p where p.oid = 'public.scadenzario_fonti(uuid)'::regprocedure;
  foreach copia in array array['public.scadenzario_fonti(uuid)', 'private.scadenzario_intervallo(uuid,date,date)']::regprocedure[] loop
    select replace(replace(p.prosrc, '(r.amount is null or r.amount>0)', 'r.amount>0'), 'r.amount>0', '(r.amount is null or r.amount>0)')
      into strict corpo from pg_catalog.pg_proc p where p.oid = copia;
    if strpos(corpo, '(r.amount is null or r.amount>0)') = 0 then
      raise exception 'Versione inattesa di %.', copia using errcode = '55000';
    end if;
    perform pg_temp.riscrivi(copia, corpo);
  end loop;
  select md5(p.prosrc) into strict impronta_dopo from pg_catalog.pg_proc p where p.oid = 'public.scadenzario_fonti(uuid)'::regprocedure;
  if impronta_dopo <> impronta_prima then
    select p.prosrc into strict corpo from pg_catalog.pg_proc p where p.oid = 'public.scadenzario_periodo(uuid,date,date)'::regprocedure;
    if cardinality(string_to_array(corpo, impronta_prima)) <> 2 then
      raise exception 'Versione inattesa di scadenzario_periodo: non riconosce scadenzario_fonti.' using errcode = '55000';
    end if;
    perform pg_temp.riscrivi('public.scadenzario_periodo(uuid,date,date)'::regprocedure, replace(corpo, impronta_prima, impronta_dopo));
  end if;
end
$scadenzario$;

-- I totali: una rata senza importo vale NaN, la somma che la contiene diventa NaN e alla fine vuota. Saltarla darebbe un
-- totale più basso, scritto come se fosse vero. Vale solo per le rate delle commesse: le altre scadenze un importo ce l'hanno.
do $verifica$
declare
  r record;
begin
  for r in select p.oid::regprocedure as firma, md5(p.prosrc) as impronta, strpos(p.prosrc, 'fonte_commessa') > 0 as fatta
             from pg_catalog.pg_proc p
            where p.oid in ('public.scadenzario_totali(uuid,date,date,boolean,boolean,integer)'::regprocedure,
                            'public.scadenzario_riepilogo_fonti(uuid,date,date,boolean,boolean)'::regprocedure)
  loop
    if not r.fatta and r.impronta not in ('97e98444a382514e62a5bd882403a461', '84a9e825ef24a007a1176c01027858f2') then
      raise exception 'Versione inattesa di %.', r.firma using errcode = '55000';
    end if;
  end loop;
end
$verifica$;

create or replace function public.scadenzario_totali(p_company_id uuid, p_date_from date default null, p_date_to date default null,
  p_includi_senza_data boolean default true, p_solo_senza_data boolean default false, p_anno integer default null)
returns jsonb language sql stable set search_path to 'public', 'pg_temp'
as $function$
  with tutte as materialized (
    select f.*, case when f.amount is null and f.auto_source = 'fonte_commessa' then 'NaN'::numeric else f.amount end as importo
      from public.scadenzario_fonti(p_company_id) f where f.status <> 'annullata'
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
        'entrate_previste',nullif(coalesce(sum(importo-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale')),0),'NaN'),
        'uscite_previste',nullif(coalesce(sum(importo-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale')),0),'NaN'),
        'scadute_count',count(*) filter(where status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
        'scadute_entrata_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_entrata_amount',nullif(coalesce(sum(importo-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
        'scadute_uscita_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),
        'scadute_uscita_amount',nullif(coalesce(sum(importo-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
        'questa_settimana_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),
        'questa_settimana_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),0),'NaN'),
        'prossimi_30gg_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),
        'prossimi_30gg_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),0),'NaN'),
        'questo_mese_count',count(*) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),
        'questo_mese_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),0),'NaN')
      ) from s
    ),
    'mesi', case when p_anno is null then null::jsonb else (
      select jsonb_agg(jsonb_build_object('entrate', m.entrate, 'uscite', m.uscite) order by m.mese)
        from (
          select g.mese,
                 nullif(coalesce(sum(t.importo) filter (where t.direction='entrata'), 0), 'NaN') as entrate,
                 nullif(coalesce(sum(t.importo) filter (where t.direction='uscita'), 0), 'NaN') as uscite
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

create or replace function public.scadenzario_riepilogo_fonti(p_company_id uuid, p_date_from date default null, p_date_to date default null,
  p_includi_senza_data boolean default true, p_solo_senza_data boolean default false)
returns jsonb language sql stable set search_path to 'public', 'pg_temp'
as $function$
  with tutte as materialized (select f.*, case when f.amount is null and f.auto_source = 'fonte_commessa' then 'NaN'::numeric else f.amount end as importo
    from public.scadenzario_fonti(p_company_id) f where f.status<>'annullata'),
  s as (select * from tutte where (not p_solo_senza_data or due_date is null) and (
    (due_date is null and p_includi_senza_data)
    or (due_date is not null and (p_date_from is null or due_date>=p_date_from)
        and (p_date_to is null or due_date<=p_date_to))))
  select jsonb_build_object(
    'senza_data_count',(select count(*) from tutte where due_date is null and status in ('da_pagare','parziale')),
    'tutte_count',count(*),'da_incassare_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale')),
    'da_pagare_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale')),
    'pagate_count',count(*) filter(where status='pagata'),
    'entrate_previste',nullif(coalesce(sum(importo-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale')),0),'NaN'),
    'uscite_previste',nullif(coalesce(sum(importo-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale')),0),'NaN'),
    'scadute_count',count(*) filter(where status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
    'scadute_entrata_count',count(*) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_entrata_amount',nullif(coalesce(sum(importo-paid_amount) filter(where direction='entrata' and status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
    'scadute_uscita_count',count(*) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),
    'scadute_uscita_amount',nullif(coalesce(sum(importo-paid_amount) filter(where direction='uscita' and status in ('da_pagare','parziale') and due_date<current_date),0),'NaN'),
    'questa_settimana_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),
    'questa_settimana_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+7),0),'NaN'),
    'prossimi_30gg_count',count(*) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),
    'prossimi_30gg_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and due_date between current_date and current_date+30),0),'NaN'),
    'questo_mese_count',count(*) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),
    'questo_mese_amount',nullif(coalesce(sum(importo-paid_amount) filter(where status in ('da_pagare','parziale') and date_trunc('month',due_date)=date_trunc('month',current_date)),0),'NaN')
  ) from s;
$function$;

-- ── 6. Il valore dei clienti salvato ─────────────────────────────────────────────────────────────────────────
-- `silvio_compute_customer_ltv` conserva qui il risultato, e la tabella si legge anche da sola. Nessuna pagina lo fa: al
-- browser restano le colonne senza cifre. Le funzioni ufficiali e il servizio leggono tutto, come prima.
do $tabella$
declare
  colonne text;
begin
  if to_regclass('public.customer_ltv_snapshots') is null then return; end if;
  select string_agg(format('%I', a.attname), ', ' order by a.attnum) into colonne
    from pg_catalog.pg_attribute a
   where a.attrelid = 'public.customer_ltv_snapshots'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('fatturato_storico_eur', 'ticket_medio_eur', 'ltv_predetto_12m_eur', 'ltv_predetto_24m_eur', 'azione_consigliata', 'ai_reasoning');
  revoke select on public.customer_ltv_snapshots from anon, authenticated;
  execute format('grant select (%s) on public.customer_ltv_snapshots to authenticated', colonne);
end
$tabella$;

-- ── 7. Gli avvisi del bot restano al servizio ────────────────────────────────────────────────────────────────
-- `bot_avvisi_valuta` dà le rate scadute con nome del cliente e importo, e non controlla chi chiede: rispondeva a chiunque
-- avesse un accesso, anche per un'altra azienda. La chiama solo la funzione `bot-routine-dispatch`, col ruolo di servizio.
-- Una correzione futura usa CREATE OR REPLACE, che conserva i permessi; con un DROP e una nuova CREATE vanno tolti di nuovo.
do $chiudi$
declare
  ingresso regprocedure := to_regprocedure('public.bot_avvisi_valuta(uuid,jsonb)');
  numero text;
  funzione regprocedure;
begin
  if ingresso is null then return; end if;
  select substring(p.prosrc from 'commercial_guard_rpc_([0-9]+)') into numero from pg_catalog.pg_proc p where p.oid = ingresso;
  foreach funzione in array array_remove(array[ingresso, to_regprocedure('public.commercial_guard_rpc_' || numero || '(uuid,jsonb)'),
                                               to_regprocedure('private.commercial_raw_rpc_' || numero || '(uuid,jsonb)')], null) loop
    execute format('revoke all on function %s from public, anon, authenticated', funzione);
    if has_function_privilege('authenticated', funzione, 'execute') or has_function_privilege('anon', funzione, 'execute') then
      raise exception 'Il permesso su % è ancora aperto.', funzione using errcode = '55000';
    end if;
  end loop;
  if not has_function_privilege('service_role', ingresso, 'execute') then
    raise exception 'Il servizio non può più chiamare %.', ingresso using errcode = '55000';
  end if;
end
$chiudi$;

-- ── 8. Controllo finale ──────────────────────────────────────────────────────────────────────────────────────
-- Un lettore degli importi rimasto senza impronta fermerebbe, per tutte le aziende, ogni modifica alle regole commerciali.
do $controllo$
declare
  scoperti text;
begin
  if to_regclass('private.commessa_importi_lettori_scoperti') is null then return; end if;
  select string_agg(s.funzione, ', ') into scoperti
    from private.commessa_importi_lettori_scoperti s
   where exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where starts_with(s.funzione, n.nspname || '.' || p.proname || '(') and strpos(p.prosrc, 'private.vede_totali(') > 0);
  if scoperti is not null then
    raise exception 'Lettori degli importi da verificare: %', scoperti using errcode = '55000';
  end if;
end
$controllo$;

drop function pg_temp.riscrivi(regprocedure, text, text);
