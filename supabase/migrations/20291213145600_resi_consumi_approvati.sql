-- Lo stesso scarico già imputato a un rapportino libero non è disponibile per un secondo reso.
-- Mantiene lock, storni, seriali e autorizzazioni della funzione interna v2.
set local lock_timeout='3s';
do $patch$
declare
  f regprocedure:='public.warehouse_return_state_v2(uuid,uuid,uuid)'::regprocedure;
  corpo text;
  precedente text;
  nuovo text:=$nuovo$IF p_line IS NOT NULL THEN
    SELECT CASE WHEN s.disponibili IS NULL THEN NULL ELSE s.usati END
      INTO used FROM private.saldi_materiali_cantiere(
        (SELECT company_id FROM public.warehouse_stock WHERE id=p_stock),p_order,p_line) s;
    IF used IS NULL THEN
      RETURN jsonb_build_object('issued',issued,'returned',returned,'used',NULL,
        'remaining',0,'serials','[]'::jsonb,'da_verificare',true);
    END IF;
  ELSE
    SELECT coalesce(sum(replace(btrim(m->>'quantita'),',','.')::numeric),0) INTO used
      FROM public.campo_rapportini c CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(c.materiali_usati)='array' THEN c.materiali_usati ELSE '[]'::jsonb END) m
      WHERE c.order_id=p_order AND c.stato='approvato' AND c.annullato_at IS NULL
        AND c.company_id=(SELECT company_id FROM public.warehouse_stock WHERE id=p_stock)
        AND m->>'stock_item_id'=p_stock::text AND nullif(m->>'order_item_id','') IS NULL
        AND replace(btrim(coalesce(m->>'quantita','')),',','.')~'^[0-9]+([.][0-9]+)?$'
        AND (coalesce(btrim(coalesce(nullif(m->>'unita',''),m->>'unita_misura')),'')=''
          OR public.ddt_unita(public.unita_confrontabile(coalesce(nullif(m->>'unita',''),m->>'unita_misura')))=public.ddt_unita(public.unita_confrontabile(unit)));
    SELECT used+coalesce(sum(coalesce(x.quantita_netta,w.quantity)),0) INTO used
      FROM public.warehouse_movements w JOIN public.rapportino_materiali_regolarizzati x ON x.movimento_id=w.id
      WHERE w.order_id=p_order AND w.stock_item_id=p_stock AND w.order_item_id IS NULL AND w.movement_type='scarico';
  END IF;
  $nuovo$;
begin
  select prosrc into strict corpo from pg_catalog.pg_proc where oid=f;
  if position(nuovo in corpo)>0 then return; end if;
  if md5(corpo)<>'2d6afe95778ca3e25ee7cd706192b919' then raise exception 'Versione resi v2 inattesa'; end if;
  precedente:=substring(corpo from position('SELECT coalesce(sum(replace' in corpo)
    for position('IF p_line IS NOT NULL AND EXISTS' in corpo)-position('SELECT coalesce(sum(replace' in corpo));
  if precedente is null or length(precedente)<300 then raise exception 'Blocco consumi v2 assente'; end if;
  execute replace(pg_catalog.pg_get_functiondef(f),precedente,nuovo);
end $patch$;
