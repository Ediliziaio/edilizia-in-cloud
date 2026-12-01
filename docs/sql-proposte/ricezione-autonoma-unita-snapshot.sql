-- Proposta locale: acquisisce l'unità solo alla ricezione fisica, dopo il
-- controllo dell'unità ODA/magazzino. Nessun backfill: i dati storici senza
-- snapshot richiedono verifica e non possono essere usati per nuovi abbinamenti.
alter table public.warehouse_oda_scan_receipts_v3 add column if not exists unita_snapshot text;
create or replace function private.ricezione_unita_snapshot_guardia() returns trigger
language plpgsql security definer set search_path='' as $$
declare unit_oda text; unit_magazzino text;
begin
 if tg_op='UPDATE' then
  if new.unita_snapshot is distinct from old.unita_snapshot then raise exception 'Unità della ricezione immutabile: verifica separata necessaria.' using errcode='PT409'; end if;
  if old.unita_snapshot is not null and row(new.company_id,new.purchase_order_id,new.purchase_order_item_id,new.warehouse_id,new.request_id) is distinct from row(old.company_id,old.purchase_order_id,old.purchase_order_item_id,old.warehouse_id,old.request_id) then
   raise exception 'Riferimenti della ricezione immutabili: verifica separata necessaria.' using errcode='PT409'; end if;
  return new;
 end if;
 if new.request_id is null then new.unita_snapshot:=null; return new; end if;
 select pi.unit_of_measure,s.unita_misura into unit_oda,unit_magazzino
 from public.purchase_order_items pi join public.warehouse_stock s on s.id=pi.stock_item_id and s.company_id=pi.company_id
 where pi.id=new.purchase_order_item_id and pi.company_id=new.company_id and pi.purchase_order_id=new.purchase_order_id and s.warehouse_id=new.warehouse_id;
 if not found or nullif(btrim(unit_oda),'') is null or nullif(btrim(unit_magazzino),'') is null
  or public.unita_confrontabile(unit_oda) is distinct from public.unita_confrontabile(unit_magazzino) then
  raise exception 'Unità della ricezione non verificabile: controlla ordine e magazzino.' using errcode='22023'; end if;
 new.unita_snapshot:=btrim(unit_oda);
 return new;
end $$;
revoke all on function private.ricezione_unita_snapshot_guardia() from public,anon,authenticated,service_role;
drop trigger if exists ricezione_unita_snapshot_guardia on public.warehouse_oda_scan_receipts_v3;
create trigger ricezione_unita_snapshot_guardia before insert or update on public.warehouse_oda_scan_receipts_v3 for each row execute function private.ricezione_unita_snapshot_guardia();

do $patch$
declare firma text; def text; vecchia text; nuova text;
begin
 -- La patch è applicabile anche alle sole componenti presenti in una fixture;
 -- ogni funzione presente deve corrispondere esattamente all'ancora prevista.
 foreach firma in array array['public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid)',
  'public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)',
  'public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)',
  'public.fattura_ricezione_note_candidati(uuid,uuid,integer)'] loop
  if to_regprocedure(firma) is null then continue; end if;
  select pg_get_functiondef(to_regprocedure(firma)) into def;
  if position('UNITA_RICEZIONE_SNAPSHOT_V1' in def)>0 then continue; end if;
  if firma like 'public.ricezione_autonoma_collega_ddt%' then
   vecchia:='public.ddt_unita(pi.unit_of_measure)';nuova:='public.ddt_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità DDT diverso dalla versione attesa'; end if;
   def:=replace(def,vecchia,nuova);
   vecchia:='IF public.ddt_unita(r.unita_misura)='''' OR';
   nuova:='-- UNITA_RICEZIONE_SNAPSHOT_V1
 IF rec.unita_snapshot IS NULL THEN RAISE EXCEPTION ''Unità storica non verificata: serve una verifica separata.'' USING ERRCODE=''PT409''; END IF;
 IF public.ddt_unita(r.unita_misura)='''' OR';
  elsif firma like 'public.fattura_collega_ricezione_autonoma%' then
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità fattura diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' if public.fattura_unita(coalesce(r->>''unita_misura'',r->>''unita'',r->>''um''))='''' or';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if rec.unita_snapshot is null then raise exception ''Unità storica non verificata: serve una verifica separata.'' using errcode=''PT409''; end if;
 if public.fattura_unita(coalesce(r->>''unita_misura'',r->>''unita'',r->>''um''))='''' or';
  elsif firma like 'public.fattura_rettifica_ricezione_autonoma%' then
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità rettifica diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' if p_nota is not null then';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if p_nota is not null and rec.unita_snapshot is null then raise exception ''Unità storica non verificata: serve una verifica separata.'' using errcode=''PT409''; end if;
 if p_nota is not null then';
  else
   vecchia:='public.fattura_unita(pi.unit_of_measure)';nuova:='public.fattura_unita(rec.unita_snapshot)';
   if position(vecchia in def)=0 then raise exception 'Confronto unità note diverso dalla versione attesa'; end if;def:=replace(def,vecchia,nuova);
   vecchia:=' for r in';
   nuova:=' -- UNITA_RICEZIONE_SNAPSHOT_V1
 if rec.unita_snapshot is null then return jsonb_build_object(''unita_da_verificare'',true,''candidati'',''[]''::jsonb); end if;
 for r in';
  end if;
  if position(vecchia in def)=0 then raise exception 'Funzione % diversa dalla versione attesa',firma; end if;
  def:=replace(def,vecchia,nuova);
  if firma like 'public.fattura_ricezione_note_candidati%' then
   vecchia:='return jsonb_build_object(''candidati'',lista,';
   nuova:='return jsonb_build_object(''unita_da_verificare'',false,''candidati'',lista,';
   if position(vecchia in def)=0 then raise exception 'Risposta note diversa dalla versione attesa'; end if;
   def:=replace(def,vecchia,nuova);
  end if;
  execute def;
 end loop;
end $patch$;

do $read$
declare firma text; def text; a text; b text;
begin
 foreach firma in array array['public.ricezione_autonoma_candidati_ddt(uuid,uuid,uuid)','public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)'] loop
  if to_regprocedure(firma) is null then continue; end if;
  select pg_get_functiondef(to_regprocedure(firma)) into def;
  if (firma like 'public.ricezione_autonoma_candidati_ddt%' and position('pi.description,s.unita_snapshot as unit_of_measure' in def)>0)
   or (firma like 'public.fattura_ricezioni_autonome_candidati%' and position('pi.description,pi.sku,s.unita_snapshot as unit_of_measure' in def)>0) then continue; end if;
  if firma like 'public.ricezione_autonoma_candidati_ddt%' then
   a:='pi.description,pi.unit_of_measure,d.id ddt_id';
   b:='pi.description,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,d.id ddt_id';
   if position(a in def)=0 then raise exception 'Lettura unità DDT diversa dalla versione attesa'; end if;def:=replace(def,a,b);
   a:='public.ddt_unita(pi.unit_of_measure)';b:='public.ddt_unita(s.unita_snapshot)';
  else
   a:='pi.description,pi.sku,pi.unit_of_measure,po.oda_number';
   b:='pi.description,pi.sku,s.unita_snapshot as unit_of_measure,(s.unita_snapshot is null) as unita_da_verificare,po.oda_number';
   if position(a in def)=0 then raise exception 'Lettura unità fattura diversa dalla versione attesa'; end if;def:=replace(def,a,b);
   a:='public.fattura_unita(pi.unit_of_measure)';b:='public.fattura_unita(s.unita_snapshot)';
  end if;
  if position(a in def)=0 then raise exception 'Confronto unità lettura % diverso dalla versione attesa',firma; end if;
  def:=replace(def,a,b);
  execute def;
 end loop;
end $read$;
