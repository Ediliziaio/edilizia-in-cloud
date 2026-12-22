-- SOLA LETTURA. Da lanciare PRIMA di applicare 20291230090400_ce_resi_prezzo_certo.sql.
-- Elenca le commesse il cui costo cambia con la regola nuova dei resi (prima e dopo) e
-- quelle con un reso «da verificare», che dopo avranno il margine segnalato come parziale.
-- L'arrotondamento ai centesimi (meno di un centesimo per voce) non viene elencato.
-- Dopo la migrazione «prima» e «dopo» non hanno più senso: la vista è già nuova.
begin transaction read only;
set local statement_timeout='60s';
with movimenti as (
  select o.id commessa, wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda,
    sum(case when wm.movement_type='scarico' then wm.quantity
      when coalesce(wm.notes,'') like 'Divisione tra le fasi:%' then -wm.quantity else 0 end) uscito,
    sum(case when wm.movement_type='carico' and coalesce(wm.notes,'') not like 'Divisione tra le fasi:%' then wm.quantity else 0 end) tornato,
    min(wm.unit_cost) minimo, max(wm.unit_cost) massimo,
    bool_or(coalesce(wm.notes,'') like 'Divisione tra le fasi:%') divisa,
    bool_and(nullif(btrim(wm.lot_number),'') is not null and coalesce(wm.unit_cost,0)>0
      and coalesce(wm.quantity,0)>0 and not coalesce(wm.costo_provvisorio,false)) pulito
  from public.orders o
  cross join lateral (select 1 from public.warehouse_movements r where r.order_id=o.id and r.movement_type='carico'
    and r.rientro_commessa and r.order_item_id is not null limit 1) ha_resi
  cross join lateral public.oda_copertura_righe(o.id) cop(order_item_id,order_id,coperta,valore_oda)
  join public.warehouse_movements wm on wm.order_item_id=cop.order_item_id and wm.order_id=o.id and wm.company_id=o.company_id
  where wm.movement_type='scarico' or (wm.movement_type='carico' and wm.rientro_commessa)
  group by 1,2,3,4,5,6
), righe as (
  select commessa, order_item_id, min(valore_oda) v, min(coperta) coperta, sum(uscito) uscito, sum(tornato) tornato,
    count(distinct stock_item_id) articoli, sum(tornato*minimo) reso_lotti,
    sum(uscito*minimo) filter (where pulito and minimo=massimo) usciti_certi,
    round(sum(uscito*minimo),2)=round(min(valore_oda),2) and count(distinct stock_item_id)>1
      and bool_and(pulito and not divisa and tornato<=uscito and minimo=massimo) quadrava,
    not bool_or(divisa) and bool_and(tornato=0 or (pulito and minimo=massimo and tornato<=uscito)) certo
  from movimenti group by 1,2 having sum(tornato)>0
), valori as (
  select *, v*least(1,tornato/nullif(greatest(uscito,coperta,tornato),0)) proporzione from righe
), resi as (
  select commessa,
    sum(case when quadrava and v>0 then least(v,reso_lotti) else proporzione end) prima,
    sum(case when certo and v>0 then least(v,reso_lotti*case when round(usciti_certi,2)>round(v,2) then v/usciti_certi else 1 end)
      else proporzione end) dopo,
    count(*) filter (where v>0 and not certo and articoli>1) da_verificare
  from valori group by 1
)
select c.name azienda, b.order_code commessa, b.id,
  round(r.prima,2) resi_prima, round(r.dopo,2) resi_dopo,
  round(b.consuntivo,2) costi_prima, round(b.consuntivo+r.prima-r.dopo,2) costi_dopo,
  round(b.margine,2) margine_prima, round(b.margine-r.prima+r.dopo,2) margine_dopo,
  r.da_verificare
from resi r join private.office_order_economics_base b on b.id=r.commessa join public.companies c on c.id=b.company_id
where round(r.prima,2)<>round(r.dopo,2) or r.da_verificare>0
order by abs(r.dopo-r.prima) desc, b.id;
rollback;
