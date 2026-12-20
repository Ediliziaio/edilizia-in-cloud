-- Un solo calcolo per fonte, con gli stessi diritti della lettura via PostgREST.
-- Oltre il limite restituiamo null per mantenere la paginazione integrale.
create or replace function public.previsionale_letture_uniche(p_company_id uuid, p_fonte text)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $fn$
declare
  risultato jsonb;
begin
  perform public.assert_company_access(p_company_id);
  case p_fonte
    when 'residui' then
      select jsonb_agg(x order by x.id) into risultato from (
        select id, residuo from public.scadenzario_rate_fornitori(p_company_id) limit 10001
      ) x;
    when 'incassiRate' then
      select jsonb_agg(x order by x.installment_id,x.data,x.importo,x.order_id,x.documento_fiscale_id) into risultato from (
        select order_id,installment_id,data,importo,documento_fiscale_id
        from public.cruscotto_rate_incassi(p_company_id) limit 10001
      ) x;
    when 'installments' then
      select jsonb_agg(x order by x.id) into risultato from (
        select id,order_id,amount,label,type,expected_date,is_paid,paid_date,invoice_id,
          documento_fiscale_id,order_code,order_deleted_at,client_name,client_company
        from public.previsionale_rate_commesse(p_company_id) limit 5001
      ) x;
    when 'items' then
      select jsonb_agg(x order by x.id) into risultato from (
        select i.id,i.name,i.order_id,i.purchase_price,i.quantity,i.payment_method,i.deposit_amount,i.balance_amount,i.deposit_paid,i.balance_paid,i.deposit_expected_date,i.balance_expected_date,i.is_paid,
          case when s.id is not null then jsonb_build_object('name',s.name,'vat_rate',s.vat_rate) end as supplier,
          jsonb_build_object('id',o.id,'order_code',o.order_code,'company_id',o.company_id,'deleted_at',o.deleted_at,'client_name',o.client_name,'client_company',o.client_company) as "order"
        from public.orders_visibili o join public.order_items i on i.order_id=o.id
        left join public.suppliers s on s.id=i.supplier_id
        where o.company_id=p_company_id and i.supplier_id is not null and i.stock_item_id is null
        limit 3001
      ) x;
    else raise exception 'Fonte non prevista' using errcode = '22023';
  end case;
  if jsonb_array_length(risultato) > (case p_fonte when 'items' then 3000 when 'installments' then 5000 else 10000 end) then
    return null;
  end if;
  return coalesce(risultato,'[]'::jsonb);
end
$fn$;
revoke all on function public.previsionale_letture_uniche(uuid,text) from public,anon,service_role;
grant execute on function public.previsionale_letture_uniche(uuid,text) to authenticated;
