-- Proposta locale: la valorizzazione degli scarichi usa il medio disponibile
-- al momento dello scarico, non il medio finale dell'articolo.
-- Non applicare in produzione senza revisione, migrazione e collaudo integrato.
-- Le correzioni in un esercizio chiuso restano da gestire tramite rettifica.
create or replace function public.ddt_prezzo_stock(p_company uuid, p_stock uuid)
returns void language plpgsql security definer set search_path=public,pg_temp set lock_timeout='3s' as $$
declare
 s public.warehouse_stock%rowtype;
 m record;
 saldo numeric := 0; medio numeric := 0; prezzo numeric;
 incerto boolean := false; ha_carico_ddt boolean := false; n integer := 0; da_rivalutare integer := 0;
 motivo text; precedente_at timestamptz; precedente_tipo text; precedente_valorizza boolean;
 ids_carichi uuid[] := '{}'; prezzi_carichi numeric[] := '{}';
 ids_scarichi uuid[] := '{}'; prezzi_scarichi numeric[] := '{}';
begin
 select * into s from public.warehouse_stock where id=p_stock and company_id=p_company for update;
 if not found then return; end if;

 if exists(select 1 from public.warehouse_movements w where w.stock_item_id=p_stock and w.company_id is distinct from p_company) then
  motivo:='un movimento dell’articolo ha azienda incoerente';
 elsif exists(select 1 from public.ddt_consegne c where c.stock_item_id=p_stock and c.company_id=p_company
   and c.tipo='ingresso' and c.movimento_id is not null group by c.movimento_id having count(*)>1) then
  motivo:='più consegne indicano lo stesso movimento: verificare lo storico';
 end if;
 if motivo is not null then
  update public.warehouse_stock set prezzo_da_definire=true,costo_ricalcolo_sospeso=motivo,
   costo_ricalcolo_sospeso_at=case when costo_ricalcolo_sospeso is distinct from motivo then now() else costo_ricalcolo_sospeso_at end
   where id=p_stock and company_id=p_company;
  return;
 end if;

 -- Le righe esistenti sono bloccate mentre si ricostruisce la storia.
 -- I servizi che inseriscono movimenti devono bloccare la stessa riga stock.
 for m in
  select w.*,c.id as consegna_ddt,r.prezzo_unitario as prezzo_ddt,d.data_ricezione as data_ricezione_ddt,
   coalesce((select sum(v.quantita) from public.fattura_ddt_consumi(p_company,array[d.id],null) v
     where v.riga_id=r.id),0) >= r.quantita and not exists (
       select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
       where storno.company_id=p_company and originale.ddt_riga=r.id
     ) as ddt_fatturato_interamente,
   exists (select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
     on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
     where storno.company_id=p_company and originale.ddt_riga=r.id) as ddt_con_storno
  from public.warehouse_movements w
  left join public.ddt_consegne c on c.movimento_id=w.id and c.company_id=p_company and c.stock_item_id=p_stock and c.tipo='ingresso'
  left join public.ddt_righe r on r.id=c.riga_id and r.company_id=p_company
  left join public.ddt_ricezione d on d.id=c.ddt_id and d.company_id=p_company
  where w.stock_item_id=p_stock and w.company_id=p_company
  order by w.created_at,w.id limit 10001 for update of w
 loop
  n:=n+1;
  if n>10000 then motivo:='oltre 10.000 movimenti: il medio non si ricostruisce da qui'; exit; end if;
  if m.created_at is null then motivo:='un movimento non ha una data registrata'; exit; end if;
  if m.consegna_ddt is not null and (m.data_ricezione_ddt is null or m.data_ricezione_ddt::date<>(m.created_at at time zone 'Europe/Rome')::date) then
   motivo:='la data effettiva di ricezione non coincide con la registrazione: verificare la sequenza'; exit;
  end if;
  -- Un timestamp identico non prova l'ordine tra carico e scarico: l'UUID
  -- non è un numero progressivo e non deve inventare una sequenza fisica.
  if precedente_at=m.created_at and (precedente_tipo is distinct from m.movement_type
     or (m.movement_type='carico' and (not coalesce(m.valorizza_medio,true) or not coalesce(precedente_valorizza,true)))) then
   motivo:='movimenti con lo stesso orario: verificare la sequenza'; exit;
  end if;
  precedente_at:=m.created_at; precedente_tipo:=m.movement_type; precedente_valorizza:=m.valorizza_medio;
  if m.quantity is null or m.quantity<=0 then motivo:='un movimento ha quantità vuota o non positiva'; exit; end if;
  if m.movement_type='carico' then
   if m.consegna_ddt is not null then ha_carico_ddt:=true; end if;
   prezzo:=case when m.consegna_ddt is not null then m.prezzo_ddt else m.unit_cost end;
   if prezzo is null or prezzo<0 or m.ddt_con_storno or (m.costo_provvisorio and not coalesce(m.ddt_fatturato_interamente,false)) or (m.consegna_ddt is null and prezzo=0) then
    incerto:=true;
   elsif coalesce(m.valorizza_medio,true) then
    medio:=case when saldo<=0 then prezzo else (saldo*medio+m.quantity*prezzo)/(saldo+m.quantity) end;
   elsif saldo<=0 then
    motivo:='carico iniziale escluso dal costo medio: verificare la valorizzazione'; exit;
   end if;
   if m.consegna_ddt is not null and prezzo is not null and (m.unit_cost is distinct from prezzo or (m.costo_provvisorio and coalesce(m.ddt_fatturato_interamente,false))) then
    if exists(select 1 from public.contabilita_esercizi e where e.company_id=p_company
      and e.anno=extract(year from m.created_at at time zone 'Europe/Rome')::integer
      and (e.chiuso_il is not null or (e.stampato_fino_al is not null and (m.created_at at time zone 'Europe/Rome')::date<=e.stampato_fino_al)))
      or exists(select 1 from public.fiscalita_periodi f where f.company_id=p_company
       and f.mese=date_trunc('month',m.created_at at time zone 'Europe/Rome')::date and f.stato='chiuso') then
     motivo:='un carico da rivalutare appartiene a un periodo chiuso o stampato'; exit;
    end if;
    ids_carichi:=array_append(ids_carichi,m.id); prezzi_carichi:=array_append(prezzi_carichi,prezzo);
   end if;
   saldo:=saldo+m.quantity;
  elsif m.movement_type='scarico' then
   if saldo<m.quantity then motivo:='gli scarichi superano i carichi: manca un carico nello storico'; exit; end if;
   if m.costo_provvisorio and ha_carico_ddt then
    if incerto or saldo<=0 then motivo:='il costo al momento di uno scarico è ancora da verificare'; exit; end if;
    if exists(select 1 from public.contabilita_esercizi e where e.company_id=p_company
      and e.anno=extract(year from m.created_at at time zone 'Europe/Rome')::integer
      and (e.chiuso_il is not null or (e.stampato_fino_al is not null and (m.created_at at time zone 'Europe/Rome')::date<=e.stampato_fino_al)))
      or exists(select 1 from public.fiscalita_periodi f where f.company_id=p_company
       and f.mese=date_trunc('month',m.created_at at time zone 'Europe/Rome')::date and f.stato='chiuso') then
     motivo:='uno scarico da rivalutare appartiene a un periodo chiuso o stampato'; exit;
    end if;
    da_rivalutare:=da_rivalutare+1;
    if da_rivalutare>5000 then motivo:='più di 5000 scarichi provvisori: rivalutazione sospesa'; exit; end if;
    ids_scarichi:=array_append(ids_scarichi,m.id); prezzi_scarichi:=array_append(prezzi_scarichi,round(medio,4));
   end if;
   saldo:=saldo-m.quantity;
   if saldo=0 then incerto:=false; medio:=0; end if;
  else
   motivo:='movimento di tipo sconosciuto: '||coalesce(m.movement_type,'vuoto'); exit;
  end if;
 end loop;

 if motivo is null and n=0 then motivo:='nessun movimento registrato'; end if;
 if motivo is null and abs(saldo-s.quantity)>0.000001 then
  motivo:=format('la somma dei movimenti (%s) non coincide con la giacenza (%s)',trim_scale(saldo),trim_scale(s.quantity::numeric));
 end if;
 if motivo is null and incerto then motivo:='uno o più carichi non hanno un costo attendibile'; end if;
 if motivo is not null then
  update public.warehouse_stock set prezzo_da_definire=true,costo_ricalcolo_sospeso=motivo,
   costo_ricalcolo_sospeso_at=case when costo_ricalcolo_sospeso is distinct from motivo then now() else costo_ricalcolo_sospeso_at end
   where id=p_stock and company_id=p_company;
  return;
 end if;

 if cardinality(ids_carichi)>0 then
  update public.warehouse_movements w set unit_cost=x.prezzo,
   costo_provvisorio=case when exists (
     select 1 from public.ddt_consegne c join public.ddt_righe r on r.id=c.riga_id and r.company_id=p_company
     where c.movimento_id=w.id and c.company_id=p_company and r.quantita <=
       (select coalesce(sum(v.quantita),0) from public.fattura_ddt_consumi(p_company,array[c.ddt_id],null) v where v.riga_id=r.id)
       and not exists (select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita originale
         on originale.id=storno.rettifica_di and originale.company_id=storno.company_id
         where storno.company_id=p_company and originale.ddt_riga=r.id)
   ) then false else w.costo_provvisorio end
   from unnest(ids_carichi,prezzi_carichi) as x(id,prezzo)
   where w.id=x.id and w.company_id=p_company and w.stock_item_id=p_stock;
 end if;
 if cardinality(ids_scarichi)>0 then
  update public.warehouse_movements w set unit_cost=x.prezzo,costo_provvisorio=false
   from unnest(ids_scarichi,prezzi_scarichi) as x(id,prezzo)
   where w.id=x.id and w.company_id=p_company and w.stock_item_id=p_stock and w.costo_provvisorio;
 end if;
 update public.warehouse_stock set unit_cost=round(medio,4),prezzo_da_definire=false,
  costo_ricalcolo_sospeso=null,costo_ricalcolo_sospeso_at=null,updated_at=now()
  where id=p_stock and company_id=p_company;
end $$;
revoke all on function public.ddt_prezzo_stock(uuid,uuid) from public,anon,authenticated;
