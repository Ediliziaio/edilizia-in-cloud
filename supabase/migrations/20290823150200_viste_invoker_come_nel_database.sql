-- 20290821120000_viste_invoker_come_nel_database.sql
--
-- Il repository allineato al database (07/12/2026). Sul database live giornale_cliente e
-- impegni_interni_persona sono security_invoker, ma nessuna migrazione lo scrive: le creano
-- 20290705500000 (solo security_barrier) e 20290801123300 (nessuna opzione). Chi ricostruisce il
-- database dai file le avrebbe da proprietario, cioè senza le regole di chi legge.
--
-- Sul live non cambia niente (verificato: reloptions security_invoker=true su tutte e due).
-- · giornale_cliente: filtra già per il cliente (customer_id = auth.uid()) e legge da
--   orders_visibili; da invoker valgono anche le regole di giornale_lavori.
-- · impegni_interni_persona: invoker di proposito (20290801150600), la legge anche
--   unified_calendar_busy_slots, dove l'invoker è la protezione giusta.

alter view if exists public.giornale_cliente set (security_invoker = true);
alter view if exists public.impegni_interni_persona set (security_invoker = true);
