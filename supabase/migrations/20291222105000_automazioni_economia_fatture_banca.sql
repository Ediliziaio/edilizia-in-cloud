-- Automation Coverage 2.0 — collegamenti P1 economici, seconda parte.
-- Va DOPO 20291222104000_automazioni_economia_eventi.sql (usa private.automazioni_evento_emetti e ne
-- sostituisce il giro unico). Collaudo: src/test/logic/automazioniEconomiaP1bSql.test.ts e, il
-- 19/12/2026, sul database vero in transazione annullata.
--
-- Come la prima parte: SOLO emissione di eventi. Nessun pagamento, nessun bonifico, nessuna
-- modifica a documenti fiscali, nessun invio. Le tabelle esistenti vengono solo lette; i trigger
-- aggiunti sono AFTER e non cambiano mai la riga.
--
-- Eventi emessi (nome canonico → entità):
--   fiscal_document_issued           documento_fiscale   fattura nativa emessa
--   fiscal_document_paid             documento_fiscale   fattura nativa incassata per intero
--   fiscal_document_partially_paid   documento_fiscale   incasso parziale registrato
--   fiscal_document_rejected         documento_fiscale   scartata dal Sistema di Interscambio
--   fiscal_document_overdue          documento_fiscale   scaduta da 1/7/15/30/60 giorni
--   bank_balance_below               company             saldo di un conto sotto la soglia della regola
--   bank_large_debit                 company             uscita sopra la soglia della regola
--   bank_unreconciled_transactions   company             movimenti non riconciliati oltre N giorni (settimanale)
--   bank_connection_expiring         company             collegamento con la banca in scadenza
--   dunning_step_due                 invoice             un passo della scala dei solleciti è dovuto ORA
--   dunning_stopped                  invoice             la fattura è stata saldata: fermare i solleciti
--   order_installment_paid           order               rata di commessa incassata
--   order_installment_not_invoiced   order               rata scaduta e non ancora fatturata (1/7/15/30 giorni)
--   change_order_approved            order               variante approvata
--   change_order_rejected            order               variante rifiutata
--   treasury_outcome_decided         company             una persona ha confermato o scartato un esito di tesoreria
--   purchase_order_unconfirmed       ordine_acquisto     ordine inviato e non confermato dopo 3/7 giorni
--   purchase_order_late              ordine_acquisto     consegna in ritardo di 1/3/7 giorni
--
-- NON costruiti perché il dato non esiste (solo elencati nel catalogo): limite di credito del
-- cliente, RiBa, SDD, piano di rientro. Non costruiti per scelta: pagamenti e bonifici automatici.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Fatture native (documenti_fiscali): emessa, incassata, parziale, scartata
-- ─────────────────────────────────────────────────────────────────────────────
-- Oggi le automazioni vedono solo la vecchia tabella invoices: una fattura emessa dal
-- modulo nativo non fa partire niente. Il trigger legge la riga e basta.
create or replace function private.automazioni_fattura_nativa_dati(d public.documenti_fiscali)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('documento_id', d.id, 'numero', d.numero, 'tipo', d.tipo, 'stato', d.stato,
    'data_emissione', d.data_emissione, 'data_scadenza', d.data_scadenza,
    'totale_documento', d.totale_documento, 'totale_da_pagare', d.totale_da_pagare,
    'importo_pagato', coalesce(d.importo_pagato, 0),
    'residuo', round(coalesce(d.totale_da_pagare, 0) - coalesce(d.importo_pagato, 0), 2),
    'order_id', d.ordine_id, 'anagrafica_id', d.anagrafica_id)
$$;

create or replace function private.automazioni_fattura_nativa_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_prima text := case when tg_op = 'UPDATE' then old.stato end;
  v_pagato_prima numeric := case when tg_op = 'UPDATE' then coalesce(old.importo_pagato, 0) else 0 end;
  v_sdi_prima text := case when tg_op = 'UPDATE' then old.sdi_stato end;
  v_dati jsonb;
begin
  if new.tipo not in ('fattura', 'fattura_pa') or new.deleted_at is not null then
    return new;
  end if;
  v_dati := private.automazioni_fattura_nativa_dati(new);

  if new.stato in ('emessa', 'inviata_sdi', 'consegnata', 'accettata')
     and coalesce(v_prima, 'bozza') in ('bozza', 'in_invio') then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_issued', new.id::text,
      'documento_fiscale', v_dati, 'emessa');
  end if;

  if new.stato = 'pagata' and v_prima is distinct from 'pagata' then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_paid', new.id::text,
      'documento_fiscale', v_dati, 'pagata|' || coalesce(new.pagato_at::text, now()::text));
  elsif coalesce(new.importo_pagato, 0) > v_pagato_prima and new.stato <> 'pagata' then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_partially_paid', new.id::text,
      'documento_fiscale', v_dati || jsonb_build_object('incasso', coalesce(new.importo_pagato, 0) - v_pagato_prima),
      'parziale|' || coalesce(new.importo_pagato, 0)::text);
  end if;

  if (new.stato = 'rifiutata' and v_prima is distinct from 'rifiutata')
     or (new.sdi_stato = 'NS' and v_sdi_prima is distinct from 'NS') then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_rejected', new.id::text,
      'documento_fiscale', v_dati || jsonb_build_object('sdi_stato', new.sdi_stato, 'sdi_errori', new.sdi_errori),
      'scarto|' || coalesce(new.sdi_identificativo, new.sdi_id_trasmissione, 'unico'));
  end if;
  return new;
exception when others then
  raise log 'automazioni_fattura_nativa_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_fattura_nativa_evento on public.documenti_fiscali;
create trigger trg_automazioni_fattura_nativa_evento
  after insert or update of stato, importo_pagato, sdi_stato on public.documenti_fiscali
  for each row execute function private.automazioni_fattura_nativa_evento();

-- Scaduta, a gradini, senza pregresso. Per chi lavora a rate esiste già «incasso scaduto»
-- (per scadenza, prima parte): in un flusso si usa l'uno o l'altro, non entrambi.
create or replace function private.automazioni_fatture_native_scadute_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select d, g.gradino, (p_oggi - d.data_scadenza::date) as giorni
      from public.documenti_fiscali d
      cross join lateral unnest(array[1, 7, 15, 30, 60]) as g(gradino)
     where d.company_id = p_company and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa')
       and d.stato not in ('bozza', 'in_invio', 'pagata', 'stornata', 'annullata', 'rifiutata')
       and coalesce(d.totale_da_pagare, 0) - coalesce(d.importo_pagato, 0) > 0.01
       and d.data_scadenza::date between p_oggi - 60 - greatest(p_finestra, 1) and p_oggi - 1
       and (p_oggi - d.data_scadenza::date) >= g.gradino
       and (p_oggi - d.data_scadenza::date) < g.gradino + greatest(p_finestra, 1)
  loop
    if private.automazioni_evento_emetti(p_company, 'fiscal_document_overdue', (r.d).id::text, 'documento_fiscale',
         private.automazioni_fattura_nativa_dati(r.d) || jsonb_build_object('giorni_scaduta', r.giorni, 'gradino', r.gradino),
         'scaduta|' || (r.d).data_scadenza::text || '|' || r.gradino::text) then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Regole di avviso bancario: oggi si salvano e nessuno le valuta
-- ─────────────────────────────────────────────────────────────────────────────
-- Memoria delle regole «di stato» (saldo sotto soglia): si avvisa al superamento, non ogni giorno.
create table if not exists private.regole_banca_stato (
  rule_id   uuid not null,
  chiave    text not null,
  dal       timestamptz not null default now(),
  primary key (rule_id, chiave)
);

create or replace function private.automazioni_regole_banca_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare regola record; r record; v_emessi integer := 0; v_n integer; v_tot numeric;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for regola in
    select * from public.bank_alert_rules b where b.company_id = p_company and b.is_active
  loop
    if regola.rule_type = 'balance_below' and regola.threshold is not null then
      for r in
        select a.id, coalesce(a.display_name, a.account_name, a.iban) as nome, a.current_balance
          from public.bank_accounts a
         where a.company_id = p_company and a.is_active and a.current_balance is not null
      loop
        if r.current_balance < regola.threshold then
          insert into private.regole_banca_stato (rule_id, chiave) values (regola.id, r.id::text) on conflict do nothing;
          if found and private.automazioni_evento_emetti(p_company, 'bank_balance_below', p_company::text, 'company',
               jsonb_build_object('regola_id', regola.id, 'account_id', r.id, 'conto', r.nome,
                 'saldo', r.current_balance, 'soglia', regola.threshold),
               'saldo|' || regola.id::text || '|' || r.id::text || '|' || p_oggi::text) then
            v_emessi := v_emessi + 1;
          end if;
        else
          delete from private.regole_banca_stato s where s.rule_id = regola.id and s.chiave = r.id::text;
        end if;
      end loop;

    elsif regola.rule_type = 'large_debit' and regola.threshold is not null then
      for r in
        select t.id, t.account_id, abs(t.amount) as importo, t.booking_date,
               coalesce(t.counterparty_name, t.creditor_name, t.merchant_name) as controparte, t.description
          from public.bank_transactions t
         where t.company_id = p_company and t.transaction_type = 'debit'
           and abs(t.amount) >= regola.threshold
           and t.booking_date >= p_oggi - greatest(p_finestra, 1)
      loop
        if private.automazioni_evento_emetti(p_company, 'bank_large_debit', p_company::text, 'company',
             jsonb_build_object('regola_id', regola.id, 'transaction_id', r.id, 'account_id', r.account_id,
               'importo', r.importo, 'soglia', regola.threshold, 'data', r.booking_date,
               'controparte', r.controparte, 'descrizione', r.description),
             'uscita|' || regola.id::text || '|' || r.id::text) then
          v_emessi := v_emessi + 1;
        end if;
      end loop;

    elsif regola.rule_type = 'unreconciled_days' and regola.days_threshold is not null then
      select count(*), coalesce(sum(abs(t.amount)), 0) into v_n, v_tot
        from public.bank_transactions t
       where t.company_id = p_company and t.reconciliation_status = 'pending'
         and t.booking_date <= p_oggi - regola.days_threshold
         and t.booking_date >= p_oggi - 180;
      if v_n > 0 and private.automazioni_evento_emetti(p_company, 'bank_unreconciled_transactions', p_company::text, 'company',
           jsonb_build_object('regola_id', regola.id, 'movimenti', v_n, 'importo_totale', v_tot,
             'giorni', regola.days_threshold, 'settimana', to_char(p_oggi, 'IYYY-IW')),
           'aperti|' || regola.id::text || '|' || to_char(p_oggi, 'IYYY-IW')) then
        v_emessi := v_emessi + 1;
      end if;

    elsif regola.rule_type = 'connection_expiring' and regola.days_threshold is not null then
      for r in
        select c.id, c.institution_name, c.expires_at::date as scade
          from public.bank_connections c
         where c.company_id = p_company and c.expires_at is not null
           and c.expires_at::date between p_oggi and p_oggi + regola.days_threshold
      loop
        if private.automazioni_evento_emetti(p_company, 'bank_connection_expiring', p_company::text, 'company',
             jsonb_build_object('regola_id', regola.id, 'connection_id', r.id, 'banca', r.institution_name,
               'scade_il', r.scade, 'giorni_mancanti', r.scade - p_oggi),
             'banca|' || regola.id::text || '|' || r.id::text || '|' || r.scade::text) then
          v_emessi := v_emessi + 1;
        end if;
      end loop;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Scala dei solleciti: solo il segnale e la regola, nessun invio
-- ─────────────────────────────────────────────────────────────────────────────
-- La regola del passo dovuto, uguale a quella dentro dunning_pianifica: l'ultimo passo il cui
-- intervallo è già trascorso. Esposta da sola per poterla provare e riusare.
create or replace function private.sollecito_passo_dovuto(p_giorni integer, p_step_days integer[], p_passi integer)
returns integer language sql immutable set search_path = '' as $$
  select max(n) from generate_series(1, least(coalesce(p_passi, 0), coalesce(array_length(p_step_days, 1), 0))) n
   where p_giorni >= p_step_days[n]
$$;

-- dunning_pianifica scrive le azioni con executed_at NULL e non manda niente. Qui l'azione
-- appena scritta diventa un segnale, MA solo se il passo è dovuto adesso: la prima
-- pianificazione crea azioni anche per fatture ferme da anni, e quelle restano in coda in
-- silenzio, da guardare a mano.
create or replace function private.automazioni_sollecito_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.executed_at is null and new.invoice_id is not null
     and new.scheduled_at >= now() - interval '3 days' then
    perform private.automazioni_evento_emetti(new.company_id, 'dunning_step_due', new.invoice_id::text, 'invoice',
      jsonb_build_object('azione_id', new.id, 'invoice_id', new.invoice_id, 'passo', new.step_n,
        'canale', new.channel, 'tono', new.ai_tone, 'previsto_il', new.scheduled_at),
      'sollecito|' || new.step_n::text);
  end if;
  return new;
exception when others then
  raise log 'automazioni_sollecito_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_sollecito_evento on public.dunning_actions;
create trigger trg_automazioni_sollecito_evento
  after insert on public.dunning_actions
  for each row execute function private.automazioni_sollecito_evento();

-- Arresto: una fattura con solleciti in coda che nel frattempo è stata saldata, annullata o
-- coperta da note di credito. Non tocca dunning_actions: dice solo «fermatevi».
create or replace function private.automazioni_solleciti_fermi_giro(p_company uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select i.id, i.invoice_number, count(*) as in_coda
      from public.dunning_actions a
      join public.invoices i on i.id = a.invoice_id
     where a.company_id = p_company and a.executed_at is null and a.outcome is null
       and (i.deleted_at is not null
            or lower(coalesce(i.status, '')) in ('paid', 'pagata', 'cancelled', 'annullata', 'credited')
            or coalesce(i.total, 0) - coalesce(i.paid_amount, 0)
               - coalesce((select sum(coalesce(nc.total, 0)) from public.invoices nc
                            where nc.credited_invoice_id = i.id and nc.document_type = 'credit_note'
                              and nc.deleted_at is null), 0) <= 0)
     group by i.id, i.invoice_number
  loop
    if private.automazioni_evento_emetti(p_company, 'dunning_stopped', r.id::text, 'invoice',
         jsonb_build_object('invoice_id', r.id, 'invoice_number', r.invoice_number, 'solleciti_in_coda', r.in_coda),
         'fermo') then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Rate di commessa: incassata, scaduta e non fatturata
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.automazioni_rata_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_company uuid; v_codice text;
begin
  if new.is_paid is true and old.is_paid is distinct from true then
    select o.company_id, o.order_code into v_company, v_codice from public.orders o where o.id = new.order_id;
    perform private.automazioni_evento_emetti(v_company, 'order_installment_paid', new.order_id::text, 'order',
      jsonb_build_object('rata_id', new.id, 'order_id', new.order_id, 'order_code', v_codice, 'rata', new.label,
        'posizione', new.position, 'importo', new.amount, 'incassata_il', new.paid_date),
      'rata|' || new.id::text || '|' || coalesce(new.paid_date::text, 'incassata'));
  end if;
  return new;
exception when others then
  raise log 'automazioni_rata_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_rata_evento on public.order_installments;
create trigger trg_automazioni_rata_evento
  after update of is_paid on public.order_installments
  for each row execute function private.automazioni_rata_evento();

create or replace function private.automazioni_rate_non_fatturate_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select i.id, i.order_id, i.label, i.position, i.amount, i.expected_date, o.order_code, g.gradino,
           (p_oggi - i.expected_date::date) as giorni
      from public.order_installments i
      join public.orders o on o.id = i.order_id and o.deleted_at is null
      cross join lateral unnest(array[1, 7, 15, 30]) as g(gradino)
     where o.company_id = p_company
       and lower(coalesce(o.status, '')) not in ('bozza', 'annullato', 'cancelled')
       and i.is_paid is not true and i.documento_fiscale_id is null and i.invoice_id is null
       and coalesce(i.amount, 0) > 0 and i.expected_date is not null
       and (p_oggi - i.expected_date::date) >= g.gradino
       and (p_oggi - i.expected_date::date) < g.gradino + greatest(p_finestra, 1)
  loop
    if private.automazioni_evento_emetti(p_company, 'order_installment_not_invoiced', r.order_id::text, 'order',
         jsonb_build_object('rata_id', r.id, 'order_id', r.order_id, 'order_code', r.order_code, 'rata', r.label,
           'posizione', r.position, 'importo', r.amount, 'prevista_il', r.expected_date,
           'giorni', r.giorni, 'gradino', r.gradino),
         'rata|' || r.id::text || '|' || r.expected_date::text || '|' || r.gradino::text) then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Varianti: approvata o rifiutata
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.automazioni_variante_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('approvato', 'rifiutato') and old.status is distinct from new.status then
    perform private.automazioni_evento_emetti(new.company_id,
      case new.status when 'approvato' then 'change_order_approved' else 'change_order_rejected' end,
      new.order_id::text, 'order',
      jsonb_build_object('variante_id', new.id, 'order_id', new.order_id, 'numero', new.numero_odv,
        'titolo', new.titolo, 'impatto_economico', new.impatto_economico, 'impatto_giorni', new.impatto_giorni,
        'canale', new.approval_channel),
      'variante|' || new.id::text || '|' || new.status);
  end if;
  return new;
exception when others then
  raise log 'automazioni_variante_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_variante_evento on public.ordini_variazione;
create trigger trg_automazioni_variante_evento
  after update of status on public.ordini_variazione
  for each row execute function private.automazioni_variante_evento();

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Tesoreria: una persona ha deciso un esito (conferma, scarto…)
-- ─────────────────────────────────────────────────────────────────────────────
-- I ricalcoli automatici (evento 'calcolo') sono migliaia e non interessano: si emette solo
-- per le righe di storia che registrano una decisione.
create or replace function private.automazioni_tesoreria_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.evento <> 'calcolo' then
    perform private.automazioni_evento_emetti(new.company_id, 'treasury_outcome_decided', new.company_id::text, 'company',
      jsonb_build_object('transaction_id', new.transaction_id, 'decisione', new.evento, 'esito', new.esito,
        'natura', new.natura, 'regola', new.regola, 'da', new.da),
      'tesoreria|' || new.id::text);
  end if;
  return new;
exception when others then
  raise log 'automazioni_tesoreria_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_tesoreria_evento on public.tesoreria_esiti_storia;
create trigger trg_automazioni_tesoreria_evento
  after insert on public.tesoreria_esiti_storia
  for each row execute function private.automazioni_tesoreria_evento();

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Ordini al fornitore: senza conferma, consegna in ritardo
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.automazioni_ordini_fornitore_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select p.id, p.oda_number, p.supplier_id, p.order_id, p.total, x.tipo, x.dal, g.gradino, (p_oggi - x.dal) as giorni
      from public.purchase_orders p
      cross join lateral (values
        ('purchase_order_unconfirmed', case when p.confirmed_at is null then (p.sent_at at time zone 'Europe/Rome')::date end, array[3, 7]),
        ('purchase_order_late', case when p.actual_delivery_date is null then p.expected_delivery_date::date end, array[1, 3, 7])
      ) as x(tipo, dal, gradini)
      cross join lateral unnest(x.gradini) as g(gradino)
     where p.company_id = p_company and x.dal is not null and p.sent_at is not null
       and lower(coalesce(p.status, '')) not in ('draft', 'bozza', 'ricevuto', 'received', 'annullato', 'cancelled', 'chiuso', 'completato')
       and (p_oggi - x.dal) >= g.gradino
       and (p_oggi - x.dal) < g.gradino + greatest(p_finestra, 1)
  loop
    if private.automazioni_evento_emetti(p_company, r.tipo, r.id::text, 'ordine_acquisto',
         jsonb_build_object('ordine_acquisto_id', r.id, 'numero', r.oda_number, 'supplier_id', r.supplier_id,
           'order_id', r.order_id, 'totale', r.total, 'dal', r.dal, 'giorni', r.giorni, 'gradino', r.gradino),
         r.tipo || '|' || r.dal::text || '|' || r.gradino::text) then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Giro unico: sostituisce quello della prima parte aggiungendo i giri nuovi. Ogni fonte è
--    isolata: se una dà errore (es. uno scadenzario da verificare) le altre proseguono.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.automazioni_economia_giro(p_max_aziende integer default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c record; f record; v_esito jsonb; v_n integer;
  v_aziende integer := 0; v_eventi integer := 0; v_errori integer := 0;
begin
  for c in
    select a.company_id
      from (select distinct company_id from public.automation_flows
             where status = 'published' and deleted_at is null) a
      left join private.automazioni_economia_giri g on g.company_id = a.company_id
     order by g.ultimo_giro asc nulls first
     limit greatest(1, least(coalesce(p_max_aziende, 50), 500))
  loop
    v_esito := '{}'::jsonb;
    for f in
      select * from (values
        ('budget', 'automazioni_budget_giro'),
        ('sal', 'automazioni_sal_non_fatturati_giro'),
        ('costi', 'automazioni_costi_non_attribuiti_giro'),
        ('scaduto', 'automazioni_scaduto_clienti_giro'),
        ('fatture_native', 'automazioni_fatture_native_scadute_giro'),
        ('banca', 'automazioni_regole_banca_giro'),
        ('solleciti_fermi', 'automazioni_solleciti_fermi_giro'),
        ('rate', 'automazioni_rate_non_fatturate_giro'),
        ('ordini_fornitore', 'automazioni_ordini_fornitore_giro')) x(chiave, funzione)
    loop
      begin
        execute format('select private.%I($1)', f.funzione) into v_n using c.company_id;
        v_esito := v_esito || jsonb_build_object(f.chiave, v_n);
        v_eventi := v_eventi + coalesce(v_n, 0);
      exception when others then
        v_esito := v_esito || jsonb_build_object(f.chiave, 'errore: ' || sqlerrm);
        v_errori := v_errori + 1;
      end;
    end loop;
    insert into private.automazioni_economia_giri as g (company_id, ultimo_giro, ultimo_esito)
    values (c.company_id, now(), v_esito)
    on conflict (company_id) do update set ultimo_giro = excluded.ultimo_giro, ultimo_esito = excluded.ultimo_esito;
    v_aziende := v_aziende + 1;
  end loop;
  return jsonb_build_object('aziende', v_aziende, 'eventi', v_eventi, 'errori', v_errori);
end $$;

revoke all on function private.automazioni_fattura_nativa_dati(public.documenti_fiscali) from public, anon, authenticated;
revoke all on function private.automazioni_fattura_nativa_evento() from public, anon, authenticated;
revoke all on function private.automazioni_fatture_native_scadute_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function private.automazioni_regole_banca_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function private.sollecito_passo_dovuto(integer, integer[], integer) from public, anon, authenticated;
revoke all on function private.automazioni_sollecito_evento() from public, anon, authenticated;
revoke all on function private.automazioni_solleciti_fermi_giro(uuid) from public, anon, authenticated;
revoke all on function private.automazioni_rata_evento() from public, anon, authenticated;
revoke all on function private.automazioni_rate_non_fatturate_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function private.automazioni_variante_evento() from public, anon, authenticated;
revoke all on function private.automazioni_tesoreria_evento() from public, anon, authenticated;
revoke all on function private.automazioni_ordini_fornitore_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function public.automazioni_economia_giro(integer) from public, anon, authenticated;
grant execute on function public.automazioni_economia_giro(integer) to service_role;
