-- Mantiene firma storica, autorizzazioni e lock anche per i client offline.
set local lock_timeout='3s';
do $patch$
declare
  f regprocedure:='public.warehouse_movimento_rapido(uuid,text,integer,text,uuid)'::regprocedure;
  originale text;
  corpo text;
begin
  select prosrc into strict originale from pg_catalog.pg_proc where oid=f;
  if position('v_libera numeric' in originale)>0 and position('v_libera < p_quantita' in originale)>0 then return; end if;
  if md5(originale) not in ('6fafff0dd2f055b04d8c5200e8c3579a','ef8edd1c7dbc9fd8591f871ed456214b') then raise exception 'Versione movimento rapido da verificare'; end if;
  corpo:=replace(originale,'v_prima integer; v_dopo integer;', 'v_prima numeric; v_dopo numeric; v_libera numeric;');
  corpo:=replace(corpo,'select quantity, company_id, warehouse_id, name',
    'select quantity, company_id, warehouse_id, name, coalesce(quantity_available,0)');
  corpo:=replace(corpo,'into v_prima, v_company, v_warehouse, v_nome',
    'into v_prima, v_company, v_warehouse, v_nome, v_libera');
  corpo:=replace(corpo,'v_prima < p_quantita','v_libera < p_quantita');
  corpo:=replace(corpo,', v_prima, p_quantita using errcode',', v_libera, p_quantita using errcode');
  execute replace(pg_catalog.pg_get_functiondef(f),originale,corpo);
end $patch$;
