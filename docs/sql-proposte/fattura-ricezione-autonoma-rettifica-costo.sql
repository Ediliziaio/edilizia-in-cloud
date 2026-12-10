-- Proposta locale: la rettifica libera solo la quantità documentata e riapre
-- il controllo del costo, senza cambiare la scrittura originaria.
create or replace function private.ricezione_autonoma_costo_diretto(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 with quote as (
  select q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0) residuo,q.prezzo_unitario
  from public.fattura_ricezione_autonoma_quote q where q.company_id=p_company and q.ricezione_id=p_ricezione
 )
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(q.residuo)-max(rec.quantity_received))<=0.000001 and bool_and(q.residuo>=0)
   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)
  then sum(q.residuo*q.prezzo_unitario)/nullif(sum(q.residuo),0) else null::numeric end
 from public.warehouse_oda_scan_receipts_v3 rec cross join quote q
 where rec.company_id=p_company and rec.id=p_ricezione and rec.movimento_id is not null
$$;
revoke all on function private.ricezione_autonoma_costo_diretto(uuid,uuid) from public,anon,authenticated,service_role;
create or replace function private.fattura_ricezione_rettifica_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
 select m.stock_item_id into s from public.fattura_ricezione_autonoma_quote q
 join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
 join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
 where q.id=new.quota_id and q.company_id=new.company_id;
 if s is not null then perform public.ddt_prezzo_stock(new.company_id,s); end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_rettifica_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_rettifica_costo on public.fattura_ricezione_autonoma_rettifiche;
create trigger fattura_ricezione_rettifica_costo after insert on public.fattura_ricezione_autonoma_rettifiche for each row execute function private.fattura_ricezione_rettifica_ricalcola();
