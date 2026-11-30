-- ============================================================================
-- Un RID non è una distinta: si accoppia per importo, uno a uno (30/11/2026)
-- ----------------------------------------------------------------------------
-- `20290707810000` ha messo i RID nella quadratura confrontando, giorno per
-- giorno, quello che la banca ha addebitato con TUTTE le rate RID scadute nella
-- settimana prima. Era sbagliato, e la sessione dell'avviso del mattino l'ha
-- visto subito: su Impresa Vulcano dodici righe RID sopra le soglie, con scarti
-- del +163%, +484%, +5935%. Il 5 ottobre la banca ha addebitato 76,25 € e la
-- quadratura ci metteva accanto 4.601,66 € di rate.
--
-- IL MOTIVO. Una distinta Ri.Ba. è un BLOCCO: la banca ritira in un colpo tutte
-- le Ri.Ba. di quella scadenza, e confrontare il totale del giorno è giusto. Un
-- RID non è un blocco: è un mandato, un addebito, una bolletta. La banca ne
-- addebita quattro in un giorno, da quattro fornitori diversi. Sommarli e
-- confrontarli con le rate della settimana mette insieme cose che non si
-- parlano, e produce percentuali inventate — che è peggio di non dire niente,
-- perché una spia che suona sempre non la guarda più nessuno.
--
-- LA CORREZIONE. Per i RID si accoppia un addebito a UNA rata, per importo
-- esatto, dentro la stessa finestra di sette giorni. Sui dati di Vulcano
-- l'accoppiamento è senza ambiguità: su cinquanta addebiti, le rate con lo
-- stesso importo nella finestra sono sempre zero o una, mai due. Gli zeri sono
-- veri e sono quello che si deve vedere: Stellantis 347,86 € ogni mese, Pillar
-- 462,38 €, le utenze «…/PA» — addebiti che la banca fa e che in piattaforma
-- non hanno nessuna rata.
--
-- LA REGOLA È L'UNIVOCITÀ, DA ENTRAMBI I LATI. Un addebito e una rata si
-- accoppiano solo se, dentro la finestra, quell'addebito ha una sola rata di
-- quell'importo E quella rata ha un solo addebito di quell'importo. Se da una
-- parte o dall'altra ce ne sono due, non si accoppia niente: restano tutti
-- «non accoppiati» e lo si va a vedere. Dichiarare un buco che non c'è si
-- corregge guardando; dichiarare un pagamento che non c'è stato no.
--
-- Allineare per ordine di data (il primo addebito da 97,60 € con la prima rata
-- da 97,60 €) sembrava più semplice e NON funziona: il leasing I.V.N.G. ha
-- undici rate da 97,60 € da febbraio e la banca è collegata da agosto, quindi
-- il primo addebito è il settimo della serie. Ordinando, nessuna delle quattro
-- coppie vere si formava. Con l'univocità si formano tutte: le rate da febbraio
-- a luglio restano in «senza_distinta», che è la verità — la banca non copre
-- quel periodo.
--
-- Di buono: un RID accoppiato ha lo scarto a zero, quindi il comando che chiude
-- le rate (`distinta_abbina`) si accende subito su una trentina di addebiti di
-- Vulcano, uno alla volta, come la banca li ha fatti.
-- ============================================================================

-- La chiave di confronto, nuova: per le Ri.Ba. è il giorno (il blocco), per i
-- RID il singolo movimento. Il tipo di ritorno cambia: le funzioni si rifanno.
drop function if exists private.distinte_rate(uuid);
drop function if exists private.distinte_addebiti(uuid);

create or replace function private.distinte_addebiti(p_company_id uuid)
returns table(
  chiave         text,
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
    where b.company_id = p_company_id and b.amount < 0 and b.booking_date is not null
      and (b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
        or b.description ilike '%SDD%')
  )
  -- Le Ri.Ba.: un blocco per giorno. `movimento_id` c'è solo se quel giorno il
  -- movimento è uno, perché con due non si sa da quale partire per chiudere.
  select 'riba:' || to_char(m.booking_date, 'YYYY-MM-DD'), 'riba', m.booking_date, sum(m.importo), count(*)::int,
         case when count(*) = 1 then (array_agg(m.id))[1] end,
         bool_and(m.riconciliata)
  from mov m where m.strumento = 'riba'
  group by m.booking_date
  union all
  -- I RID: un addebito per riga, che è come la banca li ha fatti.
  select 'rid:' || m.id, 'rid', m.booking_date, m.importo, 1, m.id, m.riconciliata
  from mov m where m.strumento = 'rid';
$$;

revoke all on function private.distinte_addebiti(uuid) from public, anon, authenticated, service_role;

create or replace function private.distinte_rate(p_company_id uuid)
returns table(
  strumento  text,
  rata_id    uuid,
  importo    numeric,
  data       date,
  riga       text,
  chiave     text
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
    select r.metodo as strumento, r.id, round(r.importo, 2) as importo,
           coalesce(r.scadenza, r.pagata_il) as data
    from public.rate_fornitori r
    where r.company_id = p_company_id and r.metodo in ('riba', 'rid') and r.stato <> 'stornata'
  ),
  -- I RID, accoppiati per importo esatto dentro la finestra, e solo quando la
  -- scelta è unica da entrambi i lati: un addebito con due rate possibili, o
  -- una rata con due addebiti possibili, non si accoppia.
  addebiti_rid as (
    select a.chiave, a.data_addebito, round(a.importo_banca, 2) as importo
    from addebiti a where a.strumento = 'rid'
  ), rate_rid as (
    select n.id, n.importo, n.data
    from nostre n where n.strumento = 'rid' and n.data is not null
  ), coppie as (
    select r.id as rata_id, a.chiave
    from rate_rid r
    join addebiti_rid a on a.importo = r.importo
                       and a.data_addebito between r.data and r.data + 7
    where (select count(*) from addebiti_rid a2
            where a2.importo = r.importo
              and a2.data_addebito between r.data and r.data + 7) = 1
      and (select count(*) from rate_rid r2
            where r2.importo = a.importo
              and a.data_addebito between r2.data and r2.data + 7) = 1
  )
  select n.strumento, n.id, n.importo, n.data,
         case when k.chiave is not null then 'distinta'
              when n.data is null then 'senza_data'
              when n.data > coalesce(u.ultima, (now() at time zone 'Europe/Rome')::date) then 'futura'
              -- Scaduta e mai ritirata, periodo che la banca non copre, o RID
              -- senza un addebito dello stesso importo: è qui che si legge
              -- quello che non torna.
              else 'senza_distinta' end,
         k.chiave
  from nostre n
  left join ultimo u on u.strumento = n.strumento
  left join lateral (
    select case
             when n.strumento = 'rid' then (select c.chiave from coppie c where c.rata_id = n.id)
             else (select a.chiave from addebiti a
                    where a.strumento = n.strumento and n.data is not null
                      and a.data_addebito between n.data and n.data + 7
                    order by a.data_addebito limit 1)
           end as chiave
  ) k on true;
$$;

revoke all on function private.distinte_rate(uuid) from public, anon, authenticated, service_role;

-- Le colonne restano quelle: cambia la chiave con cui si uniscono le due parti.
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
    select r.chiave, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga = 'distinta' group by 1
  ), resto as (
    select r.strumento, r.riga, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga <> 'distinta' group by 1, 2
  )
  select 'distinta', a.strumento, a.data_addebito, a.movimento_id, a.importo_banca, a.riconciliati,
         coalesce(g.quante, 0), coalesce(g.importo, 0),
         round(coalesce(g.importo, 0) - a.importo_banca, 2),
         case when a.importo_banca > 0
              then round((coalesce(g.importo, 0) - a.importo_banca) / a.importo_banca * 100, 1) end
  from addebiti a left join per_gruppo g on g.chiave = a.chiave
  union all
  select r.riga, r.strumento, null::date, null::uuid, null::numeric, null::boolean,
         r.quante, r.importo, null::numeric, null::numeric
  from resto r
  order by 2, 1, 3;
$$;

revoke all on function public.riba_quadratura_distinte(uuid) from public, anon;
grant execute on function public.riba_quadratura_distinte(uuid) to authenticated, service_role;

comment on function public.riba_quadratura_distinte(uuid) is
  'Ogni addebito Ri.Ba. o RID della banca accanto alle rate che gli corrispondono, con lo scarto. Una riga per strumento: le Ri.Ba. a blocchi di un giorno (la distinta), i RID un addebito per riga, accoppiato per importo esatto entro una settimana dalla scadenza. Il resto esce in tre righe a sé per strumento: futura, senza_distinta (l''arretrato e i RID senza addebito) e senza_data.';

-- La proposta segue la stessa chiave: per una distinta Ri.Ba. sono le rate del
-- blocco, per un RID la sola rata accoppiata a QUEL movimento.
create or replace function public.distinta_proposta(p_movimento uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  t public.bank_transactions;
  a record;
  v_residuo numeric;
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

  select * into a from private.distinte_addebiti(t.company_id) x
  where x.chiave = case
          when t.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
            then 'riba:' || to_char(t.booking_date, 'YYYY-MM-DD')
          when t.description ilike '%SDD%' then 'rid:' || t.id
        end;
  if not found then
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
    where d.riga = 'distinta' and d.chiave = a.chiave
  ) x;

  return jsonb_build_object(
    'strumento', a.strumento,
    'data', t.booking_date,
    'importo_banca', round(abs(t.amount), 2),
    'residuo', v_residuo,
    'riconciliato', coalesce(t.reconciliation_status, '') = 'reconciled',
    -- Solo per le Ri.Ba.: due distinte nello stesso giorno. Un RID è un
    -- addebito per sé, quindi qui è sempre zero.
    'altri_addebiti_quel_giorno', greatest(a.movimenti - 1, 0),
    'rate', coalesce(v_rate, '[]'::jsonb));
end
$$;

revoke all on function public.distinta_proposta(uuid) from public, anon;
grant execute on function public.distinta_proposta(uuid) to authenticated, service_role;

comment on function public.distinta_proposta(uuid) is
  'Le rate che la banca ha ritirato con questo movimento, con quello che resta da abbinare e, per ognuna, se si può chiudere (via) o perché no (motivo). Per una distinta Ri.Ba. sono le rate del blocco di quel giorno, per un RID la sola rata accoppiata per importo.';

notify pgrst, 'reload schema';
