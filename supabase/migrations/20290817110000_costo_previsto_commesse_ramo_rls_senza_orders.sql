-- 20290817110000_costo_previsto_commesse_ramo_rls_senza_orders.sql
--
-- Correzione di 20290817100000. Il ramo invoker private.costo_previsto_commesse_rls leggeva
-- public.orders per filtrare gli id: per private.commessa_importi_lettori_scoperti era quindi un
-- lettore di orders non verificato (il suo testo contiene anche vat_rate, che qui è l'IVA delle
-- ditte in order_external_teams), e il guardiano zz_commessa_importi_guardia rifiutava (42501)
-- l'attivazione delle regole commerciali. In CI: «Complete offline database reconstruction»
-- rossa e pubblicazione di main ferma (07/12/2026, commit 161d058c1).
--
-- Il ramo non ha bisogno di orders: gli id arrivano dal chiamante e si filtrano con gli stessi
-- controlli del ramo definer (private.office_visible_order + diritto «costs» di
-- private.office_order_rights); le letture successive restano sotto le regole di riga e le viste
-- *_visibili. Conto e risultati identici.

create or replace function private.costo_previsto_commesse_rls(p_ids uuid[])
returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
language sql
stable
set search_path = ''
as $$
  with ids as (
    select x.id
      from unnest(p_ids) as x(id)
     cross join lateral (select private.office_order_rights(x.id) as rights offset 0) r
     where private.office_visible_order(x.id)
       and coalesce((r.rights->>'costs')::boolean, false)
  ),
  fasi as (select f.id, f.order_id from public.order_work_phases_visibili f where f.order_id in (select id from ids)),
  gruppo_righe as (
    select i.order_id, case when i.phase_id in (select id from fasi) then i.phase_id end as fase,
           sum(coalesce(i.quantity, 0) * case when coalesce(i.purchase_price, 0) > 0 then i.purchase_price else coalesce(i.standard_cost, 0) end) as mat
      from public.order_items i
     where i.order_id in (select id from ids) and i.natura_riga = 'materiale'
     group by 1, 2),
  gruppo_lavoro as (
    select x.order_id, case when x.phase_id in (select id from fasi) then x.phase_id end as fase, sum(x.c) as lav
      from (
        select e.order_id, e.phase_id, coalesce(e.cost_preventivo, 0) as c
          from public.order_employees e where e.order_id in (select id from ids)
        union all
        select t.order_id, t.phase_id, coalesce(t.cost_preventivo, 0) / (1 + coalesce(t.vat_rate, 0) / 100)
          from public.order_external_teams t where t.order_id in (select id from ids)
      ) x
     group by 1, 2),
  gruppo_voci as (
    select v.order_id, v.phase_id as fase,
           sum(greatest(coalesce(v.quantita, 0), 0) * greatest(coalesce(v.costo_manodopera, 0), 0)) as vl,
           sum(greatest(coalesce(v.quantita, 0), 0) * greatest(coalesce(v.costo_materiali, 0), 0)) as vm,
           count(*) filter (where not coalesce(v.costo_manodopera, 0) > 0 and not coalesce(v.costo_materiali, 0) > 0) as senza
      from public.order_work_phase_voci_visibili v
     where v.phase_id in (select id from fasi)
     group by 1, 2),
  gruppi as (select f.order_id, f.id as fase from fasi f union select id, null from ids),
  per_gruppo as (
    select g.order_id, g.fase, coalesce(l.lav, 0) as lav, coalesce(r.mat, 0) as mat,
           coalesce(v.vl, 0) as vl, coalesce(v.vm, 0) as vm, coalesce(v.senza, 0) as senza
      from gruppi g
      left join gruppo_lavoro l on l.order_id = g.order_id and l.fase is not distinct from g.fase
      left join gruppo_righe r on r.order_id = g.order_id and r.fase is not distinct from g.fase
      left join gruppo_voci v on v.order_id = g.order_id and v.fase is not distinct from g.fase),
  calcolo as (
    select p.order_id, p.fase,
           round((case when p.lav > 0 then p.lav else p.vl end) + (case when p.mat > 0 then p.mat else p.vm end), 2) as costo,
           (p.senza > 0 and not p.lav > 0) as incompleto
      from per_gruppo p)
  select c.order_id, sum(c.costo)::numeric, count(c.fase)::integer,
         coalesce(bool_or(c.fase is not null and (c.costo <= 0 or c.incompleto)), false)
    from calcolo c
   group by c.order_id
$$;

revoke all on function private.costo_previsto_commesse_rls(uuid[]) from public, anon;
grant execute on function private.costo_previsto_commesse_rls(uuid[]) to authenticated, service_role;
