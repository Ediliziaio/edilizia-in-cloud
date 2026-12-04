begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Zero/none conserva ogni importo già presente. Nessun backfill degli ordini.
alter table public.purchase_orders add column if not exists order_discount_type text not null default 'none'
 check(order_discount_type in ('none','percent','amount'));
alter table public.purchase_orders add column if not exists order_discount_value numeric(16,6) not null default 0
 check(order_discount_value>=0 and order_discount_value<>'NaN'::numeric);
alter table public.purchase_order_items add column if not exists discount_fixed numeric(16,2) not null default 0 check(discount_fixed>=0 and discount_fixed<>'NaN'::numeric);
alter table public.purchase_order_items add column if not exists global_discount_amount numeric(16,2) not null default 0 check(global_discount_amount>=0 and global_discount_amount<>'NaN'::numeric);
alter table public.purchase_order_items add column if not exists discount_excluded boolean not null default false;

-- Snapshot dei valori canonici: riscrivere l'espressione non deve cambiare lo storico.
create temporary table eic_oda_importi_prima on commit drop as select id,line_total,vat_amount from public.purchase_order_items;
-- Si estendono le colonne canoniche già lette da contabilità, ricezioni e PDF.
-- La casistica senza nuovi sconti mantiene esattamente le espressioni storiche.
alter table public.purchase_order_items alter column line_total set expression as
 (round(quantity*unit_price*(1-discount_percent/100),2)-discount_fixed-global_discount_amount);
alter table public.purchase_order_items alter column vat_amount set expression as
 (case when discount_fixed=0 and global_discount_amount=0
 then round(quantity*unit_price*(1-discount_percent/100)*vat_rate/100,2)
 else round((round(quantity*unit_price*(1-discount_percent/100),2)-discount_fixed-global_discount_amount)*vat_rate/100,2) end);

do $preserva$ begin
 if exists(select 1 from eic_oda_importi_prima a join public.purchase_order_items b using(id)
 where row(a.line_total,a.vat_amount) is distinct from row(b.line_total,b.vat_amount)) then
 raise exception 'La migrazione altererebbe importi già corretti' using errcode='55000';end if;
end $preserva$;

-- Rifiuto transitorio, non attesa circolare fra due righe/header concorrenti.
create or replace function private.oda_sconto_serializza()
returns trigger language plpgsql security invoker set search_path='' as $$
declare id_ordine uuid:=coalesce(new.purchase_order_id,old.purchase_order_id);
begin
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('oda-economia:'||id_ordine::text,0)) then
  raise exception 'Ordine in aggiornamento: riprova mantenendo le modifiche' using errcode='40001';end if;
 if tg_op='UPDATE' and old.quantity_received>0 and (old.discount_fixed>0 or old.global_discount_amount>0 or new.discount_fixed>0 or new.global_discount_amount>0) and row(new.quantity,new.unit_price,new.discount_percent,new.discount_fixed,new.discount_excluded) is distinct from row(old.quantity,old.unit_price,old.discount_percent,old.discount_fixed,old.discount_excluded) then
  raise exception 'Riga già ricevuta: lo sconto richiede una rettifica documentata' using errcode='22023';end if;
 return coalesce(new,old);
end$$;
revoke all on function private.oda_sconto_serializza() from public,anon,authenticated;
create or replace trigger a_oda_sconto_serializza before insert or update or delete on public.purchase_order_items for each row execute function private.oda_sconto_serializza();

-- Ripartizione cumulativa al centesimo, stabile per sort_order/id, senza prezzi di vendita.
create or replace function private.oda_quote_sconto(p_id uuid,p_tipo text,p_valore numeric)
returns table(riga_id uuid,quota numeric) language sql stable security definer set search_path='' as $$
 with righe as (
 select i.id,i.sort_order,case when i.price_pending or i.discount_excluded then 0
 else greatest(0,round(i.quantity*i.unit_price*(1-i.discount_percent/100),2)-i.discount_fixed) end base
 from public.purchase_order_items i join public.purchase_orders o on o.id=i.purchase_order_id and o.company_id=i.company_id where o.id=p_id
 ), cumulati as (
 select *,sum(base)over() totale,sum(base)over(order by sort_order,id rows unbounded preceding) cumulativo from righe
 ), quote as (
 select *,case p_tipo when 'amount' then round(p_valore,2) when 'percent' then round(totale*p_valore/100,2) else 0 end sconto from cumulati
 )select id,case when totale>0 then round(sconto*cumulativo/totale,2)-round(sconto*(cumulativo-base)/totale,2) else 0 end from quote
$$;
revoke all on function private.oda_quote_sconto(uuid,text,numeric) from public,anon,authenticated;

create or replace function private.oda_ripartisci_sconto(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare o public.purchase_orders;disponibile numeric;
begin
 select * into o from public.purchase_orders where id=p_id for update;
 if not found then return;end if;
 if o.order_discount_type='percent' and o.order_discount_value>100 then raise exception 'Lo sconto percentuale deve essere tra 0 e 100' using errcode='22023';end if;
 select coalesce(sum(greatest(0,round(quantity*unit_price*(1-discount_percent/100),2)-discount_fixed)),0)
 into disponibile from public.purchase_order_items where purchase_order_id=o.id and company_id=o.company_id and not price_pending and not discount_excluded;
 if o.order_discount_type='amount' and round(o.order_discount_value,2)>disponibile then raise exception 'Lo sconto supera il valore delle righe ammesse' using errcode='22023';end if;
 if exists(select 1 from public.purchase_order_items where purchase_order_id=o.id and company_id=o.company_id and discount_fixed>round(quantity*unit_price*(1-discount_percent/100),2)) then
 raise exception 'Lo sconto della riga supera il suo importo' using errcode='22023';end if;
 if exists(select 1 from public.purchase_order_items i join private.oda_quote_sconto(o.id,o.order_discount_type,o.order_discount_value) q on q.riga_id=i.id
 where i.company_id=o.company_id and i.quantity_received>0 and i.global_discount_amount is distinct from q.quota) then
 raise exception 'La ripartizione cambierebbe il costo di merce già ricevuta: registra una rettifica documentata' using errcode='22023';end if;
 update public.purchase_order_items i set global_discount_amount=q.quota
 from private.oda_quote_sconto(o.id,o.order_discount_type,o.order_discount_value) q
 where i.id=q.riga_id and i.company_id=o.company_id and i.global_discount_amount is distinct from q.quota;
end$$;
revoke all on function private.oda_ripartisci_sconto(uuid) from public,anon,authenticated;

create or replace function private.oda_sconto_aggiorna()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='purchase_orders' then
  if tg_op='UPDATE' and row(new.order_discount_type,new.order_discount_value) is distinct from row(old.order_discount_type,old.order_discount_value)
   and exists(select 1 from public.purchase_order_items where purchase_order_id=new.id and company_id=new.company_id and quantity_received>0) then
   raise exception 'Merce già ricevuta: registra una rettifica documentata prima di cambiare lo sconto' using errcode='22023';end if;
  perform private.oda_ripartisci_sconto(new.id);
 else
  perform private.oda_ripartisci_sconto(coalesce(new.purchase_order_id,old.purchase_order_id));
  if tg_op='UPDATE' and old.purchase_order_id is distinct from new.purchase_order_id then perform private.oda_ripartisci_sconto(old.purchase_order_id);end if;
 end if;
 return coalesce(new,old);
end$$;
revoke all on function private.oda_sconto_aggiorna() from public,anon,authenticated;
-- Solo i campi base: aggiornare la quota derivata non riavvia la ripartizione.
create or replace trigger oda_sconto_testata after insert or update of order_discount_type,order_discount_value on public.purchase_orders for each row execute function private.oda_sconto_aggiorna();
create or replace trigger oda_sconto_righe after insert or update of quantity,unit_price,discount_percent,discount_fixed,discount_excluded,price_pending,sort_order,purchase_order_id or delete on public.purchase_order_items for each row execute function private.oda_sconto_aggiorna();

-- Anche una PATCH diretta della quota derivata deve risultare canonica al commit.
create or replace function private.oda_sconto_controlla()
returns trigger language plpgsql security definer set search_path='' as $$
declare corrente public.purchase_order_items;attesa numeric; o public.purchase_orders;
begin
 select * into corrente from public.purchase_order_items where id=new.id;
 if not found then return null;end if;
 select * into o from public.purchase_orders where id=corrente.purchase_order_id and company_id=corrente.company_id;
 if o.id is null then raise exception 'Ordine della riga non valido' using errcode='23514';end if;
 if corrente.discount_fixed>round(corrente.quantity*corrente.unit_price*(1-corrente.discount_percent/100),2) then raise exception 'Sconto riga non valido' using errcode='23514';end if;
 if o.order_discount_type='none' and corrente.global_discount_amount=0 then return null;end if;
 select quota into attesa from private.oda_quote_sconto(o.id,o.order_discount_type,o.order_discount_value) where riga_id=corrente.id;
 if corrente.global_discount_amount is distinct from attesa then raise exception 'Quota sconto non coerente con ordine e righe' using errcode='23514';end if;
 return null;
end$$;
revoke all on function private.oda_sconto_controlla() from public,anon,authenticated;
drop trigger if exists oda_sconto_canonico on public.purchase_order_items;
create constraint trigger oda_sconto_canonico after insert or update on public.purchase_order_items deferrable initially deferred for each row execute function private.oda_sconto_controlla();

create or replace function public.oda_sconto_finale_salva(p_id uuid,p_tipo text,p_valore numeric,p_updated_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare o public.purchase_orders;
begin
 if auth.uid() is null or p_tipo not in ('none','percent','amount') or p_valore is null or p_valore<0 or p_valore='NaN'::numeric then raise exception 'Sconto non valido' using errcode='22023';end if;
 select * into o from public.purchase_orders where id=p_id for update;
 if not found then raise exception 'Ordine non disponibile' using errcode='42501';end if;
 if o.updated_at is distinct from p_updated_at then raise exception 'Ordine aggiornato: riaprilo prima di salvare lo sconto' using errcode='40001';end if;
 if o.status not in ('bozza','inviato','confermato') then raise exception 'Ordine non modificabile in questo stato' using errcode='22023';end if;
 update public.purchase_orders set order_discount_type=p_tipo,order_discount_value=case when p_tipo='none' then 0 else p_valore end where id=o.id and company_id=o.company_id;
 if not found then raise exception 'Non hai il permesso di modificare questo ordine' using errcode='42501';end if;
end$$;
revoke all on function public.oda_sconto_finale_salva(uuid,text,numeric,timestamptz) from public,anon;
grant execute on function public.oda_sconto_finale_salva(uuid,text,numeric,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
