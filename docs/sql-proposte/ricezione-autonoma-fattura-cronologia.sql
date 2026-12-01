-- Proposta locale; richiede ddt-prezzo-stock-cronologico.sql e
-- ricezione-autonoma-fattura-costo.sql. Non crea movimenti o fatture.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('public.ddt_prezzo_stock(uuid,uuid)'::regprocedure) into def;
 if position('RICEZIONE_AUTONOMA_COSTO_V1' in def)>0 then return; end if;
 a:='select w.*,c.id as consegna_ddt,r.prezzo_unitario as prezzo_ddt,d.data_ricezione as data_ricezione_ddt,';
 b:='select w.*,coalesce(c.id,rec.id) as consegna_ddt,case when rec.id is not null then private.ricezione_autonoma_costo_certo(p_company,rec.id) else r.prezzo_unitario end as prezzo_ddt,case when rec.id is not null then rec.receipt_date else d.data_ricezione end as data_ricezione_ddt,';
 if position(a in def)=0 then raise exception 'Ricalcolo cronologico diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:=$old$coalesce((select sum(v.quantita) from public.fattura_ddt_consumi(p_company,array[d.id],null) v
     where v.riga_id=r.id),0) >= r.quantita and not exists (
       select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
       where storno.company_id=p_company and originale.ddt_riga=r.id
     ) as ddt_fatturato_interamente$old$;
 b:='case when rec.id is not null then private.ricezione_autonoma_costo_certo(p_company,rec.id) is not null else ('||replace(a,' as ddt_fatturato_interamente','')||') end as ddt_fatturato_interamente';
 if position(a in def)=0 then raise exception 'Ricalcolo fatture diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='from public.warehouse_movements w
  left join public.ddt_consegne c';
 b:='from public.warehouse_movements w
  -- RICEZIONE_AUTONOMA_COSTO_V1
  left join public.warehouse_oda_scan_receipts_v3 rec on rec.movimento_id=w.id and rec.company_id=p_company and rec.request_id is not null and rec.ddt_ricezione_id is null
  left join public.ddt_consegne c';
 if position(a in def)=0 then raise exception 'Movimenti diversi dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company';
 b:='elsif exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.warehouse_movements w on w.id=rec.movimento_id and w.company_id=rec.company_id where w.stock_item_id=p_stock and rec.company_id=p_company and rec.request_id is not null and (w.movement_type<>''carico'' or w.quantity is distinct from rec.quantity_received or exists(select 1 from public.ddt_consegne cd where cd.company_id=p_company and cd.movimento_id=w.id))) then
  motivo:=''ricezione e movimento non coincidono: verificare lo storico'';
 elsif exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.warehouse_movements w on w.id=rec.movimento_id and w.company_id=rec.company_id where w.stock_item_id=p_stock and rec.company_id=p_company and rec.request_id is not null group by rec.movimento_id having count(*)>1) then
  motivo:=''più ricezioni indicano lo stesso movimento: verificare lo storico'';
 elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company';
 if position(a in def)=0 then raise exception 'Guardia movimenti diversa dalla versione attesa'; end if;
 def:=replace(def,a,b);
 a:='costo_provvisorio=case when exists (';
 b:='costo_provvisorio=case when exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.movimento_id=w.id and rec.company_id=p_company and rec.request_id is not null and private.ricezione_autonoma_costo_certo(p_company,rec.id) is not null) or exists (';
 if position(a in def)=0 then raise exception 'Aggiornamento costi diverso dalla versione attesa'; end if;
 def:=replace(def,a,b);
 execute def;
end
$patch$;

-- Una nuova ricezione autonoma non ancora fatturata non deve rendere definitivo
-- il prezzo medio preesistente. L'operazione non registra un secondo carico.
create or replace function private.ricezione_autonoma_segna_costo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.request_id is not null and new.ddt_ricezione_id is null and new.movimento_id is not null
    and old.movimento_id is distinct from new.movimento_id then
  update public.warehouse_movements set costo_provvisorio=true
   where id=new.movimento_id and company_id=new.company_id and movement_type='carico';
  update public.warehouse_stock s set prezzo_da_definire=true
   from public.warehouse_movements w where w.id=new.movimento_id and w.company_id=new.company_id
    and s.id=w.stock_item_id and s.company_id=new.company_id;
 end if;
 return new;
end $$;
revoke all on function private.ricezione_autonoma_segna_costo() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_costo on public.warehouse_oda_scan_receipts_v3;
create trigger ricezione_autonoma_costo after update of movimento_id on public.warehouse_oda_scan_receipts_v3
 for each row execute function private.ricezione_autonoma_segna_costo();

-- Una quota o fattura modificata riapre il controllo sullo stesso articolo.
create or replace function private.ricezione_autonoma_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare company uuid; riga uuid; stock record;
begin
 company:=case when tg_op='DELETE' then old.company_id else new.company_id end;
 riga:=case when tg_op='DELETE' then old.ddt_riga_id else new.ddt_riga_id end;
 for stock in select distinct m.stock_item_id from public.ricezione_autonoma_ddt_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
  where q.company_id=company and q.ddt_riga_id=riga and m.stock_item_id is not null
 loop perform public.ddt_prezzo_stock(company,stock.stock_item_id); end loop;
 return null;
end $$;
revoke all on function private.ricezione_autonoma_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_quota_costo on public.ricezione_autonoma_ddt_quote;
create trigger ricezione_autonoma_quota_costo after insert or update on public.ricezione_autonoma_ddt_quote
 for each row execute function private.ricezione_autonoma_ricalcola();

create or replace function private.ricezione_autonoma_fattura_ricalcola() returns trigger
language plpgsql security definer set search_path='' as $$
declare company uuid; riga uuid; stock record; dati jsonb;
begin
 dati:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 company:=(dati->>'company_id')::uuid;
 riga:=coalesce(dati->>'riga_id',dati->>'ddt_riga')::uuid;
 for stock in select distinct m.stock_item_id from public.ricezione_autonoma_ddt_quote q
  join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
  join public.warehouse_movements m on m.id=rec.movimento_id and m.company_id=q.company_id
  where q.company_id=company and q.ddt_riga_id=riga and m.stock_item_id is not null
 loop perform public.ddt_prezzo_stock(company,stock.stock_item_id); end loop;
 return null;
end $$;
revoke all on function private.ricezione_autonoma_fattura_ricalcola() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_autonoma_valorizzazione_costo on public.ddt_valorizzazioni;
create trigger ricezione_autonoma_valorizzazione_costo after insert or update or delete on public.ddt_valorizzazioni
 for each row execute function private.ricezione_autonoma_fattura_ricalcola();
drop trigger if exists ricezione_autonoma_ripartizione_costo on public.fattura_ddt_quantita;
create trigger ricezione_autonoma_ripartizione_costo after insert or update or delete on public.fattura_ddt_quantita
 for each row execute function private.ricezione_autonoma_fattura_ricalcola();
