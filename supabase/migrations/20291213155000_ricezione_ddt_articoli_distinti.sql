-- Una bolla senza fornitore e senza ordine resta sospetta se anche una sola
-- posizione può riferirsi alla stessa merce. Nessuna rettifica dello storico.
set local lock_timeout='3s';
do $patch$
declare
  fn regprocedure := 'public.ricezione_autonoma_verifica_ddt(uuid)'::regprocedure;
  src text := pg_get_functiondef(fn);
  punto text := 'WHERE c.company_id=po.company_id AND c.purchase_order_item_id IS NULL';
  filtro text := $sql$
     -- DDT_STOCK_DISTINTI_V1
     AND (
       d.supplier_id IS NULL AND po.supplier_id IS NOT NULL
       AND d.purchase_order_id IS NULL AND d.order_id IS NULL
       AND c.order_id IS NULL AND c.order_item_id IS NULL
       AND c.tipo='ingresso' AND c.destinazione='magazzino'
       AND c.created_at < po.created_at
       AND EXISTS (
         SELECT 1 FROM public.warehouse_stock s
         JOIN public.warehouse_movements m ON m.company_id=s.company_id AND m.stock_item_id=s.id
          AND m.id=c.movimento_id AND m.movement_type='carico' AND m.warehouse_id=s.warehouse_id
         WHERE s.company_id=c.company_id AND s.id=c.stock_item_id AND s.warehouse_id=c.warehouse_id
           AND s.tracking_mode='fungible' AND nullif(btrim(s.name),'') IS NOT NULL
           AND (SELECT bool_and((
             a.id IS NOT NULL AND a.id<>s.id AND a.warehouse_id=s.warehouse_id
             AND a.tracking_mode='fungible' AND nullif(btrim(a.name),'') IS NOT NULL
             AND lower(btrim(a.name))<>lower(btrim(s.name))
             AND (a.article_family_id IS NULL OR a.article_family_id IS DISTINCT FROM s.article_family_id)
             AND (nullif(btrim(a.barcode),'') IS NULL OR btrim(a.barcode) IS DISTINCT FROM btrim(s.barcode))
             AND (nullif(btrim(a.internal_code),'') IS NULL OR lower(btrim(a.internal_code)) IS DISTINCT FROM lower(btrim(s.internal_code)))
             ) IS TRUE
           ) FROM public.purchase_order_items i
           LEFT JOIN public.warehouse_stock a ON a.company_id=i.company_id AND a.id=i.stock_item_id
           WHERE i.company_id=po.company_id AND i.purchase_order_id=po.id) IS TRUE
       )
     ) IS NOT TRUE
$sql$;
begin
  if position('DDT_STOCK_DISTINTI_V1' in src)>0 then return; end if;
  if array_length(string_to_array(src,punto),1)<>2 or position('FOR UPDATE' in src)=0 then
    raise exception 'Controllo ricezioni cambiato. Verificare la funzione prima della migrazione.';
  end if;
  execute replace(src,punto,punto||filtro);
end $patch$;
