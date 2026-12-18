-- BOZZA LOCALE, NON APPLICATA. Automation Coverage 2.0 — collegamenti P1 dei moduli economici.
-- Collaudo solo su PGlite (src/test/logic/automazioniEconomiaP1Sql.test.ts): non certifica lo
-- schema remoto. Prima della promozione rileggere sul database vivo ogni tabella e funzione
-- citata (molte sono corrette da patch testuali) e misurare i giri sulle aziende grandi.
--
-- Cosa fa: SOLO emissione di eventi verso public.automation_trigger_events. Non modifica nessuna
-- funzione esistente, non registra denaro, non tocca documenti fiscali, non invia nulla.
-- Riusa i calcoli che ci sono già: il semaforo del margine (ordine_margine_stato, scritto da
-- ordine_margine_valuta), il conto economico (private.office_order_economics_base), il costo
-- previsto (private.costo_previsto_commesse_raw), le eccezioni operative
-- (private.operazioni_eccezioni), lo scadenzario (scadenze_saldi_operativi).
--
-- Eventi emessi (nome canonico → entità):
--   order_margin_alert            commessa   il semaforo del margine peggiora
--   order_margin_drop             commessa   il margine % scende di 5 punti (o multipli) dal picco
--   order_budget_threshold        commessa   costi sostenuti al 50/75/90/100% del previsto
--   order_cost_ahead_of_progress  commessa   costi sostenuti più avanti dell'avanzamento lavori
--   sal_not_invoiced              commessa   SAL approvato/firmato senza fattura da 1/7/15/30 giorni
--   unassigned_costs_digest       azienda    riepilogo settimanale dei costi non attribuiti
--   receivable_overdue            scadenza   incasso scaduto da 1/7/15/30/60 giorni (anche fatture native)
--   operations_exception_opened   commessa/azienda   controllo acquisti: eccezione aperta o cambiata
--   operations_exception_closed   commessa/azienda   eccezione risolta
--
-- Serve dal motore (NON incluso qui, è dell'altra sottochat): voci di catalogo e mappa
-- id → evento (vedi src/lib/automations/economiaCatalog.ts), tipo di entità 'scadenza' nel
-- CHECK automation_enrollments_entity_type_check e nel lettore dei record.
--
-- Protezioni comuni:
--   * un evento per fatto: dedup_key sull'indice unico esistente automation_event_occurrence_unique;
--   * niente pregresso: i giri a gradini emettono solo quando il gradino è stato superato negli
--     ultimi p_finestra giorni (predefinito 3), mai per situazioni vecchie;
--   * niente rumore: si emette solo per le aziende con almeno un flusso pubblicato;
--   * un errore dell'emissione non blocca mai la scrittura che l'ha provocata.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Emettitore comune
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.automazioni_azienda_ascolta(p_company uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.automation_flows f
                  where f.company_id = p_company and f.status = 'published' and f.deleted_at is null)
$$;

create or replace function private.automazioni_evento_emetti(
  p_company uuid, p_evento text, p_entita text, p_tipo text, p_dati jsonb, p_chiave text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_righe integer;
begin
  if p_company is null or p_evento is null or p_entita is null or p_chiave is null then
    return false;
  end if;
  if not private.automazioni_azienda_ascolta(p_company) then
    return false;
  end if;
  insert into public.automation_trigger_events (company_id, trigger_event, entity_id, entity_type, payload, dedup_key)
  values (p_company, p_evento, p_entita, p_tipo, coalesce(p_dati, '{}'::jsonb),
          'eco:' || md5(p_company::text || '|' || p_evento || '|' || p_entita || '|' || p_chiave))
  on conflict (dedup_key) where dedup_key is not null do nothing;
  get diagnostics v_righe = row_count;
  return v_righe > 0;
exception when others then
  raise log 'automazioni_evento_emetti(%): %', p_evento, sqlerrm;
  return false;
end $$;

revoke all on function private.automazioni_azienda_ascolta(uuid) from public, anon, authenticated;
revoke all on function private.automazioni_evento_emetti(uuid, text, text, text, jsonb, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Margine di commessa: peggioramento del semaforo, storico, calo dal picco
-- ─────────────────────────────────────────────────────────────────────────────
-- Storico: una riga al giorno per commessa (ultimo valore del giorno). Serve a «sceso di N punti»
-- e all'andamento nel tempo; oggi ordine_margine_stato tiene solo l'ultimo valore.
create table if not exists public.ordine_margine_storico (
  order_id     uuid not null references public.orders(id) on delete cascade,
  company_id   uuid not null references public.companies(id) on delete cascade,
  giorno       date not null,
  margine      numeric(14,2),
  margine_perc numeric(6,2),
  semaforo     text not null,
  primary key (order_id, giorno)
);
alter table public.ordine_margine_storico enable row level security;
revoke all on public.ordine_margine_storico from public, anon, authenticated;

-- Memoria del calo: picco raggiunto e ultimo gradino (di 5 punti) già segnalato.
create table if not exists private.ordine_margine_calo (
  order_id       uuid primary key references public.orders(id) on delete cascade,
  picco_perc     numeric(6,2) not null,
  ultimo_gradino integer not null default 0
);

create or replace function private.automazioni_margine_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_prima text := case when tg_op = 'UPDATE' then old.semaforo end;
  v_calo private.ordine_margine_calo%rowtype;
  v_gradino integer;
  v_codice text;
begin
  -- Storico del giorno (giorno italiano).
  insert into public.ordine_margine_storico as s (order_id, company_id, giorno, margine, margine_perc, semaforo)
  values (new.order_id, new.company_id, (new.valutato_at at time zone 'Europe/Rome')::date,
          new.margine, new.margine_perc, new.semaforo)
  on conflict (order_id, giorno) do update set
    margine = excluded.margine, margine_perc = excluded.margine_perc, semaforo = excluded.semaforo;

  select o.order_code into v_codice from public.orders o where o.id = new.order_id;

  -- Stessa regola dell'avviso esistente: solo quando il livello PEGGIORA.
  if new.semaforo <> 'verde' and v_prima is distinct from new.semaforo and v_prima is distinct from 'rosso' then
    perform private.automazioni_evento_emetti(new.company_id, 'order_margin_alert', new.order_id::text, 'order',
      jsonb_build_object('order_id', new.order_id, 'order_code', v_codice,
        'margine', new.margine, 'margine_perc', new.margine_perc, 'soglia_perc', new.soglia_perc,
        'semaforo', new.semaforo, 'semaforo_prima', v_prima, 'causa', new.ultima_causa),
      'semaforo|' || new.semaforo || '|' || new.valutato_at::text);
  end if;

  -- Calo dal picco, a gradini di 5 punti. Se il margine risale oltre il picco, il picco si
  -- aggiorna e i gradini si riarmano.
  if new.margine_perc is not null then
    insert into private.ordine_margine_calo as c (order_id, picco_perc, ultimo_gradino)
    values (new.order_id, new.margine_perc, 0)
    on conflict (order_id) do update set
      picco_perc = greatest(c.picco_perc, excluded.picco_perc),
      ultimo_gradino = case when excluded.picco_perc >= c.picco_perc then 0 else c.ultimo_gradino end
    returning * into v_calo;
    v_gradino := floor((v_calo.picco_perc - new.margine_perc) / 5)::integer;
    if v_gradino > v_calo.ultimo_gradino then
      update private.ordine_margine_calo set ultimo_gradino = v_gradino where order_id = new.order_id;
      perform private.automazioni_evento_emetti(new.company_id, 'order_margin_drop', new.order_id::text, 'order',
        jsonb_build_object('order_id', new.order_id, 'order_code', v_codice,
          'margine_perc', new.margine_perc, 'picco_perc', v_calo.picco_perc,
          'punti_persi', round(v_calo.picco_perc - new.margine_perc, 2), 'causa', new.ultima_causa),
        'calo|' || v_calo.picco_perc::text || '|' || v_gradino::text || '|' || new.valutato_at::date::text);
    elsif v_gradino < v_calo.ultimo_gradino then
      -- Recupero parziale: il gradino scende, così un nuovo calo viene segnalato di nuovo.
      update private.ordine_margine_calo set ultimo_gradino = greatest(v_gradino, 0) where order_id = new.order_id;
    end if;
  end if;
  return new;
exception when others then
  raise log 'automazioni_margine_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_margine_evento on public.ordine_margine_stato;
create trigger trg_automazioni_margine_evento
  after insert or update of margine_perc, semaforo on public.ordine_margine_stato
  for each row execute function private.automazioni_margine_evento();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Budget di commessa: soglie 50/75/90/100% e costi più avanti dei lavori
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists private.commessa_budget_avvisi (
  order_id    uuid not null references public.orders(id) on delete cascade,
  soglia      integer not null,          -- 50, 75, 90, 100; 0 = «costi più avanti dei lavori»
  avvisato_il timestamptz not null default now(),
  primary key (order_id, soglia)
);

-- Tolleranza fra consumo del previsto e avanzamento lavori (punti percentuali).
-- Stessa idea di «previsto ad oggi» calcolato nel browser (contoEconomicoCommessa.ts).
create or replace function private.automazioni_budget_giro(p_company uuid, p_limite integer default 200)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record; s integer; v_emessi integer := 0; v_ids uuid[]; v_consumo numeric;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  select array_agg(x.id) into v_ids from (
    select o.id from public.orders o
     where o.company_id = p_company and o.deleted_at is null
       and lower(coalesce(o.status, '')) not in ('bozza','completato','consegnato','chiuso','annullato','completed','delivered','closed','cancelled')
     order by o.updated_at desc nulls last
     limit greatest(1, least(coalesce(p_limite, 200), 1000))) x;
  if v_ids is null then return 0; end if;

  for r in
    select b.id, b.order_code, b.consuntivo, b.percentuale_avanzamento, p.costo_previsto, p.parziale
      from private.office_order_economics_base b
      join private.costo_previsto_commesse_raw(v_ids) p on p.order_id = b.id
     where b.id = any (v_ids) and coalesce(p.costo_previsto, 0) > 0 and not coalesce(p.parziale, false)
  loop
    v_consumo := round(coalesce(r.consuntivo, 0) / r.costo_previsto * 100, 1);
    -- Soglie: quelle superate e non ancora avvisate. Si emette solo la più alta, le altre
    -- si segnano come già avvisate (una commessa che entra già all'80% non manda 50 e 75).
    select max(g) into s from unnest(array[50, 75, 90, 100]) g
     where v_consumo >= g and not exists (select 1 from private.commessa_budget_avvisi a where a.order_id = r.id and a.soglia = g);
    if s is not null then
      insert into private.commessa_budget_avvisi (order_id, soglia)
      select r.id, g from unnest(array[50, 75, 90, 100]) g where g <= s
      on conflict do nothing;
      if private.automazioni_evento_emetti(p_company, 'order_budget_threshold', r.id::text, 'order',
           jsonb_build_object('order_id', r.id, 'order_code', r.order_code, 'soglia', s,
             'consumo_perc', v_consumo, 'costo_sostenuto', r.consuntivo, 'costo_previsto', r.costo_previsto,
             'avanzamento_perc', r.percentuale_avanzamento),
           'budget|' || s::text) then
        v_emessi := v_emessi + 1;
      end if;
    end if;
    -- Costi più avanti dei lavori: consumo oltre l'avanzamento di almeno 15 punti. Una volta;
    -- si riarma quando il divario rientra sotto i 5 punti.
    if r.percentuale_avanzamento is not null then
      if v_consumo >= r.percentuale_avanzamento + 15 then
        insert into private.commessa_budget_avvisi (order_id, soglia) values (r.id, 0) on conflict do nothing;
        if found and private.automazioni_evento_emetti(p_company, 'order_cost_ahead_of_progress', r.id::text, 'order',
             jsonb_build_object('order_id', r.id, 'order_code', r.order_code, 'consumo_perc', v_consumo,
               'avanzamento_perc', r.percentuale_avanzamento,
               'divario_punti', round(v_consumo - r.percentuale_avanzamento, 1),
               'costo_sostenuto', r.consuntivo, 'costo_previsto', r.costo_previsto),
             'avanti|' || now()::date::text) then
          v_emessi := v_emessi + 1;
        end if;
      elsif v_consumo < r.percentuale_avanzamento + 5 then
        delete from private.commessa_budget_avvisi a where a.order_id = r.id and a.soglia = 0;
      end if;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. SAL approvato o firmato e non fatturato (gradini 1/7/15/30 giorni)
-- ─────────────────────────────────────────────────────────────────────────────
-- Limite noto: il legame con la fattura passa dalla rata. Un SAL senza rata non si può
-- dire «non fatturato» con certezza e resta fuori.
create or replace function private.automazioni_sal_non_fatturati_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select s.id, s.order_id, s.numero_sal, s.importo_totale, s.stato, x.dal, g.gradino, o.order_code,
           (p_oggi - x.dal) as giorni
      from public.sal_records s
      join public.order_installments i on i.id = s.installment_id
      join public.orders o on o.id = s.order_id and o.deleted_at is null
      cross join lateral (select coalesce(s.maturato_il::date, s.data_emissione::date, s.created_at::date) as dal) x
      cross join lateral unnest(array[1, 7, 15, 30]) as g(gradino)
     where s.company_id = p_company
       and s.stato in ('approvato', 'firmato')
       and i.documento_fiscale_id is null and i.invoice_id is null
       and (p_oggi - x.dal) >= g.gradino
       and (p_oggi - x.dal) < g.gradino + greatest(p_finestra, 1)
  loop
    if private.automazioni_evento_emetti(p_company, 'sal_not_invoiced', r.order_id::text, 'order',
         jsonb_build_object('order_id', r.order_id, 'order_code', r.order_code, 'sal_id', r.id,
           'numero_sal', r.numero_sal, 'importo', r.importo_totale, 'stato', r.stato,
           'dal', r.dal, 'giorni', r.giorni, 'gradino', r.gradino),
         'sal|' || r.id::text || '|' || r.gradino::text) then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Costi non attribuiti: riepilogo settimanale per azienda
-- ─────────────────────────────────────────────────────────────────────────────
-- Tre conteggi, ognuno con la stessa definizione già usata a video:
--   * fatture dei fornitori ferme: arrivate da più di 7 giorni e mai registrate come costo;
--   * persone attive senza costo orario (stessa regola di personale_senza_costo);
--   * commesse aperte con movimenti di magazzino senza costo (colonna del conto economico).
-- Un evento a settimana, e solo se c'è qualcosa da sistemare.
create or replace function private.automazioni_costi_non_attribuiti_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_fatture integer; v_importo numeric; v_persone integer; v_commesse integer; v_movimenti bigint;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;

  select count(*), coalesce(sum(f.totale_documento), 0) into v_fatture, v_importo
    from public.fatture_ricevute f
   where f.company_id = p_company and f.company_cost_id is null
     and coalesce(f.stato, '') not in ('rifiutata', 'scartata', 'annullata', 'eliminata')
     and not public.e_nota_credito_ricevuta(f.tipo_documento)
     and f.data_fattura >= p_oggi - 120 and f.data_fattura <= p_oggi - 7;

  select count(*) into v_persone
    from public.hr_profili h
    left join public.employees e on e.id = h.employee_id and e.company_id = h.company_id
   where h.company_id = p_company and h.attivo
     and (e.id is null or coalesce(private.costo_orario_da_scheda(e), 0) <= 0);

  select count(*), coalesce(sum(b.movimenti_magazzino_senza_costo), 0) into v_commesse, v_movimenti
    from private.office_order_economics_base b
   where b.company_id = p_company and coalesce(b.movimenti_magazzino_senza_costo, 0) > 0;

  if v_fatture + v_persone + v_commesse = 0 then return 0; end if;
  return private.automazioni_evento_emetti(p_company, 'unassigned_costs_digest', p_company::text, 'company',
    jsonb_build_object('fatture_fornitori_ferme', v_fatture, 'fatture_fornitori_importo', v_importo,
      'persone_senza_costo_orario', v_persone,
      'commesse_con_materiali_senza_costo', v_commesse, 'movimenti_senza_costo', v_movimenti,
      'settimana', to_char(p_oggi, 'IYYY-IW')),
    'costi|' || to_char(p_oggi, 'IYYY-IW'))::integer;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Incassi scaduti (fatture native comprese), per scadenza, a gradini
-- ─────────────────────────────────────────────────────────────────────────────
-- Fonte: scadenze_saldi_operativi, la stessa vista che il motore usa già per ricontrollare
-- prima di avvisare (residuo, rate, note di credito). Il pregresso non entra: un gradino si
-- emette solo se è stato superato negli ultimi p_finestra giorni.
create or replace function private.automazioni_scaduto_clienti_giro(
  p_company uuid, p_oggi date default (now() at time zone 'Europe/Rome')::date, p_finestra integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; v_emessi integer := 0;
begin
  if not private.automazioni_azienda_ascolta(p_company) then return 0; end if;
  for r in
    select s.id, s.description, s.due_date, s.amount, s.paid_amount, s.invoice_id, s.order_id, s.contact_id,
           s.rata_numero, g.gradino, (p_oggi - s.due_date) as giorni,
           round(s.amount - coalesce(s.paid_amount, 0), 2) as residuo
      from public.scadenze_saldi_operativi s
      cross join lateral unnest(array[1, 7, 15, 30, 60]) as g(gradino)
     where s.company_id = p_company
       and s.direction = 'entrata'
       and not coalesce(s.is_previsionale, false)
       and not coalesce(s.piano_nc_da_verificare, false)
       and lower(coalesce(s.status, '')) not in ('paid', 'pagata', 'pagato', 'cancelled', 'annullata', 'annullato')
       and s.amount - coalesce(s.paid_amount, 0) > 0.01
       and s.due_date between p_oggi - 60 - greatest(p_finestra, 1) and p_oggi - 1
       and (p_oggi - s.due_date) >= g.gradino
       and (p_oggi - s.due_date) < g.gradino + greatest(p_finestra, 1)
  loop
    if private.automazioni_evento_emetti(p_company, 'receivable_overdue', r.id::text, 'scadenza',
         jsonb_build_object('scadenza_id', r.id, 'descrizione', r.description, 'due_date', r.due_date,
           'importo', r.amount, 'incassato', coalesce(r.paid_amount, 0), 'residuo', r.residuo,
           'giorni_scaduta', r.giorni, 'gradino', r.gradino, 'rata_numero', r.rata_numero,
           'invoice_id', r.invoice_id, 'order_id', r.order_id, 'contact_id', r.contact_id),
         'scaduto|' || r.due_date::text || '|' || r.gradino::text) then
      v_emessi := v_emessi + 1;
    end if;
  end loop;
  return v_emessi;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Controllo acquisti: le eccezioni operative diventano eventi
-- ─────────────────────────────────────────────────────────────────────────────
-- private.operazioni_eccezioni è già il punto unico per: fattura del fornitore che non torna
-- con bolla e ordine (tipo 'pagamento'), bolle mancanti (tipo 'ddt'), materiale a rischio per
-- la data d'uso (tipo 'cantiere'). La tabella viene riscritta dal ricalcolo ogni minuto, ma
-- operazioni_eccezione_salva aggiorna la riga solo se qualcosa cambia davvero: si emette
-- all'apertura (o riapertura), al cambio dei dati e alla chiusura.
create or replace function private.automazioni_eccezione_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_entita text := coalesce(new.commessa_id, new.company_id)::text;
  v_tipo text := case when new.commessa_id is not null then 'order' else 'company' end;
  v_dati jsonb;
  v_aperta boolean := tg_op = 'INSERT' or (old.chiusa_il is not null and new.chiusa_il is null);
begin
  v_dati := jsonb_build_object('eccezione_id', new.id, 'tipo', new.tipo, 'origine_id', new.origine_id,
    'order_id', new.commessa_id, 'titolo', new.titolo, 'scadenza', new.scadenza,
    'responsabile_id', new.responsabile, 'dati', new.dati,
    'problemi', coalesce(new.dati->'problemi', '[]'::jsonb));
  if new.chiusa_il is null and v_aperta then
    perform private.automazioni_evento_emetti(new.company_id, 'operations_exception_opened', v_entita, v_tipo,
      v_dati || jsonb_build_object('motivo', 'aperta'),
      'ecc|' || new.id::text || '|aperta|' || new.aperta_il::text);
  elsif new.chiusa_il is null and tg_op = 'UPDATE' and new.dati is distinct from old.dati then
    perform private.automazioni_evento_emetti(new.company_id, 'operations_exception_opened', v_entita, v_tipo,
      v_dati || jsonb_build_object('motivo', 'cambiata'),
      'ecc|' || new.id::text || '|dati|' || md5(new.dati::text));
  elsif tg_op = 'UPDATE' and old.chiusa_il is null and new.chiusa_il is not null then
    perform private.automazioni_evento_emetti(new.company_id, 'operations_exception_closed', v_entita, v_tipo,
      v_dati, 'ecc|' || new.id::text || '|chiusa|' || new.chiusa_il::text);
  end if;
  return new;
exception when others then
  raise log 'automazioni_eccezione_evento: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_automazioni_eccezione_evento on private.operazioni_eccezioni;
create trigger trg_automazioni_eccezione_evento
  after insert or update on private.operazioni_eccezioni
  for each row execute function private.automazioni_eccezione_evento();

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Giro unico, a rotazione fra le aziende (solo ruolo di servizio)
-- ─────────────────────────────────────────────────────────────────────────────
-- Un'azienda che fallisce non ferma le altre. Il cron NON è creato da questa bozza: dopo la
-- misura dei tempi, una volta al giorno fuori dagli orari già affollati, per esempio:
--   select cron.schedule('automazioni-economia-giro', '20 5 * * *',
--          $$ select public.automazioni_economia_giro(50) $$);
create table if not exists private.automazioni_economia_giri (
  company_id uuid primary key references public.companies(id) on delete cascade,
  ultimo_giro timestamptz not null default now(),
  ultimo_esito jsonb
);

create or replace function public.automazioni_economia_giro(p_max_aziende integer default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c record; v_esito jsonb; v_aziende integer := 0; v_eventi integer := 0; v_errori integer := 0;
begin
  for c in
    select f.company_id
      from (select distinct company_id from public.automation_flows
             where status = 'published' and deleted_at is null) f
      left join private.automazioni_economia_giri g on g.company_id = f.company_id
     order by g.ultimo_giro asc nulls first
     limit greatest(1, least(coalesce(p_max_aziende, 50), 500))
  loop
    begin
      v_esito := jsonb_build_object(
        'budget', private.automazioni_budget_giro(c.company_id),
        'sal', private.automazioni_sal_non_fatturati_giro(c.company_id),
        'costi', private.automazioni_costi_non_attribuiti_giro(c.company_id),
        'scaduto', private.automazioni_scaduto_clienti_giro(c.company_id));
      v_eventi := v_eventi + (v_esito->>'budget')::integer + (v_esito->>'sal')::integer
                + (v_esito->>'costi')::integer + (v_esito->>'scaduto')::integer;
    exception when others then
      v_esito := jsonb_build_object('errore', sqlerrm);
      v_errori := v_errori + 1;
    end;
    insert into private.automazioni_economia_giri as g (company_id, ultimo_giro, ultimo_esito)
    values (c.company_id, now(), v_esito)
    on conflict (company_id) do update set ultimo_giro = excluded.ultimo_giro, ultimo_esito = excluded.ultimo_esito;
    v_aziende := v_aziende + 1;
  end loop;
  return jsonb_build_object('aziende', v_aziende, 'eventi', v_eventi, 'errori', v_errori);
end $$;

revoke all on function private.automazioni_margine_evento() from public, anon, authenticated;
revoke all on function private.automazioni_eccezione_evento() from public, anon, authenticated;
revoke all on function private.automazioni_budget_giro(uuid, integer) from public, anon, authenticated;
revoke all on function private.automazioni_sal_non_fatturati_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function private.automazioni_costi_non_attribuiti_giro(uuid, date) from public, anon, authenticated;
revoke all on function private.automazioni_scaduto_clienti_giro(uuid, date, integer) from public, anon, authenticated;
revoke all on function public.automazioni_economia_giro(integer) from public, anon, authenticated;
grant execute on function public.automazioni_economia_giro(integer) to service_role;

commit;
