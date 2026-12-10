-- La continuità all'ingresso delle fatture ricevute: accorgersi di quello che NON è arrivato (30/11/2026).
--
-- Il buco. Le fatture dei fornitori entrano da `ricevi-sdi` (webhook del provider, o caricate a mano) e da
-- `openapi-fatture-ricevute` (cron ogni ora, callback, «Controlla adesso»). Se il provider salta una
-- fattura, o una chiamata va a vuoto senza riprovare, quella fattura non c'è e **nessuno se ne accorge
-- mai**: non c'è una riga vuota, non c'è un errore, non c'è un conto che non torna. Si scopre quando il
-- fornitore sollecita il pagamento, o a fine anno dal cassetto fiscale.
--
-- Tre controlli, tutti con un esito leggibile e tutti dentro la quadratura dello scadenzario, che esiste
-- già (`scadenzario_quadratura`): `acquisti_quadratura_ingresso` ha la stessa forma
-- ({quante, importo}) e si unisce a quella senza toccarla.
--
-- ─── 1. I buchi nella numerazione per fornitore, con prudenza ────────────────────────────────────────────
-- L'idea («1180, 1181, 1183: manca la 1182») è giusta ma pericolosa, perché il fornitore numera verso
-- TUTTI i suoi clienti: noi vediamo una fattura su dieci, e i salti sono la norma, non l'eccezione.
-- Misura del 30/11/2026 su 19.280 fatture ricevute, 14 aziende, 2.138 fornitori:
--   2.946 gruppi (fornitore, anno); 1.194 con almeno 3 fatture; solo 411 con numeri tutti numerici;
--   su quelli: **2.814 salti**. Segnalarli tutti vorrebbe dire 2.814 falsi allarmi.
--   Densi (almeno l'80% dei passi è esattamente +1, cioè il fornitore fattura quasi solo a noi): **13
--   gruppi**, e 11 di questi non hanno nemmeno un salto.
-- Quindi la regola è ristretta ai fornitori con numerazione davvero regolare, e ai salti **piccoli**:
--   - numero della fattura tutto numerico (chi numera per serie o per anno resta fuori di proposito:
--     «FATT-12/2026» non si confronta con «13» e un confronto finto è peggio di nessun confronto);
--   - almeno 5 fatture nello stesso anno dallo stesso fornitore (sotto, una sequenza non è una sequenza);
--   - almeno l'80% dei passi è +1 (il fornitore fattura quasi solo a noi: solo lì un salto vuol dire
--     qualcosa);
--   - il salto lascia fuori al massimo 3 numeri: un salto grande è il fornitore che ha fatturato a
--     qualcun altro, o che ha cambiato serie, non una fattura persa.
-- Con questa regola, sui dati veri del 30/11: **2 avvisi in tutto**, entrambi plausibili —
--   Best Infissi / GIULIANO VERDI 2026: mancano la 9, la 10 e la 11;
--   Impresa Vulcano / KLASSE SRL 2026 (289 fatture, 246 passi di +1): manca la 2959.
-- Due avvisi veri valgono più di 2.814 da ignorare.
set local lock_timeout = '3s';
set local statement_timeout = '120s';

create or replace function public.acquisti_numerazione_buchi(p_company uuid)
returns table (fornitore_id uuid, fornitore text, anno integer, da bigint, a bigint, mancanti integer,
               fatture_del_gruppo integer, passi_di_uno integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ai_is_service_role() or public.puo_vedere_costi(p_company)) then return; end if;
  return query
    with numeri as (
      -- `distinct`: la stessa fattura caricata due volte non è un passo.
      select distinct f.fornitore_id, extract(year from f.data_fattura)::integer anno,
             (regexp_replace(f.numero_fattura, '\s', '', 'g'))::bigint num
        from public.fatture_ricevute f
       where f.company_id = p_company and f.fornitore_id is not null and f.data_fattura is not null
         and f.numero_fattura ~ '^\s*\d{1,9}\s*$'
         and left(coalesce(f.tipo_documento, ''), 4) not in ('TD04', 'TD05')
         and coalesce(f.stato, '') not in ('annullata', 'scartata', 'rifiutata', 'eliminata')
    ), passi as (
      select n.*, n.num - lag(n.num) over (partition by n.fornitore_id, n.anno order by n.num) passo
        from numeri n
    ), gruppi as (
      select p.fornitore_id, p.anno, count(*)::integer quanti,
             count(*) filter (where p.passo = 1)::integer uno,
             count(*) filter (where p.passo > 1)::integer salti
        from passi p group by p.fornitore_id, p.anno
    ), regolari as (
      select g.* from gruppi g
       where g.quanti >= 5 and (g.uno + g.salti) > 0
         and g.uno::numeric / (g.uno + g.salti) >= 0.8
    )
    select p.fornitore_id, s.name, p.anno, p.num - p.passo + 1, p.num - 1, (p.passo - 1)::integer,
           r.quanti, r.uno
      from passi p
      join regolari r on r.fornitore_id = p.fornitore_id and r.anno = p.anno
      left join public.suppliers s on s.id = p.fornitore_id
     where p.passo between 2 and 4
     order by p.anno desc, s.name;
end $$;
revoke all on function public.acquisti_numerazione_buchi(uuid) from public, anon;
grant execute on function public.acquisti_numerazione_buchi(uuid) to authenticated, service_role;

-- ─── 2. Il conteggio per mese, da confrontare col cassetto fiscale ───────────────────────────────────────
-- Non pretende di sapere quante fatture DOVEVANO arrivare: nessuno qui dentro lo sa. Dà il numero da
-- mettere accanto a quello del cassetto fiscale o dell'elenco del provider, e il confronto col mese prima,
-- che è l'unico allarme che si può dare da soli: «questo mese ne sono arrivate 4, il mese scorso 31».
create or replace function public.acquisti_ingresso_per_mese(p_company uuid, p_mesi integer default 13)
returns table (mese date, quante integer, fornitori integer, importo numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ai_is_service_role() or public.puo_vedere_costi(p_company)) then return; end if;
  return query
    select m.mese::date, count(f.id)::integer, count(distinct f.fornitore_id)::integer,
           coalesce(sum(coalesce(f.totale_documento, f.imponibile_totale)), 0)
      from generate_series(date_trunc('month', current_date) - make_interval(months => greatest(coalesce(p_mesi, 13), 1) - 1),
                           date_trunc('month', current_date), interval '1 month') m(mese)
      left join public.fatture_ricevute f
             on f.company_id = p_company and f.data_fattura >= m.mese
            and f.data_fattura < m.mese + interval '1 month'
            and coalesce(f.stato, '') not in ('annullata', 'scartata', 'rifiutata', 'eliminata')
     group by m.mese
     order by m.mese;
end $$;
revoke all on function public.acquisti_ingresso_per_mese(uuid, integer) from public, anon;
grant execute on function public.acquisti_ingresso_per_mese(uuid, integer) to authenticated, service_role;

-- ─── 3. Le fatture che non si possono registrare ────────────────────────────────────────────────────────
-- Due casi, oggi entrambi silenziosi: restano nell'elenco come tutte le altre e nessuno le cerca.
--   `importo_zero`  — imponibile e totale a zero. Non si contabilizzano, non fanno scadenza, non entrano
--                     in nessun conto che non torni. Misura del 30/11: **145 in 8 aziende** (84 Best
--                     Infissi, 14 Innovasol, 12 renova, 9 Bonarrigo, 8 Fumante Lab, 8 Dimora Torino,
--                     6 EDILIZIA SCAVOLO, 4 Impresa Vulcano: GRUPPOVIS, FRATELLI MARA, IPERWOOD,
--                     AUTOTORINO).
--   `xml_non_letto` — l'XML non si è letto e la fattura è entrata coi dati che si sono trovati
--                     (`lettaDiRiserva`, nota «Dati incompleti (…)»): fornitore, numero e importi sono da
--                     controllare sul file originale, che è nello storage. Misura del 30/11: **535**, tutte
--                     su EDILIZIA SCAVOLO. Erano ferme da quando sono arrivate.
-- In tutto 680 fatture che nessuno stava guardando.
create or replace function public.acquisti_fatture_non_registrabili(p_company uuid)
returns table (fattura_id uuid, numero_fattura text, data_fattura date, fornitore text, motivo text, nota text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.ai_is_service_role() or public.puo_vedere_costi(p_company)) then return; end if;
  return query
    select f.id, f.numero_fattura, f.data_fattura,
           coalesce(s.name, f.cedente_ragione_sociale),
           case when f.note like 'Dati incompleti%' then 'xml_non_letto' else 'importo_zero' end,
           case when f.note like 'Dati incompleti%'
                then 'l''XML non si è letto: controlla fornitore, numero e importi sul file originale'
                else 'importo a zero: non si contabilizza e non fa scadenza' end
      from public.fatture_ricevute f
      left join public.suppliers s on s.id = f.fornitore_id
     where f.company_id = p_company
       and coalesce(f.stato, '') not in ('annullata', 'scartata', 'rifiutata', 'eliminata')
       and f.company_cost_id is null
       and (f.note like 'Dati incompleti%'
            or (coalesce(f.totale_documento, 0) = 0 and coalesce(f.imponibile_totale, 0) = 0))
     order by f.data_fattura desc nulls last
     limit 500;
end $$;
revoke all on function public.acquisti_fatture_non_registrabili(uuid) from public, anon;
grant execute on function public.acquisti_fatture_non_registrabili(uuid) to authenticated, service_role;

-- ─── La quadratura dell'ingresso ────────────────────────────────────────────────────────────────────────
-- Stessa forma di `scadenzario_quadratura` ({quante, importo}), funzione SEPARATA: quella la stanno
-- toccando altre sessioni e l'unione la fa il titolare. Qui ci sono solo i contatori dell'INGRESSO.
create or replace function public.acquisti_quadratura_ingresso(p_company uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company) as puo
  ), buchi as (
    select count(*)::int n, coalesce(sum(b.mancanti), 0)::int numeri
      from permesso, public.acquisti_numerazione_buchi(p_company) b where permesso.puo
  ), zero as (
    select count(*)::int n from public.fatture_ricevute f, permesso
     where permesso.puo and f.company_id = p_company and f.company_cost_id is null
       and coalesce(f.stato, '') not in ('annullata', 'scartata', 'rifiutata', 'eliminata')
       and coalesce(f.note, '') not like 'Dati incompleti%'
       and coalesce(f.totale_documento, 0) = 0 and coalesce(f.imponibile_totale, 0) = 0
  ), illeggibili as (
    select count(*)::int n from public.fatture_ricevute f, permesso
     where permesso.puo and f.company_id = p_company and f.company_cost_id is null
       and coalesce(f.stato, '') not in ('annullata', 'scartata', 'rifiutata', 'eliminata')
       and f.note like 'Dati incompleti%'
  ), conflitti as (
    select count(*)::int n from permesso, public.acquisti_ordini_citati_conflitti(p_company) k where permesso.puo
  ), mesi as (
    select max(m.quante) filter (where m.mese = date_trunc('month', current_date)::date) questo,
           max(m.quante) filter (where m.mese = (date_trunc('month', current_date) - interval '1 month')::date) scorso
      from permesso, public.acquisti_ingresso_per_mese(p_company, 2) m where permesso.puo
  )
  select jsonb_build_object(
    'buchi_numerazione',        jsonb_build_object('quante', b.n, 'numeri_mancanti', b.numeri),
    'fatture_importo_zero',     jsonb_build_object('quante', z.n),
    'fatture_xml_non_letto',    jsonb_build_object('quante', i.n),
    'ordini_citati_in_conflitto', jsonb_build_object('quante', k.n),
    'arrivate_questo_mese',     jsonb_build_object('quante', coalesce(m.questo, 0),
                                                   'mese_precedente', coalesce(m.scorso, 0)))
  from buchi b, zero z, illeggibili i, conflitti k, mesi m;
$$;
revoke all on function public.acquisti_quadratura_ingresso(uuid) from public, anon;
grant execute on function public.acquisti_quadratura_ingresso(uuid) to authenticated, service_role;
