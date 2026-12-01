-- ============================================================================
-- La quadratura anche sui RID, e l'assegnazione in un posto solo (30/11/2026)
-- ----------------------------------------------------------------------------
-- Un RID ha la stessa natura di una Ri.Ba.: lo addebita la banca da sola, non
-- lo paga nessuno. Finché la quadratura guardava solo `metodo = 'riba'`, i RID
-- restavano fuori dal confronto: su Impresa Vulcano 203.837,56 € aperti e 19
-- addebiti SDD in banca non abbinati per 11.052,45 €, invisibili.
--
-- Due strumenti, due righe: un RID e una Ri.Ba. non si sommano mai nella stessa
-- riga, perché uno scarto che mescola i due non dice dove guardare.
--
-- Il raggruppamento passa dal singolo movimento al GIORNO di addebito. Per le
-- Ri.Ba. non cambia niente (una distinta per giorno), ma i RID sono tanti e
-- piccoli: in un giorno la banca ne addebita quattro, da mandati diversi.
-- Prima, con l'assegnazione «la prima distinta della finestra», tutte le rate
-- di quel giorno finivano addosso al primo movimento e gli altri tre
-- risultavano a zero: tre scarti inventati. Sommando per giorno, il confronto
-- è quello vero: quanto ha preso la banca quel giorno, quanto risulta a noi.
--
-- L'assegnazione (quale rata appartiene a quale addebito) viveva dentro
-- `riba_quadratura_distinte`. Adesso sta in `private.distinte_rate`, perché la
-- usa anche chi chiude le rate di una distinta: due copie della stessa finestra
-- di sette giorni si sarebbero scostate alla prima correzione.
--
-- Una differenza voluta rispetto a prima: senza nessun addebito di quello
-- strumento in banca, una rata già scaduta esce in `senza_distinta` e non in
-- `futura`. «Futura» vuol dire «l'addebito non è ancora arrivato»; una rata di
-- aprile non è futura solo perché la banca non copre quel periodo.
-- ============================================================================

-- Gli addebiti della banca, per strumento e per giorno. `movimento_id` c'è solo
-- quando quel giorno il movimento è uno: con due addebiti nello stesso giorno
-- non si può dire da quale partire per chiudere le rate.
create or replace function private.distinte_addebiti(p_company_id uuid)
returns table(
  strumento      text,
  data_addebito  date,
  importo_banca  numeric,
  movimenti      integer,
  movimento_id   uuid,
  riconciliati   boolean
)
language sql
stable
set search_path to ''
as $$
  with mov as (
    select case
             when b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%' then 'riba'
             -- La banca scrive «SDD Core», «SDD B2B» o «ADDEBITO SDD»: è il RID.
             when b.description ilike '%SDD%' then 'rid'
           end as strumento,
           b.id, b.booking_date, abs(b.amount) as importo,
           coalesce(b.reconciliation_status, '') = 'reconciled' as riconciliata
    from public.bank_transactions b
    where b.company_id = p_company_id and b.amount < 0
      and (b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
        or b.description ilike '%SDD%')
  )
  select m.strumento, m.booking_date, sum(m.importo), count(*)::int,
         case when count(*) = 1 then (array_agg(m.id))[1] end,
         bool_and(m.riconciliata)
  from mov m
  where m.strumento is not null and m.booking_date is not null
  group by m.strumento, m.booking_date;
$$;

revoke all on function private.distinte_addebiti(uuid) from public, anon, authenticated, service_role;

-- Ogni rata Ri.Ba./RID accanto al giorno in cui la banca l'ha ritirata. Una
-- rata appartiene all'addebito che la ritira entro sette giorni dalla scadenza:
-- la banca addebita il giorno stesso o il primo utile (le Ri.Ba. del 31/10 sono
-- state ritirate il 2 novembre). La data di una rata è la sua scadenza; per
-- quelle senza scadenza ma segnate pagate vale il giorno del pagamento,
-- altrimenti sparirebbero dal confronto.
create or replace function private.distinte_rate(p_company_id uuid)
returns table(
  strumento     text,
  rata_id       uuid,
  importo       numeric,
  data          date,
  riga          text,
  data_addebito date
)
language sql
stable
set search_path to ''
as $$
  with addebiti as (
    select * from private.distinte_addebiti(p_company_id)
  ), ultimo as (
    select a.strumento, max(a.data_addebito) as ultima from addebiti a group by 1
  ), nostre as (
    select r.metodo as strumento, r.id, r.importo, coalesce(r.scadenza, r.pagata_il) as data
    from public.rate_fornitori r
    where r.company_id = p_company_id and r.metodo in ('riba', 'rid') and r.stato <> 'stornata'
  )
  select n.strumento, n.id, n.importo, n.data,
         case when g.data_addebito is not null then 'distinta'
              when n.data is null then 'senza_data'
              when n.data > coalesce(u.ultima, (now() at time zone 'Europe/Rome')::date) then 'futura'
              -- Scaduta e mai ritirata, o periodo che la banca non copre: è qui
              -- che si legge l'arretrato.
              else 'senza_distinta' end,
         g.data_addebito
  from nostre n
  left join ultimo u on u.strumento = n.strumento
  left join lateral (
    select a.data_addebito
    from addebiti a
    where a.strumento = n.strumento and n.data is not null
      and a.data_addebito between n.data and n.data + 7
    order by a.data_addebito
    limit 1
  ) g on true;
$$;

revoke all on function private.distinte_rate(uuid) from public, anon, authenticated, service_role;

-- La colonna `strumento` è nuova: il tipo di ritorno cambia e va ricreata.
drop function if exists public.riba_quadratura_distinte(uuid);

create or replace function public.riba_quadratura_distinte(p_company_id uuid)
returns table(
  riga            text,
  strumento       text,
  data_distinta   date,
  movimento_id    uuid,
  importo_banca   numeric,
  riconciliata    boolean,
  riba_nostre     integer,
  importo_nostro  numeric,
  scarto          numeric,
  scarto_pct      numeric
)
language sql
stable
security definer
set search_path to ''
as $$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), addebiti as (
    select a.* from private.distinte_addebiti(p_company_id) a cross join permesso where permesso.puo
  ), rate as (
    select r.* from private.distinte_rate(p_company_id) r cross join permesso where permesso.puo
  ), per_gruppo as (
    select r.strumento, r.data_addebito, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga = 'distinta' group by 1, 2
  ), resto as (
    select r.strumento, r.riga, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga <> 'distinta' group by 1, 2
  )
  select 'distinta', a.strumento, a.data_addebito, a.movimento_id, a.importo_banca, a.riconciliati,
         coalesce(g.quante, 0), coalesce(g.importo, 0),
         round(coalesce(g.importo, 0) - a.importo_banca, 2),
         case when a.importo_banca > 0
              then round((coalesce(g.importo, 0) - a.importo_banca) / a.importo_banca * 100, 1) end
  from addebiti a
  left join per_gruppo g on g.strumento = a.strumento and g.data_addebito = a.data_addebito
  union all
  select r.riga, r.strumento, null::date, null::uuid, null::numeric, null::boolean,
         r.quante, r.importo, null::numeric, null::numeric
  from resto r
  order by 2, 1, 3;
$$;

revoke all on function public.riba_quadratura_distinte(uuid) from public, anon;
grant execute on function public.riba_quadratura_distinte(uuid) to authenticated, service_role;

comment on function public.riba_quadratura_distinte(uuid) is
  'Ogni giorno in cui la banca ha addebitato Ri.Ba. o RID accanto alle rate che risultano per quella scadenza, con lo scarto. Una riga per strumento: Ri.Ba. e RID non si sommano. Una rata appartiene all''addebito che la ritira entro una settimana dalla scadenza; il resto esce in tre righe a sé per strumento: futura, senza_distinta (l''arretrato) e senza_data.';

create or replace function public.scadenzario_quadratura(p_company_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), non_registrate as (
    select count(*)::int n, coalesce(sum(coalesce(f.netto_a_pagare, f.totale_documento)), 0) tot
    from public.fatture_ricevute f cross join permesso
    where permesso.puo and f.company_id = p_company_id and f.company_cost_id is null
      and coalesce(f.tipo_documento,'') not in ('TD04','TD08','passive_credit_note')
      and not public.e_autofattura_ricevuta(f.tipo_documento)
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
      and coalesce(f.netto_a_pagare, f.totale_documento, 0) > 0
  ), senza_data as (
    select count(*)::int n, coalesce(sum(r.importo), 0) tot
    from public.rate_fornitori r cross join permesso
    where permesso.puo and r.company_id = p_company_id and r.scadenza is null
      and r.stato in ('da_pagare','avvisata','insoluta')
  ), note as (
    select count(*)::int n, coalesce(sum(abs(f.totale_documento)), 0) tot
    from public.fatture_ricevute f cross join permesso
    where permesso.puo and f.company_id = p_company_id and f.company_cost_id is null
      and coalesce(f.tipo_documento,'') in ('TD04','TD08','passive_credit_note')
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
      and not exists (select 1 from public.note_credito_storni s where s.nota_id = f.id)
  ), addebiti as (
    -- Le distinte Ri.Ba. e gli addebiti RID che nessuno ha abbinato, contati a
    -- parte: si chiudono in due posti diversi e con due gesti diversi.
    select a.strumento, count(*)::int n, coalesce(sum(a.importo_banca), 0) tot
    from private.distinte_addebiti(p_company_id) a cross join permesso
    where permesso.puo and not a.riconciliati
    group by a.strumento
  ), scarti as (
    select count(*)::int n, coalesce(max(abs(q.scarto)), 0) massimo
    from public.riba_quadratura_distinte(p_company_id) q
    where q.riga = 'distinta' and abs(coalesce(q.scarto, 0)) > 1
  ), uscite as (
    select count(*)::int n, coalesce(sum(abs(b.amount)), 0) tot
    from public.bank_transactions b cross join permesso
    where permesso.puo and b.company_id = p_company_id and b.amount < 0
      and coalesce(b.reconciliation_status,'') = 'pending'
  )
  select jsonb_build_object(
    'fatture_non_registrate', jsonb_build_object('quante', n.n, 'importo', n.tot),
    'rate_senza_data',        jsonb_build_object('quante', s.n, 'importo', s.tot),
    'note_credito_scollegate',jsonb_build_object('quante', c.n, 'importo', c.tot),
    'distinte_non_riconciliate', jsonb_build_object(
      'quante', coalesce((select a.n from addebiti a where a.strumento = 'riba'), 0),
      'importo', coalesce((select a.tot from addebiti a where a.strumento = 'riba'), 0)),
    'rid_non_abbinati', jsonb_build_object(
      'quante', coalesce((select a.n from addebiti a where a.strumento = 'rid'), 0),
      'importo', coalesce((select a.tot from addebiti a where a.strumento = 'rid'), 0)),
    'distinte_con_scarto',    jsonb_build_object('quante', x.n, 'scarto_massimo', x.massimo),
    'uscite_banca_non_abbinate', jsonb_build_object('quante', u.n, 'importo', u.tot)
  )
  from non_registrate n, senza_data s, note c, scarti x, uscite u;
$$;

revoke all on function public.scadenzario_quadratura(uuid) from public, anon;
grant execute on function public.scadenzario_quadratura(uuid) to authenticated, service_role;

comment on function public.scadenzario_quadratura(uuid) is
  'I sette numeri che dicono se lo scadenzario è completo: fatture ricevute non registrate, rate senza scadenza, note di credito non collegate, distinte Ri.Ba. non abbinate, addebiti RID non abbinati, addebiti (Ri.Ba. o RID) con uno scarto, uscite bancarie non abbinate. Tutti a zero = i conti tornano.';

notify pgrst, 'reload schema';
