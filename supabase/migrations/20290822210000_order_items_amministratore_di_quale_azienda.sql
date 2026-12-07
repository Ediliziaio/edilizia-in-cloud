-- 07/12/2026 — Le due regole di order_items di 20290821100000 usavano has_role(company_admin):
-- il ruolo non dice DI QUALE azienda. Il guardiano amministratoreDiQualeAzienda le segnalava e
-- teneva rosso «Critical tests» (controllo obbligatorio per main).
--
-- Chi vede cosa non cambia: la regola richiede già che la commessa sia dell'azienda del profilo
-- (get_order_company_id = get_user_company_id). Ora la scorciatoia del titolare dice anche quale
-- azienda amministra: aziende_amministrate() si calcola una volta per query, non riga per riga.
-- Stesso testo corretto anche in 20290821100000, perché il replay da zero esca giusto.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

lock table public.order_items in access exclusive mode;

drop policy if exists "Staff can manage order items if permitted" on public.order_items;
create policy "Staff can manage order items if permitted" on public.order_items
  as permissive for all to authenticated
  using (
    (select public.has_permission((select auth.uid()), 'can_edit_orders'::text))
    and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
    and (public.get_order_company_id(order_id) in (select unnest(public.aziende_amministrate()))
         or private.order_items_ordine_visibile(order_id, true))
  )
  with check (
    (select public.has_permission((select auth.uid()), 'can_edit_orders'::text))
    and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
    and (public.get_order_company_id(order_id) in (select unnest(public.aziende_amministrate()))
         or private.order_items_ordine_visibile(order_id, true))
  );

drop policy if exists order_items_lettura_authenticated on public.order_items;
create policy order_items_lettura_authenticated on public.order_items
  as permissive for select to authenticated
  using (
    (
      (select public.has_permission((select auth.uid()), 'can_view_orders'::text))
      and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
      and (public.get_order_company_id(order_id) in (select unnest(public.aziende_amministrate()))
           or private.order_items_ordine_visibile(order_id, false))
    )
    or public.user_can_read_accountant_company(public.get_order_company_id(order_id))
    or (public.is_warehouse_user() and destination_warehouse_id = any (public.get_my_warehouse_ids()))
  );

commit;
