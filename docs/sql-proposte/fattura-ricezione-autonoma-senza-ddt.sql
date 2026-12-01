-- Proposta locale: associazione esplicita, senza DDT, da completare con UI.
-- Non creare movimenti fisici; i prezzi sono desunti dalle righe della fattura.
create table if not exists public.fattura_ricezione_autonoma_quote (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 fattura_id uuid not null references public.fatture_ricevute(id), fattura_riga text not null,
 ricezione_id uuid not null references public.warehouse_oda_scan_receipts_v3(id),
 quantita numeric not null check(quantita>0 and quantita<=1000000000),
 prezzo_unitario numeric not null check(prezzo_unitario>=0 and prezzo_unitario<=1000000000),
 request_id uuid not null, created_by uuid not null, created_at timestamptz not null default now(),
 identita_confermata boolean not null check(identita_confermata),
 unique(company_id,request_id), unique(company_id,fattura_id,fattura_riga,ricezione_id)
);
create index if not exists fattura_ricezione_autonoma_fattura_idx on public.fattura_ricezione_autonoma_quote(company_id,fattura_id,fattura_riga);
create index if not exists fattura_ricezione_autonoma_ricezione_idx on public.fattura_ricezione_autonoma_quote(company_id,ricezione_id);
alter table public.fattura_ricezione_autonoma_quote enable row level security;
revoke all on public.fattura_ricezione_autonoma_quote from public,anon,authenticated;

-- La ricezione è già bloccata quando si entra qui: non attendere uno stock
-- bloccato da chi potrebbe attendere la stessa ricezione o movimento.
create or replace function private.fattura_ricezione_blocca_stock(p_company uuid,p_stock uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 begin
  perform 1 from public.warehouse_stock where id=p_stock and company_id=p_company for update nowait;
  if not found then raise exception 'Articolo di magazzino non disponibile.' using errcode='PT409'; end if;
 exception when lock_not_available then
  raise exception 'Magazzino in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
end $$;
revoke all on function private.fattura_ricezione_blocca_stock(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.fattura_collega_ricezione_autonoma(p_fattura uuid,p_riga text,p_ricezione uuid,p_quantita numeric,p_request_id uuid,p_conferma_identita boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.fatture_ricevute%rowtype; rec public.warehouse_oda_scan_receipts_v3%rowtype;
 po public.purchase_orders%rowtype; pi public.purchase_order_items%rowtype; m public.warehouse_movements%rowtype;
 r jsonb; massimo numeric; imponibile numeric; prezzo numeric; q_ricevuta numeric; q_fattura numeric; n int; result jsonb; replay jsonb; nuova uuid;
begin
 select * into f from public.fatture_ricevute where id=p_fattura;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(f.company_id)
  or not coalesce(public.user_can_access_company(f.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',f.company_id) or public.e_super_admin_dentro(f.company_id),false) then
  raise exception 'Non puoi collegare questa fattura.' using errcode='42501'; end if;
 if p_conferma_identita is distinct from true then raise exception 'Conferma esplicitamente che la riga fattura e il materiale ricevuto sono lo stesso articolo.' using errcode='22023'; end if;
 if p_riga is null or length(p_riga)>100 or p_quantita is null or p_quantita<=0 or p_quantita>1000000000 or p_quantita::text in ('NaN','Infinity','-Infinity') then
  raise exception 'Controlla riga e quantità.' using errcode='22023'; end if;
 replay:=public.warehouse_claim_v2(f.company_id,p_request_id,'fattura-ricezione-autonoma',jsonb_build_object('fattura',p_fattura,'riga',p_riga,'ricezione',p_ricezione,'quantita',p_quantita,'identita_confermata',p_conferma_identita));
 if replay is not null then return replay; end if;
 select * into f from public.fatture_ricevute where id=p_fattura and company_id=f.company_id for update;
 if not found or public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
  or f.stato in ('rifiutata','scartata','annullata','eliminata') or f.fornitore_id is null or jsonb_typeof(f.righe) is distinct from 'array' then
  raise exception 'Fattura non disponibile: note di credito e righe mancanti richiedono verifica.' using errcode='22023'; end if;
 select count(*),min(z::text)::jsonb into n,r from jsonb_array_elements(f.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_riga;
 if n<>1 then raise exception 'La riga della fattura manca o non è univoca.' using errcode='22023'; end if;
 massimo:=public.fattura_numero(r->>'quantita'); imponibile:=public.fattura_numero(r->>'imponibile');
 if massimo is null or massimo<=0 or massimo>1000000000 or imponibile is null or imponibile<0 or imponibile>=1000000000000 or imponibile/massimo>1000000000 then
  raise exception 'Quantità o imponibile della riga non verificabili.' using errcode='22023'; end if;
 prezzo:=imponibile/massimo;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=p_ricezione and company_id=f.company_id for update;
 if not found or rec.request_id is null or rec.ddt_ricezione_id is not null or rec.movimento_id is null then raise exception 'Ricezione autonoma non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(f.company_id,'can_edit_warehouse');
 perform public.warehouse_location_access_v3(f.company_id,rec.warehouse_id);
 begin
  select * into po from public.purchase_orders where id=rec.purchase_order_id and company_id=f.company_id for update nowait;
  select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and purchase_order_id=po.id and company_id=f.company_id for update nowait;
 exception when lock_not_available then
  raise exception 'Ordine in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if pi.id is null then raise exception 'Riga di ordine non disponibile.' using errcode='42501'; end if;
 perform private.fattura_ricezione_blocca_stock(f.company_id,pi.stock_item_id);
 begin
  select * into m from public.warehouse_movements where id=rec.movimento_id and company_id=f.company_id for update nowait;
 exception when lock_not_available then
  raise exception 'Movimento in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
 end;
 if po.supplier_id is null or po.supplier_id is distinct from f.fornitore_id or pi.id is null or m.id is null or m.movement_type<>'carico'
  or m.stock_item_id is distinct from pi.stock_item_id or m.warehouse_id is distinct from rec.warehouse_id or m.quantity is distinct from rec.quantity_received then
  raise exception 'Fornitore, ordine o movimento non coincidono con la ricezione.' using errcode='22023'; end if;
 if public.fattura_unita(coalesce(r->>'unita_misura',r->>'unita',r->>'um'))='' or public.fattura_unita(coalesce(r->>'unita_misura',r->>'unita',r->>'um')) is distinct from public.fattura_unita(pi.unit_of_measure) then
  raise exception 'Le unità devono coincidere: conversioni da verificare separatamente.' using errcode='22023'; end if;
 if exists(select 1 from public.ricezione_autonoma_ddt_quote q where q.company_id=f.company_id and q.ricezione_id=rec.id)
  or exists(select 1 from public.fattura_ddt x where x.company_id=f.company_id and x.fattura_ricevuta_id=f.id)
  or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=f.company_id and x.fattura_id=f.id)
  or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=f.company_id and x.fattura_id=f.id) then
  raise exception 'Documenti già collegati a DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 select coalesce(sum(quantita),0) into q_ricevuta from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and ricezione_id=rec.id;
 select coalesce(sum(quantita),0) into q_fattura from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga;
 if q_ricevuta+p_quantita>rec.quantity_received+0.000001 or q_fattura+p_quantita>massimo+0.000001 then
  raise exception 'La quantità supera il residuo della fattura o della ricezione.' using errcode='PT409'; end if;
 if exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=f.company_id and fattura_id=f.id and fattura_riga=p_riga and ricezione_id=rec.id) then
  raise exception 'Questa riga è già associata alla ricezione.' using errcode='PT409'; end if;
 insert into public.fattura_ricezione_autonoma_quote(company_id,fattura_id,fattura_riga,ricezione_id,quantita,prezzo_unitario,request_id,created_by,identita_confermata)
 values(f.company_id,f.id,p_riga,rec.id,p_quantita,prezzo,p_request_id,auth.uid(),true) returning id into nuova;
 result:=jsonb_build_object('collegamento_id',nuova,'movimento_id',m.id,'quantita',p_quantita,'prezzo_unitario',prezzo);
 update public.warehouse_operation_requests set response=result where company_id=f.company_id and request_id=p_request_id;
 return result;
end $$;
revoke all on function public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean) from public,anon;
grant execute on function public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean) to authenticated;

-- Impedisce che flussi DDT successivi riutilizzino la stessa fattura o
-- ricezione. Il lock serializza le verifiche con l'associazione esplicita.
create or replace function private.fattura_ricezione_autonoma_guardia() returns trigger
language plpgsql security definer set search_path='' as $$
declare d jsonb:=to_jsonb(new); fid uuid; rid uuid; company uuid;
begin
 company:=(d->>'company_id')::uuid;
 if tg_table_name='ricezione_autonoma_ddt_quote' then
  rid:=(d->>'ricezione_id')::uuid;
  perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update;
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid) then
   raise exception 'Ricezione già collegata a una fattura senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 else
  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;
  perform 1 from public.fatture_ricevute where id=fid and company_id=company for update;
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.fattura_id=fid) then
   raise exception 'Fattura già collegata a ricezione senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;
 end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_guardia() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_no_ddt on public.ricezione_autonoma_ddt_quote;
create trigger fattura_ricezione_no_ddt before insert or update on public.ricezione_autonoma_ddt_quote for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.fattura_ddt;
create trigger fattura_ricezione_no_ddt before insert or update on public.fattura_ddt for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.fattura_ddt_quantita;
create trigger fattura_ricezione_no_ddt before insert or update on public.fattura_ddt_quantita for each row execute function private.fattura_ricezione_autonoma_guardia();
drop trigger if exists fattura_ricezione_no_ddt on public.ddt_valorizzazioni;
create trigger fattura_ricezione_no_ddt before insert or update on public.ddt_valorizzazioni for each row execute function private.fattura_ricezione_autonoma_guardia();

create or replace function private.fattura_ricezione_autonoma_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.righe is distinct from old.righe or new.fornitore_id is distinct from old.fornitore_id or new.company_id is distinct from old.company_id or new.tipo_documento is distinct from old.tipo_documento or (coalesce(new.stato in ('rifiutata','scartata','annullata','eliminata'),false) is distinct from coalesce(old.stato in ('rifiutata','scartata','annullata','eliminata'),false)))
 and exists(select 1 from public.fattura_ricezione_autonoma_quote where company_id=old.company_id and fattura_id=old.id) then
  raise exception 'La fattura ha quote già collegate: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return new;
end $$;
revoke all on function private.fattura_ricezione_autonoma_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_immutabile on public.fatture_ricevute;
create trigger fattura_ricezione_immutabile before update on public.fatture_ricevute for each row execute function private.fattura_ricezione_autonoma_immutabile();

-- I dati fisici su cui poggia l'associazione non si possono riscrivere.
-- La rivalutazione può aggiornare costo e flag, mai quantità o destinazione.
create or replace function private.fattura_ricezione_fisica_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
declare collegata boolean:=false;
begin
 if tg_table_name='warehouse_oda_scan_receipts_v3' then
  collegata:=exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=old.company_id and q.ricezione_id=old.id);
  if collegata and (tg_op='DELETE' or row(new.company_id,new.purchase_order_id,new.purchase_order_item_id,new.warehouse_id,new.movimento_id,new.request_id,new.ddt_ricezione_id,new.quantity_received,new.receipt_date) is distinct from row(old.company_id,old.purchase_order_id,old.purchase_order_item_id,old.warehouse_id,old.movimento_id,old.request_id,old.ddt_ricezione_id,old.quantity_received,old.receipt_date)) then
   raise exception 'La ricezione è collegata a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 else
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.movimento_id=old.id for update nowait;
  exception when lock_not_available then
   raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409';
  end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.movimento_id=old.id);
  if collegata and (tg_op='DELETE' or row(new.company_id,new.stock_item_id,new.warehouse_id,new.movement_type,new.quantity,new.created_at) is distinct from row(old.company_id,old.stock_item_id,old.warehouse_id,old.movement_type,old.quantity,old.created_at)) then
   raise exception 'Il movimento è collegato a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.fattura_ricezione_fisica_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_fisica_immutabile on public.warehouse_oda_scan_receipts_v3;
create trigger fattura_ricezione_fisica_immutabile before update or delete on public.warehouse_oda_scan_receipts_v3 for each row execute function private.fattura_ricezione_fisica_immutabile();
drop trigger if exists fattura_ricezione_fisica_immutabile on public.warehouse_movements;
create trigger fattura_ricezione_fisica_immutabile before update of company_id,stock_item_id,warehouse_id,movement_type,quantity,created_at or delete on public.warehouse_movements for each row execute function private.fattura_ricezione_fisica_immutabile();

-- I riferimenti dell'ordine usati per il confronto restano stabili dopo un
-- collegamento; usare riconciliazione se devono essere corretti.
create or replace function private.fattura_ricezione_ordine_immutabile() returns trigger
language plpgsql security definer set search_path='' as $$
declare collegata boolean; cambiata boolean;
begin
 if tg_table_name='purchase_orders' then
  cambiata:=tg_op='DELETE' or row(new.company_id,new.supplier_id) is distinct from row(old.company_id,old.supplier_id);
  if not cambiata then return new; end if;
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.purchase_order_id=old.id order by rec.id for update nowait;
  exception when lock_not_available then raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409'; end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.purchase_order_id=old.id);
 else
  cambiata:=tg_op='DELETE' or row(new.company_id,new.purchase_order_id,new.stock_item_id,new.unit_of_measure,new.description,new.sku) is distinct from row(old.company_id,old.purchase_order_id,old.stock_item_id,old.unit_of_measure,old.description,old.sku);
  if not cambiata then return new; end if;
  begin
   perform 1 from public.warehouse_oda_scan_receipts_v3 rec where rec.company_id=old.company_id and rec.purchase_order_item_id=old.id order by rec.id for update nowait;
  exception when lock_not_available then raise exception 'Ricezione in aggiornamento: riprova la stessa operazione.' using errcode='PT409'; end;
  collegata:=exists(select 1 from public.warehouse_oda_scan_receipts_v3 rec join public.fattura_ricezione_autonoma_quote q on q.company_id=rec.company_id and q.ricezione_id=rec.id where rec.company_id=old.company_id and rec.purchase_order_item_id=old.id);
 end if;
 if collegata then raise exception 'Ordine collegato a fatture: modifica tramite riconciliazione.' using errcode='PT409'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
revoke all on function private.fattura_ricezione_ordine_immutabile() from public,anon,authenticated,service_role;
drop trigger if exists fattura_ricezione_ordine_immutabile on public.purchase_orders;
create trigger fattura_ricezione_ordine_immutabile before update of company_id,supplier_id or delete on public.purchase_orders for each row execute function private.fattura_ricezione_ordine_immutabile();
drop trigger if exists fattura_ricezione_ordine_immutabile on public.purchase_order_items;
create trigger fattura_ricezione_ordine_immutabile before update of company_id,purchase_order_id,stock_item_id,unit_of_measure,description,sku or delete on public.purchase_order_items for each row execute function private.fattura_ricezione_ordine_immutabile();
