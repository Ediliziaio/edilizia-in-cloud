-- ============================================================================
-- Dalla distinta della banca, le sue Ri.Ba. chiuse in un comando (30/11/2026)
-- ----------------------------------------------------------------------------
-- I due atti mancavano insieme. In Tesoreria «Segna pagate le passate» marcava
-- le rate ma non toccava il movimento bancario; la riconciliazione bancaria non
-- sapeva che una distinta corrisponde a N Ri.Ba. e le proponeva una per una.
-- Risultato su Impresa Vulcano: 4 distinte per 386.663,68 € ferme in `pending`,
-- e 103 fatture segnate pagate senza nessun pagamento registrato.
--
-- Qui si parte dal movimento: `distinta_proposta` dice quali rate la banca ha
-- ritirato con quella distinta e quanto fanno, `distinta_abbina` le chiude e
-- abbina il movimento in un comando, `distinta_disfa` rimette tutto come era.
--
-- LA SOMMA ESATTA È L'UNICA PROVA SICURA. Il comando chiede che le rate scelte
-- facciano, al centesimo, quello che resta da abbinare sul movimento: una
-- distinta di 94.198,27 € e rate per 86.655,71 € vogliono dire che qualcosa
-- manca, e indovinare quale sarebbe peggio di non fare niente. Quando non
-- coincide si propone e si lascia scegliere: la persona toglie o aggiunge righe
-- finché la somma torna, e il comando si accende. Non si chiude mai da sé.
--
-- Il pagamento deve risultare REGISTRATO, non solo «segnato pagato»: su questo
-- progetto segnare pagato senza registrare è il difetto che ha prodotto le 103
-- fatture di Vulcano. Per questo non si scrive niente a mano, si passa da
-- `riconcilia_movimento_su_documenti`, la stessa strada della riconciliazione:
--   · rata ancora attesa → riga `rata_fornitore`: registra la quota in banca,
--     segna pagata la rata e, se era l'ultima, la fattura e il costo;
--   · rata già segnata pagata → riga `prova_ricevuta` sulla sua fattura: il
--     movimento ne è la prova, e la fattura non cambia (sarebbe già pagata).
--     Più rate pagate della stessa fattura nella stessa distinta fanno una
--     riga sola, perché la prova è una per fattura e per movimento.
-- Così la via di ritorno c'è già: `scollega_riga_ripartita` riapre la rata e
-- togle la prova, e `distinta_disfa` la chiama su tutte le righe del movimento.
-- ============================================================================

-- Che cosa la banca ha ritirato con questa distinta, e che cosa risulta a noi.
-- Una chiamata sola: la testata serve accanto all'elenco, non dopo.
create or replace function public.distinta_proposta(p_movimento uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  t public.bank_transactions;
  v_strumento text;
  v_residuo numeric;
  v_altri int;
  v_rate jsonb;
begin
  select * into t from public.bank_transactions where id = p_movimento;
  if not found then
    raise exception 'Movimento bancario non trovato' using errcode = 'P0002';
  end if;
  if not (public.ai_is_service_role()
       or public.has_role(auth.uid(), 'super_admin'::public.app_role)
       or public.puo_vedere_costi(t.company_id)) then
    raise exception 'Non hai il permesso di vedere i costi di questa azienda.' using errcode = '42501';
  end if;

  select a.strumento, a.movimenti - 1 into v_strumento, v_altri
  from private.distinte_addebiti(t.company_id) a
  where a.strumento = case
          when t.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%' then 'riba'
          when t.description ilike '%SDD%' then 'rid' end
    and a.data_addebito = t.booking_date;
  if v_strumento is null then
    return jsonb_build_object('strumento', null);
  end if;

  -- Quello che resta da abbinare, non l'intero addebito: una distinta con una
  -- quota già abbinata si chiude sul resto.
  v_residuo := round(abs(t.amount) - coalesce((
    select sum(x.matched_amount) from public.bank_reconciliations x
    where x.transaction_id = t.id and x.unmatched_at is null and x.ripartita), 0), 2);

  select jsonb_agg(x.riga order by x.scadenza, x.fornitore, x.numero_rata) into v_rate
  from (
    select jsonb_build_object(
             'rata_id', r.id, 'fornitore', coalesce(s.name, f.cedente_ragione_sociale),
             'numero_fattura', f.numero_fattura, 'numero_rata', r.numero,
             'scadenza', r.scadenza, 'importo', round(r.importo, 2), 'stato', r.stato,
             'importo_proposto', case q.via when 'pagamento' then res.residuo
                                            when 'prova' then round(r.importo, 2) end,
             'via', q.via, 'motivo', q.motivo,
             'fattura_ricevuta_id', r.fattura_ricevuta_id) as riga,
           r.scadenza, coalesce(s.name, f.cedente_ragione_sociale) as fornitore, r.numero as numero_rata
    from private.distinte_rate(t.company_id) d
    join public.rate_fornitori r on r.id = d.rata_id and r.company_id = t.company_id
    left join public.company_costs c on c.id = r.company_cost_id and c.company_id = t.company_id
    left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = t.company_id
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = t.company_id
    cross join lateral (select private.fornitore_residuo_rata(r) as residuo) res
    cross join lateral (
      select case
               when r.stato = 'pagata' then
                 case when r.fattura_ricevuta_id is not null then 'prova' end
               when r.stato in ('da_bloccare', 'richiamata') then null
               when c.id is null then null
               when coalesce(c.is_paid, false) or c.annullato_il is not null then null
               when exists (select 1 from public.scadenze x
                             where x.company_id = t.company_id and x.cost_id = r.company_cost_id
                               and x.direction = 'uscita' and x.status in ('da_pagare', 'parziale')
                               and not coalesce(x.is_previsionale, false)) then null
               when res.residuo is null or res.residuo <= 0 then null
               else 'pagamento'
             end as via,
             case
               when r.stato = 'pagata' and r.fattura_ricevuta_id is not null
                 then 'Già segnata pagata: il movimento ne è la prova'
               when r.stato = 'pagata' then 'Già segnata pagata, e senza fattura: non si può collegare'
               when r.stato in ('da_bloccare', 'richiamata') then 'Segnata ' || r.stato
               when r.stato = 'insoluta' then 'Segnata insoluta: se la banca l''ha addebitata, non lo era'
               when c.id is null then 'Rata senza costo collegato'
               when c.annullato_il is not null then 'Il costo è annullato'
               when coalesce(c.is_paid, false) then 'Il costo risulta già pagato'
               when exists (select 1 from public.scadenze x
                             where x.company_id = t.company_id and x.cost_id = r.company_cost_id
                               and x.direction = 'uscita' and x.status in ('da_pagare', 'parziale')
                               and not coalesce(x.is_previsionale, false))
                 then 'C''è una scadenza aperta: il pagamento va registrato da lì'
               when res.residuo is null or res.residuo <= 0 then 'Niente da pagare: già coperta'
             end as motivo
    ) q
    where d.riga = 'distinta' and d.strumento = v_strumento and d.data_addebito = t.booking_date
  ) x;

  return jsonb_build_object(
    'strumento', v_strumento,
    'data', t.booking_date,
    'importo_banca', round(abs(t.amount), 2),
    'residuo', v_residuo,
    'riconciliato', coalesce(t.reconciliation_status, '') = 'reconciled',
    -- Due addebiti dello stesso strumento nello stesso giorno: le rate proposte
    -- sono di tutti e due, e va scelto a mano chi appartiene a questo.
    'altri_addebiti_quel_giorno', coalesce(v_altri, 0),
    'rate', coalesce(v_rate, '[]'::jsonb));
end
$$;

revoke all on function public.distinta_proposta(uuid) from public, anon;
grant execute on function public.distinta_proposta(uuid) to authenticated, service_role;

comment on function public.distinta_proposta(uuid) is
  'Le rate Ri.Ba./RID che la banca ha ritirato con questo movimento, con quello che resta da abbinare e, per ognuna, se si può chiudere (via) o perché no (motivo).';

create or replace function public.distinta_abbina(p_movimento uuid, p_rate uuid[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  p jsonb;
  v_scelte uuid[];
  v_somma numeric;
  v_righe jsonb;
  v_quante int;
  v_esito jsonb;
begin
  if p_rate is null or cardinality(p_rate) = 0 then
    raise exception 'Scegli almeno una rata.' using errcode = '22023';
  end if;
  v_scelte := array(select distinct x from unnest(p_rate) x where x is not null);

  p := public.distinta_proposta(p_movimento);
  if p->>'strumento' is null then
    raise exception 'Questo movimento non è una distinta Ri.Ba. né un addebito RID.' using errcode = '22023';
  end if;

  -- Si chiudono solo rate che la banca ha ritirato con QUESTO movimento: un id
  -- qualunque passato dal client non diventa un pagamento.
  if exists (
    select 1 from unnest(v_scelte) s
    where not exists (select 1 from jsonb_array_elements(p->'rate') r
                       where (r->>'rata_id')::uuid = s and r->>'via' is not null)) then
    raise exception 'Una delle rate scelte non appartiene a questa distinta, o adesso non si può chiudere.'
      using errcode = '22023';
  end if;

  select sum((r->>'importo_proposto')::numeric) into v_somma
  from jsonb_array_elements(p->'rate') r
  where (r->>'rata_id')::uuid = any(v_scelte);

  -- La prova: al centesimo. Tutto il resto è un'ipotesi, e un'ipotesi non chiude
  -- un pagamento.
  if round(v_somma, 2) is distinct from (p->>'residuo')::numeric then
    raise exception 'Le rate scelte fanno % € e sul movimento restano % €: la somma deve coincidere al centesimo.',
      round(v_somma, 2), p->>'residuo' using errcode = '22023';
  end if;

  with scelte as (
    select (r->>'rata_id')::uuid as rata, r->>'via' as via,
           (r->>'importo_proposto')::numeric as importo,
           (r->>'fattura_ricevuta_id')::uuid as fattura
    from jsonb_array_elements(p->'rate') r
    where (r->>'rata_id')::uuid = any(v_scelte)
  ), righe as (
    select jsonb_build_object('tipo', 'rata_fornitore', 'id', s.rata, 'importo', s.importo) as riga
    from scelte s where s.via = 'pagamento'
    union all
    -- Una prova per fattura e per movimento: due rate pagate della stessa
    -- fattura in questa distinta fanno una riga, con la somma.
    select jsonb_build_object('tipo', 'prova_ricevuta', 'id', s.fattura,
                              'importo', round(sum(s.importo), 2))
    from scelte s where s.via = 'prova' group by s.fattura
  )
  select jsonb_agg(r.riga), count(*)::int into v_righe, v_quante from righe r;

  if v_quante > 100 then
    raise exception 'Troppe righe in una volta (%): chiudine una parte, poi il resto.', v_quante
      using errcode = '22023';
  end if;

  v_esito := public.riconcilia_movimento_su_documenti(
    p_movimento, v_righe,
    'Distinta ' || upper(p->>'strumento') || ' del ' || to_char((p->>'data')::date, 'DD/MM/YYYY'));

  return jsonb_build_object(
    'rate', cardinality(v_scelte), 'righe', v_quante,
    'importo', round(v_somma, 2), 'resto', v_esito->'resto');
end
$$;

revoke all on function public.distinta_abbina(uuid, uuid[]) from public, anon;
grant execute on function public.distinta_abbina(uuid, uuid[]) to authenticated, service_role;

comment on function public.distinta_abbina(uuid, uuid[]) is
  'Chiude le rate scelte di una distinta Ri.Ba./RID e abbina il movimento, in un comando. Pretende che le rate facciano al centesimo quello che resta sul movimento, e passa da riconcilia_movimento_su_documenti perché il pagamento risulti registrato e non solo segnato.';

-- La via di ritorno. Scollega ogni riga che sta su questo movimento: le rate
-- tornano da pagare (o allo stato che avevano), le prove spariscono e il
-- movimento torna da abbinare. Chi e quando resta su `bank_reconciliations`,
-- che non si cancella: le righe restano con `unmatched_at` e il motivo.
create or replace function public.distinta_disfa(p_movimento uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
  v_quante int := 0;
begin
  if not exists (select 1 from public.bank_transactions where id = p_movimento) then
    raise exception 'Movimento bancario non trovato' using errcode = 'P0002';
  end if;
  for v_id in
    select x.id from public.bank_reconciliations x
    where x.transaction_id = p_movimento and x.unmatched_at is null and x.ripartita
    order by x.matched_at desc, x.id
  loop
    -- Il controllo dei permessi e la riapertura della rata stanno lì dentro.
    perform public.scollega_riga_ripartita(v_id);
    v_quante := v_quante + 1;
  end loop;
  return jsonb_build_object('righe', v_quante);
end
$$;

revoke all on function public.distinta_disfa(uuid) from public, anon;
grant execute on function public.distinta_disfa(uuid) to authenticated, service_role;

comment on function public.distinta_disfa(uuid) is
  'Disfà l''abbinamento di una distinta: scollega tutte le righe del movimento, riapre le rate e toglie le prove. Le righe scollegate restano in bank_reconciliations con unmatched_at.';

notify pgrst, 'reload schema';
