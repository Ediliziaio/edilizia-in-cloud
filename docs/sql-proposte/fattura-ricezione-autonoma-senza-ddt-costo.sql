-- Proposta locale: collega le quote dirette al ricalcolo cronologico esistente.
-- La copertura parziale non rende certo il prezzo dell'intera ricezione.
create or replace function private.ricezione_autonoma_costo_diretto(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(q.quantita)-max(rec.quantity_received))<=0.000001
   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)
  then sum(q.quantita*q.prezzo_unitario)/sum(q.quantita) else null::numeric end
 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q
  on q.company_id=rec.company_id and q.ricezione_id=rec.id
 where rec.company_id=p_company and rec.id=p_ricezione and rec.movimento_id is not null
$$;
revoke all on function private.ricezione_autonoma_costo_diretto(uuid,uuid) from public,anon,authenticated,service_role;
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.ricezione_autonoma_costo_certo(uuid,uuid)'::regprocedure) into def;
 if position('RICEZIONE_DIRETTA_COSTO_V1' in def)>0 then return; end if;
 a:='select case when count(*)>0 and max(rec.quantity_received)>0';
 b:='select coalesce(private.ricezione_autonoma_costo_diretto(p_company,p_ricezione), case when count(*)>0 and max(rec.quantity_received)>0';
 if position(a in def)=0 then raise exception 'Costo ricezione diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end';
 b:='then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end) -- RICEZIONE_DIRETTA_COSTO_V1';
 if position(a in def)=0 then raise exception 'Valorizzazione ricezione diversa dalla versione attesa'; end if;
 def:=replace(def,a,b);
 execute def;
end
$patch$;

create or replace function private.fattura_ricezione_autonoma_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
 select m.stock_item_id into s from public.warehouse_oda_scan_receipts_v3 rec
 join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=rec.company_id
 where rec.id=new.ricezione_id and rec.company_id=new.company_id;
 if s is not null then perform public.ddt_prezzo_stock(new.company_id,s); end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_costo on public.fattura_ricezione_autonoma_quote;
create trigger fattura_ricezione_costo after insert on public.fattura_ricezione_autonoma_quote for each row execute function private.fattura_ricezione_autonoma_ricalcola();
