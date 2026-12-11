-- `20290827130000_orders_visibili_modulo_scelto` ha riscritto la vista con
-- `CREATE OR REPLACE VIEW ... WITH (security_barrier = true)`: la clausola WITH
-- SOSTITUISCE le reloptions, quindi `security_invoker` e' sparito senza che nessuno
-- lo dicesse. Da li' la vista girava coi permessi del proprietario (postgres) e la
-- RLS di `public.orders` non la vedeva piu': restava solo
-- `private.office_visible_order(o.id)` a decidere le righe.
--
-- `orders_visibili` e' nata invoker di proposito (20290801170100): le righe le deve
-- decidere la RLS di chi chiede, e le colonne protette arrivano gia' mascherate da
-- `private.ordine_valori_protetti`. Qui si rimette l'impostazione senza toccare la
-- definizione, cosi' le due colonne dei moduli restano dove sono.
alter view public.orders_visibili set (security_invoker = true, security_barrier = true);

do $$
begin
  if not exists (
    select 1 from pg_class
     where oid = 'public.orders_visibili'::regclass
       and reloptions @> array['security_invoker=true','security_barrier=true']
  ) then
    raise exception 'orders_visibili non e'' tornata security_invoker + security_barrier';
  end if;
  -- E le colonne dei moduli devono essere ancora li', e ancora leggibili.
  if not has_column_privilege('authenticated', 'public.orders_visibili', 'modulo_rapportino_id', 'SELECT')
     or not has_column_privilege('authenticated', 'public.orders_visibili', 'modulo_verbale_id', 'SELECT') then
    raise exception 'orders_visibili: authenticated non legge piu'' le colonne dei moduli';
  end if;
end $$;
