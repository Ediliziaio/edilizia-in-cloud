-- 20290817100000_costo_previsto_commesse.sql
--
-- Il costo previsto di MOLTE commesse in una lettura (07/12/2026), per il margine cantieri
-- «a fine lavori» del riepilogo commesse.
--
-- Perché. Il riepilogo mostrava un margine cantieri del 39% su Demo Azienda 2 contro il 3,2%
-- delle commesse finite: le commesse aperte hanno il ricavo intero e i costi a metà. Il rimedio è
-- contare le aperte col costo previsto delle lavorazioni. Dal browser (cinque tabelle per 118
-- commesse, coi controlli di riga) ci volevano 6-8 secondi a tabella e le persone andavano in
-- timeout, rallentando tutta la pagina. Qui lo stesso conto prende ~45 ms per 289 commesse.
--
-- Il conto è quello di src/lib/orders/economiaFasi.ts (costoPrevisto) come lo usa la scheda
-- commessa (useCostoPrevistoCommessa: niente piani di manodopera né ambiti pianificati), per
-- gruppo = lavorazione, più un gruppo «senza fase» (righe e assegnazioni senza lavorazione o su
-- una lavorazione che non c'è più):
--   lavoro    = Σ cost_preventivo delle persone + Σ cost_preventivo/(1+IVA) delle ditte;
--               se è zero, Σ quantità × costo_manodopera delle voci previste della lavorazione.
--   materiali = Σ quantità × (purchase_price se > 0, altrimenti standard_cost) delle righe
--               materiale; se è zero, Σ quantità × costo_materiali delle voci.
--   incompleto: la lavorazione ha voci senza alcun costo e nessun lavoro dalle assegnazioni.
-- parziale = qualche lavorazione con previsto zero o incompleto (il gruppo «senza fase» escluso),
-- la stessa regola di lavorazioniSenzaPrevisto.
--
-- Diritti. Come public.economia_commesse dopo 20290801124900: chi ha regole commerciali
-- ristrette passa dal ramo che legge da invoker (viste *_visibili e regole di riga); gli altri
-- dal ramo definer, che legge le tabelle una volta sola ma solo per le commesse visibili
-- (private.office_visible_order) su cui si ha il diritto «costs» (private.office_order_rights).
-- Senza quel diritto la commessa non torna affatto.

-- Ramo definer: tabelle grezze, commesse già filtrate per diritto.
create or replace function private.costo_previsto_commesse_raw(p_ids uuid[])
returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ids as (
    select o.id
      from public.orders o
     cross join lateral (select private.office_order_rights(o.id) as rights offset 0) r
     where o.id = any (p_ids)
       and private.office_visible_order(o.id)
       and coalesce((r.rights->>'costs')::boolean, false)
  ),
  fasi as (select f.id, f.order_id from public.order_work_phases f where f.order_id in (select id from ids)),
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
      from public.order_work_phase_voci v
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

-- Ramo invoker: stesse regole, ma ogni lettura passa dalle regole di riga e dalle viste
-- *_visibili (i costi delle voci solo a chi ha «Costi»). Per le aziende con regole ristrette.
create or replace function private.costo_previsto_commesse_rls(p_ids uuid[])
returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
language sql
stable
set search_path = ''
as $$
  with ids as (
    select o.id
      from public.orders o
     cross join lateral (select private.office_order_rights(o.id) as rights offset 0) r
     where o.id = any (p_ids)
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

-- Ingresso pubblico, invoker: sceglie il ramo come public.economia_commesse.
create or replace function public.costo_previsto_commesse(p_ids uuid[])
returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000 then
    raise exception 'Al massimo 1000 commesse per lettura' using errcode = '22023';
  end if;
  if private.commercial_rpc_restricted(null::uuid, array[]::uuid[] || coalesce(p_ids, array[]::uuid[])) then
    if coalesce(current_setting('role', true), '') <> 'authenticated' or current_user <> 'authenticated' then
      raise exception 'Authenticated resource-aware reader required' using errcode = '42501';
    end if;
    return query select * from private.costo_previsto_commesse_rls(p_ids);
    return;
  end if;
  perform private.commercial_rpc_assert_legacy(null::uuid, array[]::uuid[] || coalesce(p_ids, array[]::uuid[]));
  return query select * from private.costo_previsto_commesse_raw(p_ids);
end
$$;

comment on function public.costo_previsto_commesse(uuid[]) is
  'Costo previsto (senza IVA), numero di lavorazioni e previsto parziale per commessa: lo stesso conto di economiaFasi/useCostoPrevistoCommessa. Solo commesse visibili col diritto sui costi. 20290817100000.';

revoke all on function private.costo_previsto_commesse_raw(uuid[]) from public, anon;
revoke all on function private.costo_previsto_commesse_rls(uuid[]) from public, anon;
revoke all on function public.costo_previsto_commesse(uuid[]) from public, anon;
grant execute on function private.costo_previsto_commesse_raw(uuid[]) to authenticated, service_role;
grant execute on function private.costo_previsto_commesse_rls(uuid[]) to authenticated, service_role;
grant execute on function public.costo_previsto_commesse(uuid[]) to authenticated, service_role;
