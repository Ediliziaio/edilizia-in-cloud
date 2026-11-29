-- «A corpo» si misura a percentuale, nel rendiconto come nel verbale SAL
-- ──────────────────────────────────────────────────────────────────────
-- 29/11/2026.
--
-- La bozza del verbale SAL lo sa dal primo giorno (`SalDraftPhases`: `measured` è falso quando
-- l'unità è «corpo» o «a corpo», e la riga chiede la percentuale). La griglia dell'avanzamento del
-- giorno no: `rendiconto_lavorazioni_del_giorno` guardava solo se la quantità di contratto era
-- maggiore di zero, e una voce «a corpo» ha quantità 1. Risultato, sulla stessa lavorazione —
-- «Oneri della sicurezza, a corpo» — il verbale chiedeva «quanti per cento» e il rendiconto del
-- giorno chiedeva «quanti a corpo», dove per dire «fatto il 40%» si doveva scrivere 0,4.
--
-- La regola passa in una funzione sola, così i due documenti non possono più divergere. Il
-- salvataggio non cambia: decide il modo da quello che la riga manda (percentuale o quantità), e
-- quindi segue la griglia da sé.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

create or replace function public.avanzamento_a_corpo(p_unita text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select coalesce(lower(btrim(p_unita)) in ('corpo', 'a corpo'), false);
$function$;

revoke all on function public.avanzamento_a_corpo(text) from public, anon;
grant execute on function public.avanzamento_a_corpo(text) to authenticated;

comment on function public.avanzamento_a_corpo(text) is
  'Vero se quell''unità di misura vuol dire «a corpo»: la lavorazione si misura a percentuale, non a quantità. Stessa regola della bozza del verbale SAL.';

create or replace function public.rendiconto_lavorazioni_del_giorno(
  p_order uuid,
  p_origine text default 'rendiconto',
  p_documento uuid default null
)
returns table (
  fase_id uuid,
  fase text,
  sottofase_id uuid,
  lavorazione text,
  livello text,
  modo text,
  unita text,
  quantita_contratto numeric,
  quantita_fatta numeric,
  percentuale integer,
  a_movimenti boolean,
  quantita_del_giorno numeric,
  percentuale_del_giorno numeric,
  voce_computo_id uuid,
  voci_disponibili integer
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_uid uuid := (select auth.uid()); v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_uid is null or v_company is null then
    return;
  end if;
  -- Stesso cancello di `campo_quantita_sottofasi`: chi è sul cantiere o chi vede le commesse.
  if not (public.user_assigned_to_order(p_order)
          or exists (select 1 from public.order_employees oe
                       join public.employees e on e.id = oe.employee_id
                      where oe.order_id = p_order and e.user_id = v_uid)
          or public.has_permission_for_company(v_uid, 'can_view_orders', v_company)) then
    return;
  end if;

  return query
    with base as (
      select f.id as fase_id, f.name as fase, s.id as sottofase_id, s.name as lavorazione,
             s.modo_avanzamento, s.quantita_fatta, s.percentuale, s.a_movimenti,
             coalesce(s.unita_contratto, (select max(v.unita) from public.order_work_phase_voci v where v.subphase_id = s.id)) as unita,
             coalesce(s.quantita_contratto, public.sottofase_quantita_totale(s.id)) as quantita_contratto,
             m.quantita as quantita_del_giorno,
             m.percentuale as percentuale_del_giorno,
             (select v.id from public.order_work_phase_voci v where v.subphase_id = s.id limit 1) as voce_computo_id,
             f.position as ord_fase, f.created_at as ord_nata, s.position as ord_sotto, s.name as ord_nome
        from public.order_work_phases f
        join public.order_work_subphases s on s.phase_id = f.id
        left join public.avanzamento_movimenti m
               on m.sottofase_id = s.id
              and m.origine = p_origine
              and p_documento is not null
              and m.documento_id = p_documento
       where f.order_id = p_order
    ),
    righe as (
      select b.fase_id, b.fase, b.sottofase_id, b.lavorazione, 'sottofase'::text as livello,
             coalesce(b.modo_avanzamento,
                      case when b.quantita_contratto > 0 and not public.avanzamento_a_corpo(b.unita)
                           then 'quantita' else 'percentuale' end) as modo,
             b.unita, b.quantita_contratto, b.quantita_fatta, b.percentuale,
             coalesce(b.a_movimenti, false) as a_movimenti,
             b.quantita_del_giorno, b.percentuale_del_giorno, b.voce_computo_id,
             0 as voci_disponibili,
             b.ord_fase, b.ord_nata, b.ord_sotto, b.ord_nome
        from base b

      union all

      -- La fase senza sottofasi è lei stessa la lavorazione da misurare: a percentuale, come già fa
      -- il rapportino. `voci_disponibili` dice se c'è la strada migliore (dividerla nelle sue voci).
      select f.id, f.name, null::uuid, f.name, 'fase'::text,
             'percentuale'::text,
             null::text,
             null::numeric,
             null::numeric,
             f.percentuale,
             exists (select 1 from public.avanzamento_movimenti x
                      where x.fase_id = f.id and x.livello = 'fase'),
             null::numeric,
             m.percentuale,
             null::uuid,
             (select count(*)::integer from public.order_work_phase_voci v where v.phase_id = f.id),
             f.position, f.created_at, 0, f.name
        from public.order_work_phases f
        left join public.avanzamento_movimenti m
               on m.fase_id = f.id
              and m.livello = 'fase'
              and m.origine = p_origine
              and p_documento is not null
              and m.documento_id = p_documento
       where f.order_id = p_order
         and not exists (select 1 from public.order_work_subphases s where s.phase_id = f.id)
    )
    select r.fase_id, r.fase, r.sottofase_id, r.lavorazione, r.livello, r.modo, r.unita,
           r.quantita_contratto, r.quantita_fatta, r.percentuale, r.a_movimenti,
           r.quantita_del_giorno, r.percentuale_del_giorno, r.voce_computo_id, r.voci_disponibili
      from righe r
     order by r.ord_fase nulls last, r.ord_nata, r.ord_sotto nulls last, r.ord_nome;
end;
$function$;

revoke all on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid) from public, anon;
grant execute on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid) to authenticated;
