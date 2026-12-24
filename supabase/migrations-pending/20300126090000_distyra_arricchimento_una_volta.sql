-- Distyra: ogni movimento si arricchisce una volta sola, e si sa quanto si consuma.
--
-- Perché. Lo scarico dei movimenti chiedeva l'arricchimento (o lo lasciava decidere al portale) e
-- Distyra conta ogni riga restituita, anche quelle già arricchite: a dicembre 2026 i giri automatici
-- hanno riletto 5.049 righe per 159 movimenti nuovi. Ora `bank-distyra` scarica sempre con
-- enrich=false e manda a POST /v1/enrich/batch solo i movimenti che non hanno mai avuto un esito.
--
-- PRIMA DI APPLICARE: aggiornare il numero della rettifica in fondo con il consumo del mese letto nel
-- portale Distyra in quel momento. ORDINE: prima questa migrazione, poi il deploy di `bank-distyra`.
set local lock_timeout = '3s';

-- 1. Il registro di ogni sincronizzazione: scaricati, nuovi, arricchiti. NULL = giro precedente a oggi.
alter table public.bank_sync_logs
  add column if not exists movimenti_scaricati integer,
  add column if not exists movimenti_nuovi integer,
  add column if not exists movimenti_arricchiti integer;
comment on column public.bank_sync_logs.movimenti_scaricati is
  'Righe restituite da Distyra, comprese quelle già presenti e quelle dei conti esclusi.';

-- 2. I lotti mandati ad arricchire. È insieme la chiave anti-ripetizione, il registro dei tentativi
--    e il contatore del mese: `id` è l'Idempotency-Key, `richiesta` il corpo da rimandare identico.
create table if not exists public.distyra_arricchimenti (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  connection_id uuid references public.bank_connections(id) on delete set null,
  sync_log_id uuid references public.bank_sync_logs(id) on delete set null,
  transaction_ids uuid[] not null default '{}',
  richiesta jsonb,
  stato text not null default 'inviato' check (stato in ('inviato','riuscito','fallito','rifiutato','rettifica')),
  -- Quante chiamate scala Distyra: ogni voce del lotto conta, anche se l'esito è un errore.
  conteggiati integer not null default 0 check (conteggiati >= 0),
  arricchiti integer not null default 0,
  errore text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint distyra_arricchimenti_azienda check (company_id is not null or stato = 'rettifica')
);
create index if not exists distyra_arricchimenti_connessione on public.distyra_arricchimenti(connection_id, created_at);
create index if not exists distyra_arricchimenti_mese on public.distyra_arricchimenti(created_at);
alter table public.distyra_arricchimenti enable row level security;
revoke all on public.distyra_arricchimenti from public, anon, authenticated;
grant select, insert, update, delete on public.distyra_arricchimenti to service_role;

-- 3. Il consumo del mese (UTC) su tutte le aziende: la quota gratuita di Distyra è una sola.
create or replace function public.distyra_consumo_mese() returns integer
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(conteggiati), 0)::integer from public.distyra_arricchimenti
   where created_at >= (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC')
$$;

-- 4. Prepara il prossimo lotto. Non supera mai p_quota: oltre, Distyra scalerebbe il saldo prepagato.
create or replace function public.distyra_arricchimento_prepara(
  p_company uuid, p_connection uuid, p_log uuid, p_dal date, p_quota integer, p_massimo integer default 50)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_usati integer;
  v_lotto public.distyra_arricchimenti;
  v_ids uuid[];
  v_voci jsonb;
begin
  -- Un lotto alla volta in tutta la piattaforma: due banche insieme non sforano la quota.
  perform pg_advisory_xact_lock(hashtextextended('distyra_arricchimenti', 0));

  -- Distyra ricorda una chiave per 24 ore: oltre, rimandarla sarebbe una nuova chiamata.
  update public.distyra_arricchimenti
     set stato = 'fallito', errore = 'Esito mai ricevuto', richiesta = null, completed_at = now()
   where company_id = p_company and connection_id = p_connection and stato = 'inviato'
     and created_at <= now() - interval '23 hours';

  -- Un lotto rimasto senza risposta si rimanda identico: stessa chiave, stesso corpo, nessun nuovo consumo.
  select * into v_lotto from public.distyra_arricchimenti
   where company_id = p_company and connection_id = p_connection and stato = 'inviato'
   order by created_at limit 1;
  v_usati := public.distyra_consumo_mese();
  if v_lotto.id is not null then
    return jsonb_build_object('id', v_lotto.id, 'richiesta', v_lotto.richiesta,
      'quanti', cardinality(v_lotto.transaction_ids), 'usati', v_usati);
  end if;
  if v_usati >= p_quota then return jsonb_build_object('id', null, 'usati', v_usati, 'motivo', 'quota'); end if;

  select array_agg(x.id order by x.booking_date desc, x.id), jsonb_agg(x.voce order by x.booking_date desc, x.id)
    into v_ids, v_voci
    from (
      select t.id, t.booking_date, jsonb_strip_nulls(jsonb_build_object(
               'descriptor', left(btrim(t.metadata->>'descriptor'), 1024),
               'amount', t.amount,
               'currency', case when t.currency ~ '^[A-Z]{3}$' then t.currency end,
               'mcc', case when t.metadata->>'mcc' ~ '^[0-9]{4}$' then t.metadata->>'mcc' end,
               'country_hint', case when t.metadata->>'country_hint' ~ '^[A-Z]{2}$' then t.metadata->>'country_hint' end,
               'bank_code_description', left(nullif(btrim(t.metadata->>'bank_code_description'), ''), 256))) as voce
        from public.bank_transactions t
        join public.bank_accounts a on a.id = t.account_id and a.company_id = t.company_id
       where t.company_id = p_company and a.connection_id = p_connection and a.is_active
         and t.status = 'booked' and t.booking_date >= p_dal
         and t.metadata->'enrichment' is null
         and nullif(btrim(t.metadata->>'descriptor'), '') is not null
         -- Un movimento senza esito si riprova una volta sola, e non prima di un giorno.
         and not exists (
           select 1 from public.distyra_arricchimenti l
            where l.company_id = p_company and l.stato in ('riuscito', 'fallito') and t.id = any(l.transaction_ids)
           having max(l.created_at) > now() - interval '24 hours' or count(*) >= 2)
       order by t.booking_date desc, t.id
       limit least(greatest(p_massimo, 1), 100, p_quota - v_usati)
    ) x;
  if v_ids is null then return jsonb_build_object('id', null, 'usati', v_usati, 'motivo', 'niente'); end if;

  -- Il consumo si segna PRIMA della chiamata: se la risposta si perde, il conto resta prudente.
  insert into public.distyra_arricchimenti(company_id, connection_id, sync_log_id, transaction_ids, richiesta, conteggiati)
  values (p_company, p_connection, p_log, v_ids, jsonb_build_object('items', v_voci), cardinality(v_ids))
  returning * into v_lotto;
  return jsonb_build_object('id', v_lotto.id, 'richiesta', v_lotto.richiesta,
    'quanti', cardinality(v_ids), 'usati', v_usati + cardinality(v_ids));
end $$;

-- 5. Chiude il lotto e scrive gli esiti, tutto o niente. Tocca solo metadata.enrichment.
create or replace function public.distyra_arricchimento_chiudi(
  p_company uuid, p_id uuid, p_stato text, p_risultati jsonb default null, p_errore text default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_lotto public.distyra_arricchimenti; v_arricchiti integer := 0;
begin
  if p_stato not in ('riuscito', 'fallito', 'rifiutato') then raise exception 'Stato non valido'; end if;
  select * into v_lotto from public.distyra_arricchimenti
   where id = p_id and company_id = p_company and stato = 'inviato' for update;
  if not found then return 0; end if;
  if p_stato = 'riuscito' then
    if jsonb_typeof(p_risultati) is distinct from 'array'
       or jsonb_array_length(p_risultati) <> cardinality(v_lotto.transaction_ids) then
      raise exception 'Esiti non corrispondenti al lotto';
    end if;
    update public.bank_transactions t
       set metadata = (t.metadata - array['enrichment_error','enrichment_pending','enrichment_skipped','enrichment_skipped_reason'])
                      || jsonb_build_object('enrichment', r.esito)
      from jsonb_array_elements(p_risultati) with ordinality r(esito, posto)
     where t.company_id = p_company and t.id = v_lotto.transaction_ids[r.posto]
       and jsonb_typeof(r.esito->'merchant') = 'object'
       and r.esito#>>'{resolution,retryable}' is distinct from 'true';
    get diagnostics v_arricchiti = row_count;
  end if;
  update public.distyra_arricchimenti
     set stato = p_stato, arricchiti = v_arricchiti, errore = left(p_errore, 300), richiesta = null, completed_at = now(),
         -- Un rifiuto (credito, permessi, troppe richieste) non è una chiamata: non consuma e non è un tentativo.
         conteggiati = case when p_stato = 'rifiutato' then 0 else conteggiati end
   where id = p_id;
  return v_arricchiti;
end $$;

revoke all on function public.distyra_consumo_mese() from public, anon, authenticated;
revoke all on function public.distyra_arricchimento_prepara(uuid,uuid,uuid,date,integer,integer) from public, anon, authenticated;
revoke all on function public.distyra_arricchimento_chiudi(uuid,uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.distyra_consumo_mese() to service_role;
grant execute on function public.distyra_arricchimento_prepara(uuid,uuid,uuid,date,integer,integer) to service_role;
grant execute on function public.distyra_arricchimento_chiudi(uuid,uuid,text,jsonb,text) to service_role;

-- 6. Quello che dicembre ha già consumato prima di questo registro (portale Distyra, 24/12/2026).
insert into public.distyra_arricchimenti(stato, conteggiati, errore, completed_at)
select 'rettifica', 8081, 'Consumo di dicembre letto nel portale prima del registro', now()
 where now() < timestamptz '2027-01-01 00:00:00+00'
   and not exists (select 1 from public.distyra_arricchimenti where stato = 'rettifica');
