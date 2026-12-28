-- Fatture, scadenze e movimenti: i difetti trovati nella rilettura del 28/12/2026.
--
-- 1. Le fatture riepilogative e le note di debito emesse non entravano nello scadenzario, nelle proposte della banca,
--    nei solleciti né nei numeri del cliente: tutte queste funzioni conoscevano solo «fattura» e «fattura_pa».
-- 2. Note di credito con serie propria: una nota datata all'anno prima, dopo la prima dell'anno nuovo, prendeva il
--    contatore dell'anno nuovo. Ora prende il numero seguente del suo anno, come le fatture.
-- 3. Annullare l'incasso di una fattura stornata per intero la lasciava «pagata»: torna «stornata».
-- 4. Cancellare un movimento di banca abbinato toglieva l'abbinamento ma lasciava la fattura incassata e la prima
--    nota. Ora prima si scollega.
-- 5. Registrare una fattura fornitore già segnata pagata creava un costo «da pagare»: rischio di pagarla due volte.
-- 6. La fattura con ritenuta non riconosceva il costo già scritto per il netto pagato e ne creava un secondo.
-- 7. La nota di credito semplificata (TD08) dei fornitori si sommava all'IVA detraibile invece di toglierla.
--
-- Solo funzioni e un trigger: nessuna riga scritta. Si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $correzioni$
declare
  c_tipi constant text := $t$('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_debito')$t$;
  v_def text; v_nuovo text; x record; f record; v_n integer;
begin
  -- 1. Un elenco solo di documenti da incassare.
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname, p.proname) in (('public','sync_scadenza_da_documento_fiscale'), ('private','cassa_proposta_documento'),
       ('private','automazioni_fatture_native_scadute_giro'), ('private','automazioni_fattura_nativa_evento'),
       ('public','aggiorna_stats_anagrafica_native'), ('public','silvio_tool_monthly_performance'), ('public','scheda_committente_numeri'))
  loop
    v_def := pg_get_functiondef(f.oid);
    v_nuovo := replace(replace(v_def, $a$('fattura', 'fattura_pa')$a$, c_tipi), $a$('fattura','fattura_pa')$a$, c_tipi);
    if v_nuovo <> v_def then execute v_nuovo;
    elsif strpos(v_def, c_tipi) = 0 then raise exception 'Tipi di documento non trovati in %', f.oid::regprocedure; end if;
  end loop;

  -- 2-7. Un punto alla volta: se il testo atteso non c'è, si ferma tutto.
  for x in select * from (values
    ('^genera_numero_documento_native$', $a$        if coalesce(v_ana.anno_corrente_nc, 0) < p_anno then$a$,
     $b$        if p_anno < coalesce(v_ana.anno_corrente_nc, p_anno) then
          -- Datata a un anno già chiuso: il numero seguente di quell'anno, senza toccare il contatore.
          select coalesce(max(d.numero_progressivo), 0) + 1 into v_contatore from public.documenti_fiscali d
           where d.company_id = p_company_id and d.tipo = 'nota_credito' and d.anno = p_anno and d.numero not like 'Bozza %';
        elsif coalesce(v_ana.anno_corrente_nc, 0) < p_anno then$b$),
    ('^(documento_numero_nella_serie|authorization_billing_number_native)$',
     $a$  elsif v_fatture and p_anno < coalesce(v_ana.anno_corrente_fattura, p_anno) then$a$,
     $b$  elsif p_anno < coalesce(case when v_fatture then v_ana.anno_corrente_fattura else v_ana.anno_corrente_nc end, p_anno) then$b$),
    ('^(documento_numero_nella_serie|authorization_billing_number_native)$',
     $a$  else
    update public.anagrafica_azienda
       set ultimo_numero_nc = greatest(coalesce(ultimo_numero_nc, 0), v_prog)
     where company_id = p_company_id;
  end if;$a$,
     $b$  elsif coalesce(v_ana.anno_corrente_nc, 0) < p_anno then
    update public.anagrafica_azienda set anno_corrente_nc = p_anno, ultimo_numero_nc = v_prog where company_id = p_company_id;
  elsif v_ana.anno_corrente_nc = p_anno then
    update public.anagrafica_azienda
       set ultimo_numero_nc = greatest(coalesce(ultimo_numero_nc, 0), v_prog)
     where company_id = p_company_id;
  end if;$b$),
    ('^update_fattura_stato_on_movimento$', $a$  IF v_incassato >= v_totale THEN v_nuovo := 'pagata';$a$,
     $b$  IF v_incassato <= 0.01 AND v_totale <= 0.01 AND public.documento_stornato_totale(v_doc_id) > 0 THEN v_nuovo := 'stornata';
  ELSIF v_incassato >= v_totale THEN v_nuovo := 'pagata';$b$),
    ('^update_fattura_stato_on_movimento$', $a$pagato_at=CASE WHEN v_incassato >= v_totale THEN NOW()$a$,
     $b$pagato_at=CASE WHEN v_nuovo = 'pagata' THEN NOW()$b$),
    ('^crea_rate_fornitore$', $a$  v_pagata := coalesce(c.is_paid, false);$a$,
     $b$  v_pagata := coalesce(c.is_paid, false) or (p_fattura is not null and f.pagata_il is not null);
  if v_pagata and c.paid_date is null then c.paid_date := f.pagata_il; end if;$b$),
    ('^fattura_xml_diventa_costo$', $a$c.amount in (v_imponibile, f.totale_documento)$a$,
     $b$c.amount in (v_imponibile, f.totale_documento, f.netto_a_pagare)$b$),
    ('^commercial_(raw|rls)_rpc_[0-9]+$', $a$CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'$a$,
     $b$CASE WHEN (upper(coalesce(f.tipo_documento, '')) IN ('TD04', 'TD08')$b$)
  ) t(nome, prima, dopo) loop
    v_n := 0;
    for f in
      select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prokind = 'f' and p.proname ~ x.nome
         and (strpos(p.prosrc, x.prima) > 0 or strpos(p.prosrc, x.dopo) > 0)
    loop
      v_n := v_n + 1;
      v_def := pg_get_functiondef(f.oid);
      if strpos(v_def, x.dopo) > 0 then continue; end if;
      execute replace(v_def, x.prima, x.dopo);
    end loop;
    if v_n = 0 then raise exception 'Punto da correggere non trovato: % «%»', x.nome, left(btrim(x.prima), 70); end if;
  end loop;

  -- Il testo da cui il controllo commerciale ricostruirebbe le funzioni dell'IVA.
  if to_regclass('private.commercial_rpc_versions') is not null then
    update private.commercial_rpc_versions
       set original_definition = replace(original_definition, $a$CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'$a$,
                                         $b$CASE WHEN (upper(coalesce(f.tipo_documento, '')) IN ('TD04', 'TD08')$b$)
     where strpos(original_definition, $a$CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'$a$) > 0;
  end if;
end $correzioni$;

-- 4. Il conto cancellato (o l'azienda purgata) si porta via i suoi movimenti: lì il conto non c'è già più.
create or replace function private.movimento_abbinato_non_si_cancella()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if exists (select 1 from public.bank_reconciliations r where r.transaction_id = old.id and r.unmatched_at is null)
     and exists (select 1 from public.bank_accounts a where a.id = old.account_id)
     and exists (select 1 from public.companies c where c.id = old.company_id)
     and auth.uid() is not null then
    raise exception 'Questo movimento è abbinato a una fattura o a un pagamento: prima scollegalo da Tesoreria, poi eliminalo.'
      using errcode = '23503';
  end if;
  return old;
end $$;
revoke all on function private.movimento_abbinato_non_si_cancella() from public, anon, authenticated;
drop trigger if exists movimento_abbinato_non_si_cancella on public.bank_transactions;
create trigger movimento_abbinato_non_si_cancella before delete on public.bank_transactions
  for each row execute function private.movimento_abbinato_non_si_cancella();
