-- Transazione breve: ALTER POLICY come postgres blocca in esclusiva le tabelle di
-- supautils.policy_grants (auth.users, auth.sessions, realtime, storage) fino al COMMIT.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter policy "order_items_lettura_authenticated" on public.order_items
  using (
    (
      (SELECT public.has_permission((SELECT auth.uid()), 'can_view_orders'::text))
      AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
      AND public.commessa_in_elenco_visibile(order_id)
    )
    OR public.user_can_read_accountant_company(public.get_order_company_id(order_id))
    OR (public.is_warehouse_user() AND (destination_warehouse_id = ANY (public.get_my_warehouse_ids())))
  );

alter policy "Staff can manage order items if permitted" on public.order_items
  using (
    (SELECT public.has_permission((SELECT auth.uid()), 'can_edit_orders'::text))
    AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
    AND public.commessa_in_elenco_assegnata(order_id)
  )
  with check (
    (SELECT public.has_permission((SELECT auth.uid()), 'can_edit_orders'::text))
    AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
    AND public.commessa_in_elenco_assegnata(order_id)
  );
