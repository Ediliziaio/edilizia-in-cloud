-- La provvigione «% sul venduto» conta anche le varianti approvate (22/12/2026).
--
-- Fino a qui il database la calcolava su orders.total_amount: il contratto iniziale. La commessa
-- invece vale contratto + varianti approvate ovunque (margine, IVA, limite delle fasi).
--
-- * Base del «% sul venduto»: total_amount + commessa_varianti_approvate(ordine).
-- * Si ricalcola quando una variante viene approvata, annullata, cambiata d'importo o cancellata.
-- * Una provvigione già pagata non si riscrive più da sola: è la cifra versata al venditore.
--   Se il pagamento si riapre, si ricalcola col venduto di adesso.
-- * «Fisso» e «% sull'incassato» restano come sono.
--
-- Nessuna riga esistente viene toccata: le provvigioni aperte prendono la regola nuova alla prima
-- modifica della commessa, delle rate, delle varianti o della provvigione stessa.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $m$
declare
  -- Il numero nei nomi interni è l'OID della funzione pubblica: si calcola, non si scrive.
  v_calcolo  oid := 'public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)'::regprocedure;
  v_ricalcolo oid := 'public.refresh_order_salespeople_commissions(uuid)'::regprocedure;
  f regprocedure;
  v_def text;
  c_prima constant text := 'RETURN ROUND(COALESCE(v_order.total_amount, 0) * COALESCE(p_commission_value, 0) / 100, 2);';
  c_dopo  constant text := 'RETURN ROUND((COALESCE(v_order.total_amount, 0) + public.commessa_varianti_approvate(p_order_id)) * COALESCE(p_commission_value, 0) / 100, 2);';
  r_prima constant text := 'WHERE os.order_id = p_order_id;';
  r_dopo  constant text := 'WHERE os.order_id = p_order_id AND NOT os.is_paid;';
begin
  foreach f in array array[
    format('private.commercial_raw_rpc_%s(uuid,uuid,text,numeric)', v_calcolo)::regprocedure,
    format('private.commercial_rls_rpc_%s(uuid,uuid,text,numeric)', v_calcolo)::regprocedure] loop
    v_def := pg_get_functiondef(f);
    if position(c_dopo in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, c_prima, ''))) <> length(c_prima) then
      raise exception 'Calcolo della provvigione diverso da quello atteso: %', f;
    end if;
    execute replace(v_def, c_prima, c_dopo);
  end loop;

  foreach f in array array[
    format('private.commercial_raw_rpc_%s(uuid)', v_ricalcolo)::regprocedure,
    format('private.commercial_rls_rpc_%s(uuid)', v_ricalcolo)::regprocedure] loop
    v_def := pg_get_functiondef(f);
    if position(r_dopo in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r_prima, ''))) <> length(r_prima) then
      raise exception 'Ricalcolo delle provvigioni diverso da quello atteso: %', f;
    end if;
    execute replace(v_def, r_prima, r_dopo);
  end loop;

  -- Il ricalcolo si chiama per nome interno, come fanno già i trigger su commessa e rate.
  execute format($f$
    create or replace function public.refresh_order_salespeople_commissions_from_variation()
    returns trigger language plpgsql security definer set search_path = '' as $b$
    declare v_ordine uuid;
    begin
      for v_ordine in
        select distinct x.order_id from (values
          (case when tg_op <> 'INSERT' and old.status = 'approvato' then old.order_id end),
          (case when tg_op <> 'DELETE' and new.status = 'approvato' then new.order_id end)) x(order_id)
         -- La commessa può essere già cancellata: le varianti cadono con lei, in cascata.
         where exists (select 1 from public.orders o where o.id = x.order_id)
           and exists (select 1 from public.order_salespeople s
                        where s.order_id = x.order_id and s.commission_type = 'percentage_sold' and not s.is_paid)
      loop
        perform private.commercial_raw_rpc_%s(v_ordine);
      end loop;
      return null;
    end $b$ $f$, v_ricalcolo);
end $m$;

revoke all on function public.refresh_order_salespeople_commissions_from_variation() from public, anon, authenticated;

drop trigger if exists trg_refresh_order_salespeople_commissions_from_variation on public.ordini_variazione;
create trigger trg_refresh_order_salespeople_commissions_from_variation
  after insert or delete or update of status, impatto_economico, order_id on public.ordini_variazione
  for each row execute function public.refresh_order_salespeople_commissions_from_variation();

drop trigger if exists trg_ricalcola_provvigione_riaperta on public.order_salespeople;
create trigger trg_ricalcola_provvigione_riaperta
  before update of is_paid on public.order_salespeople
  for each row when (old.is_paid and not new.is_paid)
  execute function public.set_order_salesperson_commission_amount();

-- Per tornare indietro: togliere i due trigger e la funzione …_from_variation, poi rifare le due
-- sostituzioni al contrario (c_dopo → c_prima, r_dopo → r_prima).
