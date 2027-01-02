-- I compensi aggiunti da «Provvigioni» (order_variable_compensations) sono un costo della commessa come la provvigione
-- del venditore, ma il margine leggeva solo order_salespeople. Una vista sola li mette insieme, ognuno una volta.
-- Stesso compenso = commessa, venditore, tipo e percentuale uguali, oppure il collegamento esplicito: vale quello della
-- commessa, salvo che sia pagato solo l'altro. È la regola di src/lib/orders/compensiDoppi.ts: si cambiano insieme.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace view private.compensi_commessa as
with aggiunti as (
  select v.order_id, v.gross_amount + v.bonus_amount as lordo, v.deduction_amount, v.status = 'paid' as pagato,
         g.id as gemella, g.is_paid as gemella_pagata
    from public.order_variable_compensations v
    join public.compensation_beneficiaries b on b.id = v.beneficiary_id
    left join lateral (
      select s.id, coalesce(s.is_paid, false) as is_paid from public.order_salespeople s
       where s.order_id = v.order_id
         and (s.id = v.legacy_order_salesperson_id
              or (b.source_type = 'salesperson' and b.source_id::text = s.salesperson_id::text
                  and v.compensation_type like 'percentage\_%' and v.compensation_type = s.commission_type
                  and v.compensation_value > 0 and v.compensation_value = s.commission_value))
       order by (s.id = v.legacy_order_salesperson_id) desc nulls last limit 1) g on true
   where v.status <> 'cancelled'
)
select s.order_id, s.commission_amount, s.deduction_amount
  from public.order_salespeople s
 where coalesce(s.is_paid, false)
    or not exists (select 1 from aggiunti a where a.order_id = s.order_id and a.gemella = s.id and a.pagato)
union all
select a.order_id, a.lordo, a.deduction_amount
  from aggiunti a
 where a.gemella is null or (a.pagato and not a.gemella_pagata);
revoke all on private.compensi_commessa from public, anon, authenticated;

-- I tre calcoli del margine leggono la vista al posto della tabella. Cambia solo quella parola: se il punto non si trova
-- una volta esatta ci si ferma, senza toccare niente. Gli a capo restano: le due funzioni contengono il testo della vista
-- alla lettera, e la ricostruzione del database lo controlla.
do $m$
declare
  v_def text;
  v_nuova text;
  v_punto constant text := 'FROM\s+(public\.)?order_salespeople osp(\s+)WHERE osp\.order_id = o\.id';
  v_f text;
begin
  v_def := pg_get_viewdef('private.office_order_economics_base'::regclass, true);
  if v_def !~ 'private\.compensi_commessa' then
    if (select count(*) from regexp_matches(v_def, v_punto, 'g')) <> 1 then
      raise exception 'office_order_economics_base: punto delle provvigioni non trovato';
    end if;
    v_nuova := regexp_replace(v_def, v_punto, 'FROM private.compensi_commessa osp\2WHERE osp.order_id = o.id');
    execute 'create or replace view private.office_order_economics_base as ' || v_nuova;
  end if;
  foreach v_f in array array['private.office_order_economics_projection', 'public.ordine_margine_valuta'] loop
    v_def := pg_get_functiondef(v_f::regproc);
    continue when v_def ~ 'private\.compensi_commessa';
    if (select count(*) from regexp_matches(v_def, v_punto, 'g')) <> 1 then
      raise exception '%: punto delle provvigioni non trovato', v_f;
    end if;
    execute regexp_replace(v_def, v_punto, 'FROM private.compensi_commessa osp\2WHERE osp.order_id = o.id');
  end loop;

  v_def := pg_get_functiondef('public.tg_ordine_margine()'::regprocedure);
  if v_def !~ 'order_variable_compensations' then
    v_nuova := regexp_replace(v_def, '(WHEN ''order_salespeople''\s+THEN ''una provvigione'')',
      E'\\1\n    WHEN ''order_variable_compensations'' THEN ''una provvigione''');
    if v_nuova = v_def then raise exception 'tg_ordine_margine: punto delle provvigioni non trovato'; end if;
    execute v_nuova;
  end if;
end $m$;

drop trigger if exists trg_margine_commessa on public.order_variable_compensations;
create trigger trg_margine_commessa after insert or update or delete on public.order_variable_compensations
  for each row execute function public.tg_ordine_margine();
