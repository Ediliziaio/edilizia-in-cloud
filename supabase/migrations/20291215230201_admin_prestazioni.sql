-- Solo aggregati su operazioni note. Nessun testo SQL, identificativo o URL nel risultato.
create or replace function public.admin_prestazioni()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $fn$
declare
  ns name;
  dal timestamptz;
  letture jsonb;
  pagine jsonb;
begin
  if auth.uid() is null or public.has_role(auth.uid(),'super_admin'::public.app_role) is distinct from true
    or public.utente_bloccato() is distinct from false then
    raise exception 'Accesso riservato al super admin' using errcode='42501';
  end if;
  select n.nspname into ns from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_stat_statements';
  if ns is not null then
    execute format('select stats_reset from %I.pg_stat_statements_info',ns) into dal;
    execute format($stats$
      with richieste as (
        select substring(query from '"public"\."([a-z0-9_]+)"') operazione, calls,total_exec_time,max_exec_time
        from %I.pg_stat_statements
        where userid='authenticated'::regrole and dbid=(select oid from pg_database where datname=current_database())
          and query ilike 'WITH pgrst_source%%' and toplevel
      ), aggregati as (
        select operazione,sum(calls) chiamate,round(sum(total_exec_time)::numeric/nullif(sum(calls),0)) media,
          round(max(max_exec_time)::numeric) picco,round(sum(total_exec_time)::numeric/1000,1) secondi
        from richieste where operazione in ('fatture_ricevute_saldi','bank_movimenti_elenco','bank_candidati_movimento',
          'pagamenti_segnati_da_sistemare','search_invoice_documents','dettaglio_pagamento_costo','scadenzario_fonti',
          'scadenzario_totali','cg_get_bep_safe','opportunita_riepilogo','opportunita_kanban','conversazioni_non_lette',
          'cg_get_ce_safe',
          'cg_get_ce_mensile',
          'cg_get_ce_mensile_dettaglio',
          'cg_get_marginalita_commesse_safe',
          'cg_get_sp_safe',
          'cg_get_indici_avanzati_safe',
          'cg_get_rating_safe',
          'scadenze_saldi_operativi',
          'pagamenti_segnati_dettagli',
          'pagamenti_segnati_movimenti_candidati',
          'orders_visibili',
          'economia_commesse',
          'appointments',
          'purchase_orders',
          'order_items',
          'whatsapp_messages',
          'tasks','tasks_personali_e_aree','attivita_progetti','documenti_conti_elenco')
        group by operazione having sum(calls)>0
      ) select coalesce(jsonb_agg(to_jsonb(a) order by secondi desc,operazione),'[]') from aggregati a
    $stats$,ns) into letture;
  end if;
  with tempi as (
    select split_part(path,'/',3) sezione,value from public.web_vitals_events
    where name='LCP' and created_at>=now()-interval '24 hours' and value between 0 and 120000
      and path like '/azienda/%'
  ), riepilogo as (
    select sezione,count(*) campioni,round(percentile_cont(0.5) within group(order by value)) mediana,
      round(percentile_cont(0.95) within group(order by value)) p95
    from tempi where sezione in ('documenti','attivita','marketing','controllo-gestione','tesoreria','scadenzario','ordini','prima-nota')
    group by sezione
  ) select coalesce(jsonb_agg(to_jsonb(r) order by p95 desc),'[]') into pagine from riepilogo r;
  return jsonb_build_object('dal',dal,'letture',letture,'pagine',pagine);
end $fn$;
revoke all on function public.admin_prestazioni() from public,anon;
grant execute on function public.admin_prestazioni() to authenticated;
