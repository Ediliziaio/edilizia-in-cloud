set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $iva$
declare def text; nuova text;
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'commessa_iva' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null',
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null'
    || ' and (coalesce(auth.role(), '''') not in (''authenticated'', ''anon'')'
    || ' or coalesce((private.office_diritti_commessa_visibile(orders.company_id) ->> ''amounts'')::boolean, false))');
  if nuova <> def then execute nuova;
  elsif def ~ 'ordine_riga_reale\(p_order_id\) orders where id = p_order_id and deleted_at is null and \(coalesce' then
    null;
  else
    raise exception 'commessa_iva: non trovo la lettura della commessa, controllare a mano';
  end if;
end $iva$;