-- Magazzino e scadenzario: le stesse righe, lette una volta sola (29/12/2026).
-- Misurato sulla Demo 2 (1.212 materiali, 1.521 scadenze): elenco del magazzino 1,05 s, scadenzario 1,75 s.
-- 1. magazzino_righe scorreva le commesse di TUTTE le aziende e confrontava ogni riga con ogni altra (2,4 milioni di
--    confronti). Ora prende ogni riga dal suo id e solo le commesse dell'azienda che hanno materiali.
-- 2. scadenzario_fonti leggeva due volte le rate delle stesse commesse, e ogni riga costa 3-4 ms di controlli di accesso.
--    Le rate dei fornitori si leggevano tutte per usarne un quarto.
-- 3. scadenzario_periodo riconosce scadenzario_fonti dall'impronta: si aggiorna insieme.
-- Le regole di accesso delle tabelle valgono come prima. Nessun dato viene scritto.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.magazzino_righe(p_company uuid)
 RETURNS TABLE(id uuid, order_id uuid, name text, description text, product_code text, quantity numeric, unita_misura text, status text, supplier_id uuid, purchase_price numeric, notes text, created_at timestamp with time zone, updated_at timestamp with time zone, section_id uuid, destination_warehouse_id uuid, fulfillment_status text, stock_item_id uuid, warehouse_reserved_quantity numeric, da_comprare numeric, current_status_id uuid, expected_date date, work_start_date date, warehouse_arrival_date date, commessa jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with s as materialized (
    select * from private.magazzino_stati_merce(p_company)
  ), righe as materialized (
    -- «offset 0» tiene la lettura per id, una riga alla volta: unendo le due tabelle si confrontava tutto con tutto.
    select x.*, s.stato, s.supplier_id as fornitore, s.da_comprare
      from s cross join lateral (
        select oi.id, oi.order_id, oi.name, oi.description, oi.product_code, oi.quantity, oi.unita_misura, oi.notes,
               -- il costo si toglie qui, alla lettura: più avanti quello vero non c'è
               case when (select public.utente_senza_costi_ufficio()) then null else oi.purchase_price end as costo,
               oi.created_at, oi.updated_at, oi.section_id, oi.destination_warehouse_id, oi.fulfillment_status, oi.stock_item_id,
               oi.warehouse_reserved_quantity
          from public.order_items oi where oi.id = s.order_item_id offset 0) x
  ), commesse as materialized (
    select q.id, q.order_code, q.company_id, q.current_status_id, q.expected_date, q.work_start_date, q.work_end_date,
           q.warehouse_arrival_date, q.destination_warehouse_id, q.client_company, q.client_name, q.customer_id
      from public.orders q
     where q.company_id = p_company and q.id = any (array(select distinct r.order_id from righe r))
  ), clienti as materialized (
    select q.id, q.first_name, q.last_name, q.business_name
      from public.profiles q where q.id = any (array(select distinct c.customer_id from commesse c))
  )
  select r.id, r.order_id, r.name, r.description, r.product_code, r.quantity, r.unita_misura, r.stato,
         r.fornitore, r.costo,
         r.notes, r.created_at, r.updated_at, r.section_id,
         -- il magazzino della merce è quello della commessa, salvo che la riga ne abbia uno suo
         coalesce(r.destination_warehouse_id, o.destination_warehouse_id), r.fulfillment_status, r.stock_item_id,
         r.warehouse_reserved_quantity, r.da_comprare, o.current_status_id, o.expected_date, o.work_start_date, o.warehouse_arrival_date,
         jsonb_build_object('id', o.id, 'order_code', o.order_code, 'company_id', o.company_id,
           'current_status_id', o.current_status_id, 'expected_date', o.expected_date, 'work_start_date', o.work_start_date,
           'work_end_date', o.work_end_date, 'warehouse_arrival_date', o.warehouse_arrival_date,
           'client_name', coalesce(nullif(btrim(o.client_company), ''), nullif(btrim(o.client_name), '')),
           'customer', case when p.id is not null then jsonb_build_object(
             'first_name', p.first_name, 'last_name', p.last_name, 'business_name', p.business_name) end)
    from righe r
    join commesse o on o.id = r.order_id
    left join clienti p on p.id = o.customer_id
$function$;

DO $migrazione$
DECLARE
  f oid := to_regprocedure('public.scadenzario_fonti(uuid)');
  p oid;
  corpo text;
  nuovo text;
  i int;
  prima constant text[] := ARRAY[
    $q$), rate_ordini as materialized ($q$,
    $q$from public.order_installments i where i.id=any(array(select r.id::uuid from rate_commesse r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))$q$,
    $q$select distinct coalesce(i.documento_fiscale_id,i.invoice_id)::text documento from public.order_installments i$q$,
    $q$from public.rate_fornitori x where not $3 and x.company_id=$1$q$];
  dopo constant text[] := ARRAY[
    $q$), rate_lette as materialized (
      -- Le rate delle commesse da incassare, una volta sola: ogni riga passa dai controlli di accesso.
      select i.id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.order_id=any(array(select r.order_id from rate_commesse r))
    ), rate_ordini as materialized ($q$,
    $q$from rate_lette i where i.id::text=any(array(select r.id from rate_commesse r))$q$,
    $q$select distinct coalesce(i.documento_fiscale_id,i.invoice_id)::text documento from rate_lette i$q$,
    $q$from public.rate_fornitori x where not $3 and x.company_id=$1 and x.company_cost_id=any(array(select b.id from costi_base b))$q$];
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'Funzione dello scadenzario non trovata'; END IF;
  SELECT prosrc INTO corpo FROM pg_proc WHERE oid = f;
  IF strpos(corpo, 'rate_lette as materialized') > 0 THEN RETURN; END IF;
  nuovo := corpo;
  FOR i IN 1..cardinality(prima) LOOP
    IF (length(corpo) - length(replace(corpo, prima[i], ''))) <> length(prima[i]) THEN
      RAISE EXCEPTION 'Lo scadenzario è cambiato (punto %): rivedere la migrazione', i;
    END IF;
    nuovo := replace(nuovo, prima[i], dopo[i]);
  END LOOP;
  EXECUTE replace(pg_get_functiondef(f), corpo, nuovo);

  -- La lettura per periodo usa la strada breve solo se riconosce questa funzione dall'impronta (20300131215000): senza
  -- aggiornarla tornerebbe a leggere tutto, senza dare errori. Le righe non cambiano, quindi la strada breve resta giusta.
  p := to_regprocedure('public.scadenzario_periodo(uuid,date,date)');
  IF p IS NULL OR strpos(pg_get_functiondef(p), '''' || md5(corpo) || '''') = 0 THEN
    RAISE EXCEPTION 'La lettura per periodo non riconosce lo scadenzario di adesso: rivedere la migrazione';
  END IF;
  EXECUTE replace(pg_get_functiondef(p), md5(corpo), (SELECT md5(prosrc) FROM pg_proc WHERE oid = f));
END
$migrazione$;
