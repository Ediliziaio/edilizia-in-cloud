-- Quello che un altro documento ha già dichiarato oggi, scritto nella riga
-- ──────────────────────────────────────────────────────────────────────
-- 29/11/2026.
--
-- Il registro dei movimenti impedisce il doppio conteggio di UNO stesso documento: l'indice unico
-- (origine, documento, lavorazione) fa sì che risalvare il rendiconto di oggi SOSTITUISCA il suo
-- movimento invece di aggiungerne un altro. Provato: 12 m² salvati due volte restano 12.
--
-- Fra documenti DIVERSI, invece, i movimenti si sommano — ed è giusto che sia così, perché due
-- squadre possono davvero lavorare sulla stessa lavorazione nello stesso giorno. Il guaio è che il
-- rendiconto del giorno nasce di solito DAI rapportini di quel giorno: se il caposquadra dichiara
-- 12 m² di gres nel rapportino e poi l'ufficio li ridichiara nel rendiconto, la lavorazione risulta
-- a 24 m² su 40 (il 60% invece del 30%) e nessuno lo vede — finché il numero non entra in un SAL.
--
-- Non si blocca (il caso delle due squadre è vero) e non si indovina: si DICE. La griglia riceve,
-- per ogni lavorazione, quanto gli altri documenti hanno già dichiarato in QUEL giorno e chi l'ha
-- dichiarato, e lo scrive nella riga prima che qualcuno scriva un numero. È la stessa scelta che il
-- rendiconto fa già per le righe a prezzo: «Ci sono N rapportini nuovi di questo giorno», segnalato
-- invece di essere aggiunto due volte.
--
-- `p_data` è facoltativo: senza, le due colonne nuove sono nulle e la funzione si comporta come
-- prima.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

drop function if exists public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid);

create or replace function public.rendiconto_lavorazioni_del_giorno(
  p_order uuid,
  p_origine text default 'rendiconto',
  p_documento uuid default null,
  p_data date default null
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
  voci_disponibili integer,
  altrove_quantita numeric,
  altrove_percentuale numeric,
  altrove_da text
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
    with altrove as (
      -- Quello che hanno dichiarato, in questo giorno, i documenti che non sono questo. Il saldo di
      -- apertura non è una dichiarazione di nessuno: resta fuori.
      select m.sottofase_id, m.fase_id, m.livello,
             sum(m.quantita) as quantita,
             max(m.percentuale) as percentuale,
             min(m.origine) as origine
        from public.avanzamento_movimenti m
       where m.order_id = p_order
         and p_data is not null
         and m.data = p_data
         and m.origine <> 'apertura'
         and not (m.origine = p_origine and m.documento_id is not distinct from p_documento)
       group by m.sottofase_id, m.fase_id, m.livello
    ),
    base as (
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
             a.quantita as altrove_quantita, a.percentuale as altrove_percentuale, a.origine as altrove_da,
             b.ord_fase, b.ord_nata, b.ord_sotto, b.ord_nome
        from base b
        left join altrove a on a.sottofase_id = b.sottofase_id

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
             a.quantita, a.percentuale, a.origine,
             f.position, f.created_at, 0, f.name
        from public.order_work_phases f
        left join public.avanzamento_movimenti m
               on m.fase_id = f.id
              and m.livello = 'fase'
              and m.origine = p_origine
              and p_documento is not null
              and m.documento_id = p_documento
        left join altrove a on a.fase_id = f.id and a.livello = 'fase'
       where f.order_id = p_order
         and not exists (select 1 from public.order_work_subphases s where s.phase_id = f.id)
    )
    select r.fase_id, r.fase, r.sottofase_id, r.lavorazione, r.livello, r.modo, r.unita,
           r.quantita_contratto, r.quantita_fatta, r.percentuale, r.a_movimenti,
           r.quantita_del_giorno, r.percentuale_del_giorno, r.voce_computo_id, r.voci_disponibili,
           r.altrove_quantita, r.altrove_percentuale, r.altrove_da
      from righe r
     order by r.ord_fase nulls last, r.ord_nata, r.ord_sotto nulls last, r.ord_nome;
end;
$function$;

revoke all on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid, date) from public, anon;
grant execute on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid, date) to authenticated;

comment on function public.rendiconto_lavorazioni_del_giorno(uuid, text, uuid, date) is
  'Le lavorazioni della commessa per la griglia «Avanzamento del giorno»: le sottofasi con quantità e unità di contratto e, per le fasi che non hanno sottofasi, la fase stessa a percentuale. In più, con p_data, quanto un ALTRO documento ha già dichiarato in quel giorno sulla stessa lavorazione: serve a non contare due volte lo stesso lavoro. Nessun importo: la usa anche chi non ha il permesso Costi.';
