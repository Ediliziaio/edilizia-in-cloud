-- ============================================================================
-- Correzione dell'abbinamento distinta ↔ Ri.Ba. (30/11/2026)
-- ----------------------------------------------------------------------------
-- «La prima distinta con data uguale o successiva alla scadenza» non va bene: i
-- movimenti bancari partono da quando la banca è stata collegata, e la prima
-- distinta si prendeva TUTTO l'arretrato precedente. Su Vulcano la distinta del
-- 31/08 si ritrovava addosso 375 Ri.Ba. per 644.429 €, scarto +1207%: un numero
-- che non dice niente, e una spia che suona sempre non la guarda nessuno.
--
-- Una Ri.Ba. appartiene a una distinta solo se quella distinta la ritira entro
-- una settimana dalla scadenza: la banca addebita lo stesso giorno o il primo
-- utile (le Ri.Ba. del 31/10 sono state ritirate il 2 novembre). Quello che
-- resta fuori esce in tre righe a sé:
--   · `futura` — la distinta non è ancora arrivata;
--   · `senza_distinta` — scaduta e mai ritirata, o periodo che la banca non
--     copre: è qui che si legge l'arretrato;
--   · `senza_data` — la Ri.Ba. non ha scadenza né pagamento.
--
-- La data di una Ri.Ba. è la sua scadenza; per quelle senza scadenza ma segnate
-- pagate vale il giorno del pagamento, altrimenti sparirebbero dal confronto.
-- ============================================================================

drop function if exists public.riba_quadratura_distinte(uuid);

create or replace function public.riba_quadratura_distinte(p_company_id uuid)
returns table(
  riga            text,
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
    select coalesce(r.scadenza, r.pagata_il) as data, sum(r.importo) as importo, count(*)::int as quante
    from public.rate_fornitori r cross join permesso
    where permesso.puo and r.company_id = p_company_id and r.metodo = 'riba'
      and r.stato <> 'stornata'
    group by 1
  ), abbinate as (
    select n.data, n.importo, n.quante,
           (select d.id from distinte d
             where n.data is not null and d.booking_date between n.data and n.data + 7
             order by d.booking_date limit 1) as distinta,
           (select max(d.booking_date) from distinte d) as ultima
    from nostre n
  ), per_distinta as (
    select a.distinta, sum(a.importo) as importo, sum(a.quante)::int as quante
    from abbinate a where a.distinta is not null group by a.distinta
  ), resto as (
    select case when a.data is null then 'senza_data'
                when a.ultima is null or a.data > a.ultima then 'futura'
                else 'senza_distinta' end as riga,
           sum(a.importo) as importo, sum(a.quante)::int as quante
    from abbinate a where a.distinta is null group by 1
  )
  select 'distinta', d.booking_date, d.id, d.importo, d.riconciliata,
         coalesce(p.quante, 0), coalesce(p.importo, 0),
         round(coalesce(p.importo, 0) - d.importo, 2),
         case when d.importo > 0 then round((coalesce(p.importo, 0) - d.importo) / d.importo * 100, 1) end
  from distinte d left join per_distinta p on p.distinta = d.id
  union all
  select r.riga, null::date, null::uuid, null::numeric, null::boolean,
         r.quante, r.importo, null::numeric, null::numeric
  from resto r
  order by 1, 2;
$$;

revoke all on function public.riba_quadratura_distinte(uuid) from public, anon;
grant execute on function public.riba_quadratura_distinte(uuid) to authenticated, service_role;

comment on function public.riba_quadratura_distinte(uuid) is
  'Ogni distinta Ri.Ba. addebitata dalla banca accanto alle Ri.Ba. che risultano per quella scadenza, con lo scarto. Una Ri.Ba. appartiene alla distinta che la ritira entro una settimana dalla scadenza; il resto esce in tre righe a sé: futura, senza_distinta (l''arretrato) e senza_data.';
