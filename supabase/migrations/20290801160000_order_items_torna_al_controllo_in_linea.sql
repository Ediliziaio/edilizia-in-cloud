-- Annulla 20290801130200. Spostare «la commessa e' visibile?» dentro una funzione plpgsql
-- (commessa_in_elenco_visibile) sembrava solo una cache: in realta' plpgsql tiene in cache
-- il piano di `SELECT EXISTS(SELECT 1 FROM orders_visibili o WHERE o.id=p_order)` e dopo
-- cinque chiamate passa al piano GENERICO. Su una vista con centinaia di sottopiani di
-- regole il piano generico non usa piu' la chiave primaria: ogni chiamata rivaluta le
-- regole su tutte le commesse dell'azienda, e l'elenco commesse torna in timeout a 8 s
-- (HTTP 500). Visto il 02/12/2026 alle 14:09 e alle 14:11 su Demo Azienda 2, con lo stack
-- nei log: commessa_in_elenco_visibile -> orders_visibili -> office_visible_order ->
-- utente_bloccato.
--
-- L'EXISTS in linea invece viene pianificato UNA volta dentro la query esterna, con i
-- valori noti. Si torna esattamente alle due regole che c'erano prima.
-- Le funzioni commessa_in_elenco_visibile / commessa_in_elenco_assegnata restano in
-- database ma non sono piu' usate da nessuna regola: non riusarle in una policy senza
-- risolvere prima il piano generico di plpgsql (serve una EXECUTE a piano singolo).
--
-- Transazione breve: ALTER POLICY come postgres blocca in esclusiva le tabelle di
-- supautils.policy_grants fino al COMMIT.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter policy "order_items_lettura_authenticated" on public.order_items
  using (
    (
      (SELECT public.has_permission((SELECT auth.uid()), 'can_view_orders'::text))
      AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
      AND (EXISTS (SELECT 1 FROM public.orders_visibili o WHERE o.id = order_items.order_id))
    )
    OR public.user_can_read_accountant_company(public.get_order_company_id(order_id))
    OR (public.is_warehouse_user() AND (destination_warehouse_id = ANY (public.get_my_warehouse_ids())))
  );

alter policy "Staff can manage order items if permitted" on public.order_items
  using (
    (SELECT public.has_permission((SELECT auth.uid()), 'can_edit_orders'::text))
    AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
    AND (EXISTS (SELECT 1 FROM public.orders_visibili o
                  WHERE o.id = order_items.order_id
                    AND public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)))
  )
  with check (
    (SELECT public.has_permission((SELECT auth.uid()), 'can_edit_orders'::text))
    AND (public.get_order_company_id(order_id) = (SELECT public.get_user_company_id((SELECT auth.uid()))))
    AND (EXISTS (SELECT 1 FROM public.orders_visibili o
                  WHERE o.id = order_items.order_id
                    AND public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)))
  );
