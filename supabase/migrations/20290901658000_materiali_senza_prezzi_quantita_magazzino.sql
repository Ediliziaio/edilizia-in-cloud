begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=public,pg_catalog;
do $patch$
declare definition text; added text:=''; col text; options text[];
begin
 select pg_get_viewdef(c.oid,true),c.reloptions into strict definition,options from pg_class c where c.oid='public.order_items_senza_prezzi'::regclass;
 foreach col in array array['warehouse_supply_quantity','warehouse_reserved_quantity'] loop
  if not exists(select 1 from pg_attribute where attrelid='public.order_items_senza_prezzi'::regclass and attname=col and not attisdropped) then
   if not has_column_privilege('authenticated','public.order_items',col,'select') then raise exception 'Missing underlying quantity grant: %',col;end if;
   added:=added||E',\n    order_items.'||quote_ident(col);
  end if;
 end loop;
 if added<>'' then
  if position(E'\n   FROM order_items order_items' in definition)=0 then raise exception 'Unexpected masked material view definition';end if;
  definition:=replace(definition,E'\n   FROM order_items order_items',added||E'\n   FROM order_items order_items');
  execute 'create or replace view public.order_items_senza_prezzi'||case when cardinality(options)>0 then ' with ('||array_to_string(options,',')||')' else '' end||' as '||definition;
 end if;
 if (select reloptions from pg_class where oid='public.order_items_senza_prezzi'::regclass) is distinct from options then raise exception 'View security options changed';end if;
end
$patch$;
commit;
