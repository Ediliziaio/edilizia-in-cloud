-- ============================================================================
-- La nona famiglia: la nota di credito scalata dentro la distinta (01/12/2026)
-- ----------------------------------------------------------------------------
-- Il piano elencava otto famiglie. La nona è venuta fuori provando il banco di
-- lavoro sul 10 settembre: nel foglio dell'ufficio c'è KLASSE ft 2263 a
-- **−226,84 €**, una nota di credito che la banca ha scalato dentro l'addebito.
-- Non è una rata nostra, non è una fattura che ci manca, e con le otto famiglie
-- finiva in «data spostata» con una prova vera e insufficiente.
--
-- Conta più di 226 euro: su quella distinta è l'ULTIMA riga che resta. Banca
-- 94.856,62 · nostre 95.083,46 dopo le altre correzioni, e 95.083,46 − 226,84
-- fa esattamente l'addebito. Nelle dodici distinte del 2026 le note scalate
-- così sono sette, per 4.496,05 €: chi le salta vede il proprio totale salire
-- di altrettanto, ed è successo a due analisi indipendenti.
--
-- Qui NON si storna niente. Collegare una nota di credito a una fattura ha già
-- il suo flusso, con i suoi controlli e la sua via di ritorno
-- (`nota_credito_collega`, `nota_credito_proposta`, `CollegaNotaCreditoDialog`).
-- Il classificatore dice che la nota c'è, dice quale, e manda lì; quando il
-- collegamento è fatto la riga diventa «spiegata» da sé, perché il debito è
-- davvero sceso.
-- ============================================================================

-- La famiglia nuova deve poter essere scritta in una traccia («accetta senza
-- modifica» su una nota che non abbiamo registrato).
alter table public.distinta_correzioni drop constraint if exists distinta_correzioni_famiglia_check;
alter table public.distinta_correzioni add constraint distinta_correzioni_famiglia_check
  check (famiglia in (
    'rata_non_spezzata', 'metodo_sbagliato', 'data_spostata', 'ritenuta_o_bollo',
    'sconto_o_arrotondamento', 'insoluto', 'nostra_rata_in_piu', 'fattura_mancante',
    'nota_credito'));

create or replace function public.distinta_confronto(p_movimento uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  t public.bank_transactions;
  p jsonb;
  v_righe jsonb;
  v_nostro numeric;
  v_loro numeric;
  v_docs jsonb;
  v_da_decidere integer;
begin
  select * into t from public.bank_transactions where id = p_movimento;
  if not found then
    raise exception 'Movimento bancario non trovato' using errcode = 'P0002';
  end if;
  -- Il controllo dei permessi sta qui dentro, ed è lo stesso dell'elenco.
  p := public.distinta_proposta(p_movimento);
  if p->>'strumento' is null then
    return jsonb_build_object('strumento', null);
  end if;

  with nostre as (
    select (r->>'rata_id')::uuid as rata_id,
           r->>'fornitore' as fornitore,
           r->>'numero_fattura' as numero_fattura,
           nullif(r->>'numero_rata', '')::int as numero_rata,
           nullif(r->>'scadenza', '')::date as scadenza,
           round((r->>'importo')::numeric, 2) as importo,
           nullif(r->>'importo_proposto', '')::numeric as importo_proposto,
           r->>'via' as via,
           r->>'motivo' as motivo,
           nullif(r->>'fattura_ricevuta_id', '')::uuid as fattura_id,
           r->>'stato' as stato,
           private.chiave_fornitore(r->>'fornitore') as kf,
           private.chiave_numero_fattura(r->>'numero_fattura') as kn,
           round(coalesce(nullif(r->>'importo_proposto', '')::numeric,
                          (r->>'importo')::numeric) * 100)::bigint as cent
    from jsonb_array_elements(p->'rate') r
  ), nostre_piu as (
    select n.*,
           coalesce(f.ritenuta_importo, 0) as ritenuta,
           coalesce(f.bollo_importo, 0) as bollo,
           f.fornitore_id
    from nostre n
    left join public.fatture_ricevute f on f.id = n.fattura_id and f.company_id = t.company_id
  ), docs as (
    select d.id, d.nome_file, d.genere, d.via_lettura, d.effetti, d.importo_totale, d.caricato_il
    from public.distinta_documenti d
    where d.movimento_id = p_movimento and d.rimosso_il is null
  ), tutti_effetti as (
    select e.id, e.numero, e.fornitore, round(e.importo, 2) as importo, e.riga,
           d.genere, d.id as documento_id, d.nome_file,
           private.chiave_fornitore(e.fornitore) as kf,
           private.chiave_numero_fattura(e.numero) as kn,
           round(e.importo * 100)::bigint as cent
    from public.distinta_effetti_documento e
    join docs d on d.id = e.documento_id
    where e.movimento_id = p_movimento
  ), loro as (
    select * from tutti_effetti where genere in ('distinta', 'contabile')
  ), avvisi_insoluto as (
    select * from tutti_effetti where genere = 'insoluto'
  ), decisi_rate as (
    -- L'ultima decisione presa su quella rata: una per riga, o il left join
    -- qui sotto moltiplicherebbe le righe del confronto.
    select distinct on (c.rata_id) c.rata_id, c.famiglia, c.azione, c.fatta_il, c.fatta_da, c.nota
    from public.distinta_correzioni c
    where c.movimento_id = p_movimento and c.disfatta_il is null and c.rata_id is not null
    order by c.rata_id, c.fatta_il desc
  ), decisi_effetti as (
    select distinct on (id) id, famiglia, azione, fatta_il, nota from (
      select (e->>'id')::uuid as id, c.famiglia, c.azione, c.fatta_il, c.nota
      from public.distinta_correzioni c
      cross join lateral jsonb_array_elements(c.effetti) e
      where c.movimento_id = p_movimento and c.disfatta_il is null
        and nullif(e->>'id', '') is not null
    ) q order by id, fatta_il desc

  -- ---- i quattro passaggi di abbinamento -----------------------------------
  ), c1 as (
    select n.rata_id, l.id as effetto_id, 'numero_e_importo'::text as via
    from (select rata_id, kn, cent,
                 row_number() over (partition by kn, cent order by rata_id) as rn
            from nostre_piu where kn is not null) n
    join (select id, kn, cent,
                 row_number() over (partition by kn, cent order by id) as rn
            from loro where kn is not null) l
      on l.kn = n.kn and l.cent = n.cent and l.rn = n.rn
  ), c2 as (
    -- Lo scheletro di consonanti: «galmberti» e «GALIMBERTI» fanno glmbrt.
    select n.rata_id, l.id as effetto_id, 'importo_e_fornitore'::text as via
    from (select n.rata_id, n.cent, private.scheletro_fornitore(n.fornitore) as sk,
                 row_number() over (partition by private.scheletro_fornitore(n.fornitore), n.cent
                                    order by n.rata_id) as rn
            from nostre_piu n
           where private.scheletro_fornitore(n.fornitore) is not null
             and not exists (select 1 from c1 x where x.rata_id = n.rata_id)) n
    join (select l.id, l.cent, private.scheletro_fornitore(l.fornitore) as sk,
                 row_number() over (partition by private.scheletro_fornitore(l.fornitore), l.cent
                                    order by l.id) as rn
            from loro l
           where private.scheletro_fornitore(l.fornitore) is not null
             and not exists (select 1 from c1 x where x.effetto_id = l.id)) l
      on l.sk = n.sk and l.cent = n.cent and l.rn = n.rn
  ), c2b as (
    -- Un nome che comincia come l'altro: «PASERIO» dentro «PASERIO & PARTNERS
    -- DI PASERIO SANDRA E VIGNATI GIULIA». Solo quando la scelta è unica da
    -- entrambi i lati: con due possibili non si indovina.
    select n.rata_id, l.id as effetto_id, 'importo_e_fornitore'::text as via
    from nostre_piu n
    join loro l on l.cent = n.cent and private.nomi_simili(n.fornitore, l.fornitore)
    where not exists (select 1 from c1 x where x.rata_id = n.rata_id)
      and not exists (select 1 from c1 x where x.effetto_id = l.id)
      and not exists (select 1 from c2 x where x.rata_id = n.rata_id)
      and not exists (select 1 from c2 x where x.effetto_id = l.id)
      and (select count(*) from loro l2
            where l2.cent = n.cent and private.nomi_simili(n.fornitore, l2.fornitore)
              and not exists (select 1 from c1 x where x.effetto_id = l2.id)
              and not exists (select 1 from c2 x where x.effetto_id = l2.id)) = 1
      and (select count(*) from nostre_piu n2
            where n2.cent = l.cent and private.nomi_simili(n2.fornitore, l.fornitore)
              and not exists (select 1 from c1 x where x.rata_id = n2.rata_id)
              and not exists (select 1 from c2 x where x.rata_id = n2.rata_id)) = 1
  ), c3 as (
    -- L'importo da solo. I gruppi dello stesso importo si accoppiano in ordine:
    -- quale sia quale non cambia niente, perché l'importo è identico.
    select n.rata_id, l.id as effetto_id, 'solo_importo'::text as via
    from (select n.rata_id, n.cent,
                 row_number() over (partition by n.cent order by n.rata_id) as rn
            from nostre_piu n
           where not exists (select 1 from c1 x where x.rata_id = n.rata_id)
             and not exists (select 1 from c2 x where x.rata_id = n.rata_id)
             and not exists (select 1 from c2b x where x.rata_id = n.rata_id)) n
    join (select l.id, l.cent,
                 row_number() over (partition by l.cent order by l.id) as rn
            from loro l
           where not exists (select 1 from c1 x where x.effetto_id = l.id)
             and not exists (select 1 from c2 x where x.effetto_id = l.id)
             and not exists (select 1 from c2b x where x.effetto_id = l.id)) l
      on l.cent = n.cent and l.rn = n.rn
  ), coppie as (
    select * from c1 union all select * from c2 union all
    select * from c2b union all select * from c3
  ), c4a as (
    -- Stessa fattura, importo diverso: la coppia che porta una differenza.
    -- Entro il 20%, perché oltre non è un netto a pagare né uno sconto: la
    -- fattura CAME da 43.871,20 € contro un effetto da 14.623,73 ha lo stesso
    -- numero, e chiamarla «sconto del 67%» sarebbe la risposta sbagliata — è
    -- una rata da spezzare in tre, e la trova la famiglia 1.
    select n.rata_id, l.id as effetto_id, (l.cent - n.cent) as scarto_cent,
           'numero'::text as via
    from nostre_piu n
    join loro l on l.kn = n.kn and l.cent <> n.cent
    where n.kn is not null
      and abs(l.cent - n.cent) * 5 <= n.cent
      and not exists (select 1 from coppie x where x.rata_id = n.rata_id)
      and not exists (select 1 from coppie x where x.effetto_id = l.id)
      and (select count(*) from loro l2
            where l2.kn = n.kn and l2.cent <> n.cent
              and not exists (select 1 from coppie x where x.effetto_id = l2.id)) = 1
      and (select count(*) from nostre_piu n2
            where n2.kn = l.kn and n2.cent <> l.cent
              and not exists (select 1 from coppie x where x.rata_id = n2.rata_id)) = 1
  ), c4b as (
    -- Stesso fornitore, importo vicino: lo sconto che l'ufficio ha concordato
    -- a voce. HABITAT 5.850 € e la banca ne ritira 5.670: 180 € di differenza,
    -- e il numero della fattura sui due fogli è scritto in modo diverso («61»
    -- contro «61/EL»), quindi per numero non si incontrano. Resta una coppia
    -- solo se da entrambi i lati la scelta è unica.
    select n.rata_id, l.id as effetto_id, (l.cent - n.cent) as scarto_cent,
           'fornitore'::text as via
    from nostre_piu n
    join loro l
      on private.scheletro_fornitore(n.fornitore) = private.scheletro_fornitore(l.fornitore)
     and l.cent <> n.cent
    where private.scheletro_fornitore(n.fornitore) is not null
      and abs(l.cent - n.cent) * 5 <= n.cent
      and not exists (select 1 from coppie x where x.rata_id = n.rata_id)
      and not exists (select 1 from coppie x where x.effetto_id = l.id)
      and not exists (select 1 from c4a x where x.rata_id = n.rata_id)
      and not exists (select 1 from c4a x where x.effetto_id = l.id)
      and (select count(*) from loro l2
            where private.scheletro_fornitore(l2.fornitore) = private.scheletro_fornitore(n.fornitore)
              and l2.cent <> n.cent and abs(l2.cent - n.cent) * 5 <= n.cent
              and not exists (select 1 from coppie x where x.effetto_id = l2.id)
              and not exists (select 1 from c4a x where x.effetto_id = l2.id)) = 1
      and (select count(*) from nostre_piu n2
            where private.scheletro_fornitore(n2.fornitore) = private.scheletro_fornitore(l.fornitore)
              and n2.cent <> l.cent and abs(l.cent - n2.cent) * 5 <= n2.cent
              and not exists (select 1 from coppie x where x.rata_id = n2.rata_id)
              and not exists (select 1 from c4a x where x.rata_id = n2.rata_id)) = 1
  ), c4 as (
    select * from c4a union all select * from c4b
  ), nostre_fuori as (
    select n.* from nostre_piu n
    where not exists (select 1 from coppie x where x.rata_id = n.rata_id)
      and not exists (select 1 from c4 x where x.rata_id = n.rata_id)
  ), loro_fuori as (
    select l.* from loro l
    where not exists (select 1 from coppie x where x.effetto_id = l.id)
      and not exists (select 1 from c4 x where x.effetto_id = l.id)

  -- ---- famiglia 1: la rata non spezzata ------------------------------------
  ), spezza_multiplo as (
    -- k volte lo stesso effetto. Il residuo ammesso è k-1 centesimi: è quello
    -- che l'arrotondamento lascia dividendo un importo in k parti.
    select distinct on (n.rata_id)
           n.rata_id, (n.cent / l.cent)::int as pezzi, l.importo as pezzo,
           jsonb_build_array(jsonb_build_object(
             'id', l.id, 'numero', l.numero, 'fornitore', l.fornitore,
             'importo', l.importo, 'riga', l.riga)) as effetti
    from nostre_fuori n
    join loro_fuori l on (l.kn = n.kn or private.nomi_simili(n.fornitore, l.fornitore))
    where l.cent > 0 and n.cent > l.cent
      and (n.cent / l.cent) between 2 and 12
      and abs(n.cent - (n.cent / l.cent) * l.cent) <= (n.cent / l.cent) - 1
    order by n.rata_id, (n.cent / l.cent), l.id
  ), spezza_somma as (
    -- La somma esatta di N effetti della stessa fattura (o, in mancanza del
    -- numero, dello stesso fornitore).
    select n.rata_id, count(*)::int as pezzi, null::numeric as pezzo,
           jsonb_agg(jsonb_build_object(
             'id', l.id, 'numero', l.numero, 'fornitore', l.fornitore,
             'importo', l.importo, 'riga', l.riga) order by l.importo desc) as effetti
    from nostre_fuori n
    join loro_fuori l on (case when n.kn is not null and l.kn is not null then l.kn = n.kn
                               else private.nomi_simili(n.fornitore, l.fornitore) end)
    where not exists (select 1 from spezza_multiplo m where m.rata_id = n.rata_id)
    group by n.rata_id, n.cent
    having count(*) >= 2 and sum(l.cent) = n.cent
  ), spezza as (
    select * from spezza_multiplo union all select * from spezza_somma

  -- ---- famiglie 2 e 3: la rata c'è, ma altrove ----------------------------
  ), altrove as (
    select distinct on (l.id)
           l.id as effetto_id, r.id as rata_id, r.metodo, r.scadenza,
           coalesce(s.name, f.cedente_ragione_sociale) as fornitore,
           f.numero_fattura,
           case when coalesce(r.metodo, '') not in ('riba', 'rid')
                then 'metodo_sbagliato' else 'data_spostata' end as famiglia,
           (private.chiave_numero_fattura(f.numero_fattura) = l.kn) as per_numero
    from loro_fuori l
    join public.rate_fornitori r
      on r.company_id = t.company_id
     and r.stato in ('da_pagare', 'avvisata', 'insoluta')
     and round(r.importo * 100)::bigint = l.cent
    left join public.company_costs c on c.id = r.company_cost_id and c.company_id = t.company_id
    left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = t.company_id
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = t.company_id
    where not exists (select 1 from nostre_piu n where n.rata_id = r.id)
      and (private.chiave_numero_fattura(f.numero_fattura) = l.kn
           or (l.kf is not null
               and private.nomi_simili(coalesce(s.name, f.cedente_ragione_sociale), l.fornitore)))
    order by l.id, (private.chiave_numero_fattura(f.numero_fattura) = l.kn) desc, r.scadenza, r.id

  -- ---- famiglia 1, il caso che conta: la rata da spezzare sta FUORI --------
  -- Questo è l'83% del buco, e la prima versione non lo vedeva: cercava la
  -- rata da spezzare solo dentro la distinta. Ma una rata non spezzata NON è
  -- nella distinta — ha una scadenza sola, spesso vecchia, e a volte dice
  -- perfino «bonifico». GALIMBERTI FTV/00843: 13.050 € una rata al 30/06 a
  -- bonifico, e la banca ne ritira 4.350 (13.050 ÷ 3) in tre distinte. CAME ft
  -- 101: 43.871,20 al 31/07, e tre Ri.Ba. da 14.623,73.
  -- La prova è aritmetica: la nostra rata aperta di quel fornitore è k volte
  -- l'effetto, k fra 2 e 12, col residuo dell'arrotondamento (k-1 centesimi).
  ), altrove_multiplo as (
    select distinct on (l.id)
           l.id as effetto_id, r.id as rata_id, r.metodo, r.scadenza, r.importo,
           coalesce(s.name, f.cedente_ragione_sociale) as fornitore,
           f.numero_fattura,
           (round(r.importo * 100)::bigint / l.cent)::int as pezzi
    from loro_fuori l
    join public.rate_fornitori r
      on r.company_id = t.company_id
     and r.stato in ('da_pagare', 'avvisata', 'insoluta')
     and r.importo is not null
     and round(r.importo * 100)::bigint > l.cent
     and (round(r.importo * 100)::bigint / l.cent) between 2 and 12
     and abs(round(r.importo * 100)::bigint
             - (round(r.importo * 100)::bigint / l.cent) * l.cent)
         <= (round(r.importo * 100)::bigint / l.cent) - 1
    left join public.company_costs c on c.id = r.company_cost_id and c.company_id = t.company_id
    left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = t.company_id
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = t.company_id
    where l.cent > 0
      and not exists (select 1 from nostre_piu n where n.rata_id = r.id)
      and not exists (select 1 from altrove a where a.effetto_id = l.id)
      -- Una sola rata di quel fornitore deve essere divisibile così: con due
      -- candidate non si indovina quale spezzare.
      and (private.chiave_numero_fattura(f.numero_fattura) = l.kn
           or (l.kf is not null
               and private.nomi_simili(coalesce(s.name, f.cedente_ragione_sociale), l.fornitore)))
      -- Una rata già spezzata in rate uguali non si spezza di nuovo: se di
      -- quella fattura esiste già una rata dell'importo dell'effetto, il caso
      -- è «data spostata», non «rata non spezzata».
      and not exists (
        select 1 from public.rate_fornitori r2
        where r2.company_id = t.company_id and r2.company_cost_id = r.company_cost_id
          and round(r2.importo * 100)::bigint = l.cent)
    order by l.id, (private.chiave_numero_fattura(f.numero_fattura) = l.kn) desc,
             (round(r.importo * 100)::bigint / l.cent), r.scadenza, r.id

  -- ---- famiglia 6: l'insoluto ---------------------------------------------
  ), insoluti_banca as (
    select b.id, b.booking_date, round(abs(b.amount), 2) as importo,
           round(abs(b.amount) * 100)::bigint as cent, left(b.description, 200) as causale
    from public.bank_transactions b
    where b.company_id = t.company_id
      and b.description ilike '%INSOLUTO%'
      and b.booking_date between t.booking_date - 10 and t.booking_date + 30
  ), insoluto_rata as (
    select distinct on (n.rata_id) n.rata_id, i.importo, i.booking_date, i.causale, null::uuid as effetto_id
    from nostre_fuori n join insoluti_banca i on i.cent = n.cent
    order by n.rata_id, i.booking_date
  ), insoluto_avviso as (
    select distinct on (n.rata_id) n.rata_id, a.importo, null::date as booking_date,
           a.nome_file as causale, a.id as effetto_id
    from nostre_fuori n
    join avvisi_insoluto a on a.cent = n.cent
      and (a.kn is null or n.kn is null or a.kn = n.kn)
    where not exists (select 1 from insoluto_rata x where x.rata_id = n.rata_id)
    order by n.rata_id, a.id

  -- ---- famiglia 8: la fattura che non abbiamo ------------------------------
  ), mai_vista as (
    select l.id as effetto_id
    from loro_fuori l
    where not exists (select 1 from altrove a where a.effetto_id = l.id)
      and not exists (select 1 from altrove_multiplo a where a.effetto_id = l.id)
      and not exists (select 1 from spezza s
                       where s.effetti @> jsonb_build_array(jsonb_build_object('id', l.id)))
      and not exists (
        select 1 from public.fatture_ricevute f
        where f.company_id = t.company_id
          and (private.chiave_numero_fattura(f.numero_fattura) = l.kn
               or round(coalesce(f.netto_a_pagare, f.totale_documento, 0) * 100)::bigint = l.cent))

  -- ---- le righe, nei tre posti --------------------------------------------

  -- ---- famiglia 9: la nota di credito scalata dentro la distinta ------------
  -- Il piano ne elencava otto, e una nona c'era nascosta nei dati: un effetto
  -- NEGATIVO. La banca scala la nota di credito dentro l'addebito — KLASSE ft
  -- 2263, −226,84 € nella distinta del 10/09 — e quei soldi non sono né una
  -- rata nostra né una fattura mancante. Nelle dodici distinte sono sette note
  -- per 4.496,05 €, e chi le saltava vedeva il totale salire di altrettanto.
  -- Qui NON si storna niente: il collegamento di una nota di credito ha il suo
  -- flusso (`nota_credito_collega`, `CollegaNotaCreditoDialog`), con i suoi
  -- controlli e la sua via di ritorno. Il classificatore dice che c'è, dice
  -- quale, e manda lì.
  ), note_credito as (
    select distinct on (l.id)
           l.id as effetto_id, f.id as nota_id, f.company_id,
           f.numero_fattura, f.data_fattura, f.cedente_ragione_sociale,
           f.totale_documento, f.imponibile_totale, f.iva_totale,
           coalesce((select sum(x.importo) from public.note_credito_storni x
                      where x.nota_id = f.id and x.company_id = t.company_id), 0) as stornato
    from loro_fuori l
    join public.fatture_ricevute f
      on f.company_id = t.company_id
     and public.e_nota_credito_ricevuta(f.tipo_documento)
     and coalesce(f.stato, '') <> 'rifiutata'
     and (round(coalesce(f.netto_a_pagare, f.totale_documento, 0) * 100)::bigint = - l.cent
          or private.chiave_numero_fattura(f.numero_fattura) = l.kn)
    where l.cent < 0
    order by l.id,
             (private.chiave_numero_fattura(f.numero_fattura) = l.kn) desc,
             (round(coalesce(f.netto_a_pagare, f.totale_documento, 0) * 100)::bigint = - l.cent) desc,
             f.data_fattura desc, f.id
  ), righe_abbinate as (
    select jsonb_build_object(
             'chiave', 'abb:' || n.rata_id::text,
             'stato', 'abbinata', 'famiglia', null, 'azione', null, 'automatica', false,
             'nostro', jsonb_build_object('rata_id', n.rata_id, 'fornitore', n.fornitore,
                        'numero_fattura', n.numero_fattura, 'numero_rata', n.numero_rata,
                        'scadenza', n.scadenza, 'importo', coalesce(n.importo_proposto, n.importo),
                        'via', n.via, 'motivo', n.motivo),
             'loro', jsonb_build_object('effetto_id', l.id, 'numero', l.numero,
                        'fornitore', l.fornitore, 'importo', l.importo, 'riga', l.riga,
                        'documento', l.nome_file),
             'scarto', 0,
             'prova', case x.via
                        when 'numero_e_importo' then 'Stessa fattura, stesso importo'
                        when 'importo_e_fornitore' then 'Stesso importo, stesso fornitore'
                        else 'Stesso importo' end) as riga,
           1 as ordine, coalesce(n.importo_proposto, n.importo) as peso
    from coppie x
    join nostre_piu n on n.rata_id = x.rata_id
    join loro l on l.id = x.effetto_id
  ), righe_scarto as (
    -- Le coppie con una differenza: famiglia 4, o 5.
    select jsonb_build_object(
             'chiave', 'sca:' || n.rata_id::text,
             'stato', case when q.automatica then 'spiegata' else 'da_decidere' end,
             'famiglia', q.famiglia, 'azione', 'scrivi_netto', 'automatica', q.automatica,
             'nostro', jsonb_build_object('rata_id', n.rata_id, 'fornitore', n.fornitore,
                        'numero_fattura', n.numero_fattura, 'numero_rata', n.numero_rata,
                        'scadenza', n.scadenza, 'importo', coalesce(n.importo_proposto, n.importo),
                        'via', n.via, 'motivo', n.motivo),
             'loro', jsonb_build_object('effetto_id', l.id, 'numero', l.numero,
                        'fornitore', l.fornitore, 'importo', l.importo, 'riga', l.riga,
                        'documento', l.nome_file),
             'scarto', round(c.scarto_cent / 100.0, 2),
             'prova', q.prova) as riga,
           2 as ordine, abs(c.scarto_cent) / 100.0 as peso
    from c4 c
    join nostre_piu n on n.rata_id = c.rata_id
    join loro l on l.id = c.effetto_id
    cross join lateral (
      select case
               when abs(c.scarto_cent) = round(n.ritenuta * 100)::bigint and n.ritenuta > 0
                 then 'ritenuta_o_bollo'
               when abs(c.scarto_cent) = round(n.bollo * 100)::bigint and n.bollo > 0
                 then 'ritenuta_o_bollo'
               when abs(c.scarto_cent) = round((n.ritenuta + n.bollo) * 100)::bigint and n.ritenuta + n.bollo > 0
                 then 'ritenuta_o_bollo'
               else 'sconto_o_arrotondamento' end as famiglia,
             case
               when abs(c.scarto_cent) = round(n.ritenuta * 100)::bigint and n.ritenuta > 0
                 then format('La differenza è la ritenuta della fattura: %s €', private.euro_it(n.ritenuta))
               when abs(c.scarto_cent) = round(n.bollo * 100)::bigint and n.bollo > 0
                 then format('La differenza è il bollo della fattura: %s €', private.euro_it(n.bollo))
               when abs(c.scarto_cent) = round((n.ritenuta + n.bollo) * 100)::bigint and n.ritenuta + n.bollo > 0
                 then format('La differenza è ritenuta più bollo: %s €', private.euro_it(n.ritenuta + n.bollo))
               when abs(c.scarto_cent) < 100
                 then format('Arrotondamento: %s centesimi', abs(c.scarto_cent))
               else format('%s, %s € %s: è uno sconto, e lo decide una persona',
                           case c.via when 'numero' then 'Stessa fattura' else 'Stesso fornitore' end,
                           private.euro_it(abs(c.scarto_cent) / 100.0),
                           case when c.scarto_cent < 0 then 'in meno' else 'in più' end) end as prova,
             (abs(c.scarto_cent) < 100
              or abs(c.scarto_cent) in (round(n.ritenuta * 100)::bigint, round(n.bollo * 100)::bigint,
                                        round((n.ritenuta + n.bollo) * 100)::bigint)
                 and n.ritenuta + n.bollo > 0) as automatica
    ) q
  ), righe_nostre_fuori as (
    select jsonb_build_object(
             'chiave', 'nos:' || n.rata_id::text,
             'stato', case when d.rata_id is not null then 'spiegata'
                           when sp.rata_id is not null then 'da_decidere'
                           when ins.rata_id is not null then 'da_decidere'
                           else 'da_decidere' end,
             'famiglia', coalesce(d.famiglia,
                           case when sp.rata_id is not null then 'rata_non_spezzata'
                                when ins.rata_id is not null then 'insoluto'
                                else 'nostra_rata_in_piu' end),
             'azione', coalesce(d.azione,
                         case when sp.rata_id is not null then 'spezza_rata'
                              when ins.rata_id is not null then 'riapri_insoluto'
                              else 'accetta_senza_modifica' end),
             'automatica', false,
             'nostro', jsonb_build_object('rata_id', n.rata_id, 'fornitore', n.fornitore,
                        'numero_fattura', n.numero_fattura, 'numero_rata', n.numero_rata,
                        'scadenza', n.scadenza, 'importo', coalesce(n.importo_proposto, n.importo),
                        'via', n.via, 'motivo', n.motivo),
             'loro', case when sp.rata_id is not null then jsonb_build_object('effetti', sp.effetti) end,
             'scarto', - coalesce(n.importo_proposto, n.importo),
             'proposta', case
                 when sp.rata_id is not null and sp.pezzo is not null
                   then jsonb_build_object('pezzi', sp.pezzi, 'importo_pezzo', sp.pezzo)
                 when sp.rata_id is not null then jsonb_build_object('pezzi', sp.pezzi, 'effetti', sp.effetti)
                 when ins.rata_id is not null then jsonb_build_object('importo', ins.importo, 'causale', ins.causale)
               end,
             'prova', coalesce(
               case when d.rata_id is not null
                 then format('Deciso il %s: %s', to_char(d.fatta_il, 'DD/MM/YYYY'), coalesce(d.nota, d.famiglia)) end,
               case when sp.rata_id is not null and sp.pezzo is not null
                 then format('La nostra rata è %s volte il loro effetto da %s €: il fornitore la incassa in %s Ri.Ba.',
                             sp.pezzi, private.euro_it(sp.pezzo), sp.pezzi) end,
               case when sp.rata_id is not null
                 then format('La nostra rata è la somma esatta di %s loro effetti', sp.pezzi) end,
               case when ins.rata_id is not null
                 then format('Un insoluto di %s € copre questa rata (%s)', private.euro_it(ins.importo), ins.causale) end,
               'Risulta a noi e in nessun documento caricato')) as riga,
           3 as ordine, coalesce(n.importo_proposto, n.importo) as peso
    from nostre_fuori n
    left join decisi_rate d on d.rata_id = n.rata_id
    left join spezza sp on sp.rata_id = n.rata_id
    left join (select * from insoluto_rata union all select * from insoluto_avviso) ins
           on ins.rata_id = n.rata_id
  ), righe_loro_fuori as (
    select jsonb_build_object(
             'chiave', 'lor:' || l.id::text,
             'stato', case when de.id is not null then 'spiegata'
                           when sp.rata_id is not null then 'spiegata'
                           -- Una nota di credito già collegata ha già fatto il
                           -- suo lavoro: il debito è sceso di quell'importo.
                           when nc.stornato > 0 then 'spiegata'
                           else 'da_decidere' end,
             'famiglia', coalesce(de.famiglia,
                           case when l.importo < 0 then 'nota_credito'
                                when sp.rata_id is not null then 'rata_non_spezzata'
                                when a.effetto_id is not null then a.famiglia
                                when am.effetto_id is not null then 'rata_non_spezzata'
                                -- La fattura c'è (`mai_vista` non l'ha trovata
                                -- estranea) ma nessuna rata aperta le somiglia:
                                -- è un effetto ripresentato su una rata già
                                -- chiusa, non una fattura che ci manca.
                                when mv.effetto_id is null then 'data_spostata'
                                else 'fattura_mancante' end),
             'azione', coalesce(de.azione,
                         case when l.importo < 0 then
                                case when nc.nota_id is not null and nc.stornato = 0
                                     then 'collega_nota_credito'
                                     else 'accetta_senza_modifica' end
                              when sp.rata_id is not null then 'spezza_rata'
                              when a.famiglia = 'metodo_sbagliato' then 'correggi_metodo'
                              when a.famiglia = 'data_spostata' then 'sposta_scadenza'
                              when am.effetto_id is not null then 'spezza_rata'
                              else 'accetta_senza_modifica' end),
             'automatica', false,
             'nostro', case
                 when a.effetto_id is not null
                   then jsonb_build_object('rata_id', a.rata_id, 'fornitore', a.fornitore,
                          'numero_fattura', a.numero_fattura, 'scadenza', a.scadenza,
                          'importo', l.importo, 'metodo', a.metodo, 'fuori_distinta', true)
                 when am.effetto_id is not null
                   then jsonb_build_object('rata_id', am.rata_id, 'fornitore', am.fornitore,
                          'numero_fattura', am.numero_fattura, 'scadenza', am.scadenza,
                          'importo', am.importo, 'metodo', am.metodo, 'fuori_distinta', true) end,
             'loro', jsonb_build_object('effetto_id', l.id, 'numero', l.numero,
                        'fornitore', l.fornitore, 'importo', l.importo, 'riga', l.riga,
                        'documento', l.nome_file),
             'scarto', l.importo,
             'proposta', case
                 when nc.nota_id is not null
                   then jsonb_build_object('nota', jsonb_build_object(
                          'id', nc.nota_id, 'company_id', nc.company_id,
                          'numero_fattura', nc.numero_fattura, 'data_fattura', nc.data_fattura,
                          'cedente_ragione_sociale', nc.cedente_ragione_sociale,
                          'totale_documento', nc.totale_documento,
                          'imponibile_totale', nc.imponibile_totale, 'iva_totale', nc.iva_totale),
                        'stornato', nc.stornato)
                 when a.effetto_id is not null
                   then jsonb_build_object('rata_id', a.rata_id, 'metodo', a.metodo,
                                           'scadenza', a.scadenza, 'nuova_scadenza', t.booking_date)
                 when am.effetto_id is not null
                   then jsonb_build_object('rata_id', am.rata_id, 'pezzi', am.pezzi,
                                           'importo_pezzo', l.importo, 'importo_rata', am.importo,
                                           'metodo', am.metodo, 'scadenza', am.scadenza,
                                           'nuova_scadenza', t.booking_date) end,
             'prova', coalesce(
               case when de.id is not null
                 then format('Deciso il %s: %s', to_char(de.fatta_il, 'DD/MM/YYYY'), coalesce(de.nota, de.famiglia)) end,
               case when l.importo < 0 and nc.stornato > 0
                 then format('La nota di credito %s è già collegata e ha ridotto il debito di %s €: la banca l''ha scalata dentro la distinta',
                             coalesce(nc.numero_fattura, '—'), private.euro_it(nc.stornato)) end,
               case when l.importo < 0 and nc.nota_id is not null
                 then format('È la nostra nota di credito %s da %s €, che la banca ha scalato qui: collegala alla fattura e il debito scende',
                             coalesce(nc.numero_fattura, '—'), private.euro_it(- l.importo)) end,
               case when l.importo < 0
                 then format('La banca ha scalato una nota di credito da %s € che da noi non risulta registrata',
                             private.euro_it(- l.importo)) end,
               case when sp.rata_id is not null
                 then 'Fa parte della rata da spezzare qui sopra' end,
               case when a.famiglia = 'metodo_sbagliato'
                 then format('La fattura %s c''è, con l''importo giusto, e da noi il metodo è %s',
                             coalesce(a.numero_fattura, '—'), coalesce(a.metodo, 'non scritto')) end,
               case when a.famiglia = 'data_spostata'
                 then format('Stessa fattura e stesso importo, ma la nostra scadenza è il %s',
                             to_char(a.scadenza, 'DD/MM/YYYY')) end,
               case when am.effetto_id is not null
                 then format('La fattura %s da %s € da noi è UNA rata al %s (%s): il fornitore la incassa in %s Ri.Ba. da %s €',
                             coalesce(am.numero_fattura, '—'), private.euro_it(am.importo),
                             coalesce(to_char(am.scadenza, 'DD/MM/YYYY'), 'senza data'),
                             coalesce(am.metodo, 'metodo non scritto'), am.pezzi, private.euro_it(l.importo)) end,
               case when mv.effetto_id is null
                 then 'La fattura c''è, ma nessuna rata aperta di questo importo: l''effetto è stato presentato su una rata già chiusa' end,
               'Nessuna nostra fattura con questo numero né con questo importo')) as riga,
           4 as ordine, l.importo as peso
    from loro_fuori l
    left join decisi_effetti de on de.id = l.id
    left join spezza sp on sp.effetti @> jsonb_build_array(jsonb_build_object('id', l.id))
    left join altrove a on a.effetto_id = l.id
    left join altrove_multiplo am on am.effetto_id = l.id and a.effetto_id is null
    left join mai_vista mv on mv.effetto_id = l.id
    left join note_credito nc on nc.effetto_id = l.id
  ), tutte as (
    select riga, ordine, peso from righe_abbinate
    union all select riga, ordine, peso from righe_scarto
    union all select riga, ordine, peso from righe_nostre_fuori
    union all select riga, ordine, peso from righe_loro_fuori
  )
  select jsonb_agg(x.riga order by x.ordine, x.peso desc),
         count(*) filter (where x.riga->>'stato' = 'da_decidere')::int
    into v_righe, v_da_decidere
  from tutte x;

  select coalesce(sum(round(coalesce(nullif(r->>'importo_proposto', '')::numeric,
                                     (r->>'importo')::numeric), 2)), 0)
    into v_nostro
  from jsonb_array_elements(p->'rate') r;

  select coalesce(sum(round(e.importo, 2)), 0) into v_loro
  from public.distinta_effetti_documento e
  join public.distinta_documenti d on d.id = e.documento_id and d.rimosso_il is null
  where e.movimento_id = p_movimento and d.genere in ('distinta', 'contabile');

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'nome_file', d.nome_file, 'genere', d.genere,
           'via_lettura', d.via_lettura, 'effetti', d.effetti,
           'importo_totale', d.importo_totale, 'caricato_il', d.caricato_il)
         order by d.caricato_il), '[]'::jsonb)
    into v_docs
  from public.distinta_documenti d
  where d.movimento_id = p_movimento and d.rimosso_il is null;

  return jsonb_build_object(
    'strumento', p->>'strumento',
    'data', p->>'data',
    'importo_banca', (p->>'importo_banca')::numeric,
    'residuo', (p->>'residuo')::numeric,
    'riconciliato', (p->>'riconciliato')::boolean,
    'altri_addebiti_quel_giorno', (p->>'altri_addebiti_quel_giorno')::int,
    'nostro', round(v_nostro, 2),
    'loro', round(v_loro, 2),
    -- I due scarti si leggono insieme: quello contro la banca è il pagamento,
    -- quello contro i documenti dice se l'ufficio e la banca si parlano.
    'scarto_banca', round((p->>'residuo')::numeric - v_nostro, 2),
    'scarto_documenti', round((p->>'residuo')::numeric - v_loro, 2),
    'documenti', v_docs,
    'da_decidere', coalesce(v_da_decidere, 0),
    'righe', coalesce(v_righe, '[]'::jsonb));
end
$$;

revoke all on function public.distinta_confronto(uuid) from public, anon;
grant execute on function public.distinta_confronto(uuid) to authenticated, service_role;

comment on function public.distinta_confronto(uuid) is
  'Il confronto di una distinta Ri.Ba./RID effetto per effetto: nostro, loro, scarto. Ogni riga finisce fra le abbinate, le differenze spiegate (con il nome della famiglia e la prova aritmetica) o quelle da decidere. Non scrive niente.';

notify pgrst, 'reload schema';
