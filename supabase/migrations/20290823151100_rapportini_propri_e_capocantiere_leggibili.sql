set local lock_timeout = '3s';

alter policy office_financial_select on public.campo_rapportini
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.order_campo_assignments oca
       where oca.order_id = campo_rapportini.order_id
         and oca.user_id = (select auth.uid())
         and oca.is_capocantiere
    )
    or (
      private.office_visible_order(order_id)
      and not coalesce(public.utente_e_cliente_esterno(), false)
      and coalesce((private.office_company_rights(company_id) ->> 'personal')::boolean, false)
    )
  );;
