-- Limita i costi per documento, mantenendo tutte le rate necessarie al riparto.
-- La vista ordini resta quella autorizzata. Il vincolo puntuale evita la scansione
-- di tutte le commesse quando le rate del periodo sono poche.
do $migration$
declare
  corpo text;
begin
  select pg_get_functiondef(oid) into strict corpo from pg_proc
  where oid='private.scadenzario_intervallo(uuid,date,date)'::regprocedure and not prosecdef;
  if strpos(corpo,'public.assert_company_access')=0 or strpos(corpo,'public.puo_vedere_scadenze')=0 then
    raise exception 'Verificare la fonte dello scadenzario';
  end if;
  if strpos(corpo,'rf.scadenza,date')>0 then return; end if;
  corpo := replace(corpo,'and c.annullato_il is null and c.amount>0',
    $filter$and c.annullato_il is null and c.amount>0
      and (nullif(c.due_date,date '9999-12-31') between p_dal and p_al
        or c.id in (select rf.company_cost_id from public.rate_fornitori rf where rf.company_id=p_company_id
          and rf.stato<>'stornata' and nullif(rf.scadenza,date '9999-12-31') between p_dal and p_al))$filter$);
  corpo := replace(corpo,'join ordini o on o.id=r.order_id',
    'join lateral (select ov.* from public.orders_visibili ov where ov.company_id=p_company_id and ov.id=r.order_id and ov.deleted_at is null offset 0) o on true');
  corpo := replace(corpo,'from righe r
  cross join lateral jsonb_populate_record','from (select * from righe where data between p_dal and p_al) r
  cross join lateral jsonb_populate_record');
  execute corpo;
end
$migration$;
