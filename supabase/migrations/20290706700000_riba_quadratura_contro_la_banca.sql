-- ============================================================================
-- La quadratura delle Ri.Ba. contro la banca (30/11/2026)
-- ----------------------------------------------------------------------------
-- La banca è l'unica prova di quello che è stato davvero addebitato. Se le
-- Ri.Ba. che risultano per una scadenza non fanno la cifra che la banca ha
-- ritirato, nello scadenzario manca o avanza qualcosa — e si deve vedere il
-- giorno dopo l'addebito, non tre mesi dopo.
--
-- Su Impresa Vulcano, con questo confronto, la spia si sarebbe accesa il 31
-- agosto: la banca aveva ritirato 49.287,74 € e noi ne contavamo 24.616.
-- Nessuno se n'è accorto fino a fine novembre.
--
-- `riba_quadratura_distinte` mette ogni distinta accanto alle nostre Ri.Ba.
-- `scadenzario_quadratura` dà i numeri che devono stare a zero: se lo sono, lo
-- scadenzario è completo; se no, ognuno dice cosa manca e dove si chiude.
--
-- NOTA: l'abbinamento di questa migrazione («la prima distinta con data uguale
-- o successiva alla scadenza») è sbagliato quando la banca è collegata da meno
-- tempo delle fatture: la prima distinta si prende tutto l'arretrato
-- precedente. Lo corregge `20290706800000`.
-- ============================================================================

create or replace function public.riba_quadratura_distinte(p_company_id uuid)
returns table(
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
  ), distinte as (
    select b.id, b.booking_date, abs(b.amount) as importo,
           coalesce(b.reconciliation_status, '') = 'reconciled' as riconciliata
    from public.bank_transactions b cross join permesso
    where permesso.puo and b.company_id = p_company_id and b.amount < 0
      and b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
  ), nostre as (
    select r.scadenza, sum(r.importo) as importo, count(*)::int as quante
    from public.rate_fornitori r cross join permesso
    where permesso.puo and r.company_id = p_company_id and r.metodo = 'riba'
      and r.stato <> 'stornata' and r.scadenza is not null
    group by r.scadenza
  ), abbinate as (
    select n.scadenza, n.importo, n.quante,
           (select d.id from distinte d where d.booking_date >= n.scadenza
             order by d.booking_date limit 1) as distinta
    from nostre n
  ), per_distinta as (
    select a.distinta, sum(a.importo) as importo, sum(a.quante)::int as quante
    from abbinate a group by a.distinta
  )
  select d.booking_date, d.id, d.importo, d.riconciliata,
         coalesce(p.quante, 0), coalesce(p.importo, 0),
         round(coalesce(p.importo, 0) - d.importo, 2),
         case when d.importo > 0 then round((coalesce(p.importo, 0) - d.importo) / d.importo * 100, 1) end
  from distinte d left join per_distinta p on p.distinta = d.id
  union all
  select null::date, null::uuid, null::numeric, null::boolean,
         coalesce(p.quante, 0), coalesce(p.importo, 0), null::numeric, null::numeric
  from per_distinta p where p.distinta is null
  order by 1 nulls last;
$$;

revoke all on function public.riba_quadratura_distinte(uuid) from public, anon;
grant execute on function public.riba_quadratura_distinte(uuid) to authenticated, service_role;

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
  ), distinte as (
    select count(*)::int n, coalesce(sum(abs(b.amount)), 0) tot
    from public.bank_transactions b cross join permesso
    where permesso.puo and b.company_id = p_company_id and b.amount < 0
      and b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
      and coalesce(b.reconciliation_status,'') <> 'reconciled'
  ), scarti as (
    select count(*)::int n, coalesce(max(abs(q.scarto)), 0) massimo
    from public.riba_quadratura_distinte(p_company_id) q
    where q.data_distinta is not null and abs(coalesce(q.scarto, 0)) > 1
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
    'distinte_non_riconciliate', jsonb_build_object('quante', d.n, 'importo', d.tot),
    'distinte_con_scarto',    jsonb_build_object('quante', x.n, 'scarto_massimo', x.massimo),
    'uscite_banca_non_abbinate', jsonb_build_object('quante', u.n, 'importo', u.tot)
  )
  from non_registrate n, senza_data s, note c, distinte d, scarti x, uscite u;
$$;

revoke all on function public.scadenzario_quadratura(uuid) from public, anon;
grant execute on function public.scadenzario_quadratura(uuid) to authenticated, service_role;

comment on function public.scadenzario_quadratura(uuid) is
  'I sei numeri che dicono se lo scadenzario è completo: fatture ricevute non registrate, rate senza scadenza, note di credito non collegate, distinte Ri.Ba. non riconciliate, distinte con uno scarto, uscite bancarie non abbinate. Tutti a zero = i conti tornano.';
