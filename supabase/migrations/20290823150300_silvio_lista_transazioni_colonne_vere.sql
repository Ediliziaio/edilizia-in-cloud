set local lock_timeout = '3s';
create or replace function public.silvio_tool_lista_transazioni(
  p_company_id uuid,
  p_user_id uuid,
  p_days_back int default 30,
  p_only_unmatched boolean default false,
  p_limit int default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_dal date := (now() - (greatest(1, least(365, coalesce(p_days_back, 30))) || ' days')::interval)::date;
  v_limite int := greatest(1, least(200, coalesce(p_limit, 50)));
  v_righe jsonb;
  v_totale int;
begin
  with mov as (
    select t.id,
           coalesce(t.booking_date, t.value_date, t.created_at::date) as data,
           coalesce(t.amount_eur, t.amount) as importo,
           t.description,
           coalesce(t.counterparty_name, t.creditor_name, t.debtor_name, t.merchant_name) as controparte,
           coalesce(t.linked_invoice_id, t.reconciled_invoice_id) as fattura,
           (t.linked_invoice_id is not null or t.reconciled_invoice_id is not null or t.linked_cost_id is not null
             or t.linked_scadenza_id is not null or t.linked_installment_id is not null
             or t.chiuso_senza_documento is not null) as abbinata
      from public.bank_transactions t
     where t.company_id = p_company_id
       and coalesce(t.booking_date, t.value_date, t.created_at::date) >= v_dal
  ), scelti as (
    select * from mov where not coalesce(p_only_unmatched, false) or not abbinata
  )
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'transaction_date', s.data,
           'amount_eur', s.importo,
           'description', s.description,
           'controparte', s.controparte,
           'matched_invoice_id', s.fattura,
           'abbinata', s.abbinata
         ) order by s.data desc, s.id) filter (where s.rn <= v_limite), '[]'::jsonb)
    into v_totale, v_righe
    from (select scelti.*, row_number() over (order by data desc, id) as rn from scelti) s;

  return jsonb_build_object(
    'count', least(v_totale, v_limite),
    'totale_nel_periodo', v_totale,
    'dal', v_dal,
    'transactions', v_righe
  );
end
$$;

revoke all on function public.silvio_tool_lista_transazioni(uuid, uuid, int, boolean, int) from public, anon, authenticated;
grant execute on function public.silvio_tool_lista_transazioni(uuid, uuid, int, boolean, int) to service_role;;
