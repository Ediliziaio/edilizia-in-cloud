-- Solo conteggi. Il perimetro è fissato a Demo Azienda 2.
-- Riferimento assente significa non risolto nello stock attuale della stessa azienda.
-- Non attribuire automaticamente una riga a un omonimo.
begin transaction read only;
set local statement_timeout='15s';
with stock as (select * from public.warehouse_stock where company_id='d2000000-0000-4000-a000-000000000002'::uuid), od as (select * from public.purchase_order_items where company_id='d2000000-0000-4000-a000-000000000002'::uuid),
rr as (select r.* from public.appalto_rendiconto_righe r join public.orders o on o.id=r.order_id where o.company_id='d2000000-0000-4000-a000-000000000002'::uuid and r.categoria='materiale')
select (select count(*) from stock) articoli,(select count(*) from stock where quantity<0) negative,(select count(*) from stock where quantity_reserved>quantity or quantity_reserved<0) riserve_anomale,(select count(*) from stock where quantity_available is distinct from quantity-quantity_reserved) disponibili_diverse,
(select count(*) from od) righe_ordine,(select count(*) from od where quantity_received>quantity or quantity_received<0) ricezioni_anomale,
(select count(*) from public.warehouse_movements m left join stock s on m.stock_item_id=s.id where m.company_id='d2000000-0000-4000-a000-000000000002'::uuid and s.id is null) orfani,
(select count(*) from rr) materiali_rendiconto,(select count(*) from rr where da_rapportino_id is not null) da_rapportino,
(select count(*) from public.campo_rapportini where company_id='d2000000-0000-4000-a000-000000000002'::uuid and stato='approvato' and annullato_at is null and jsonb_typeof(materiali_usati)='array' and materiali_usati<>'[]') approvati_con_materiali,
(select count(*) from public.fatture_ricevute where company_id='d2000000-0000-4000-a000-000000000002'::uuid) fatture,
(select count(*) from public.ddt_ricezione where company_id='d2000000-0000-4000-a000-000000000002'::uuid) ddt;

with c as (select id, order_id, data_lavoro, materiali_usati from public.campo_rapportini where company_id='d2000000-0000-4000-a000-000000000002'::uuid and stato='approvato' and annullato_at is null and jsonb_typeof(materiali_usati)='array' and materiali_usati<>'[]'),
x as (select c.*,e from c cross join lateral jsonb_array_elements(materiali_usati) e)
select count(distinct order_id) commesse,
count(*) voci,
count(*) filter(where e ? 'quantita') q,
count(*) filter(where nullif(e->>'stock_item_id','') is not null) stock,
count(*) filter(where nullif(e->>'order_item_id','') is not null) voce,
count(*) filter(where nullif(e->>'provenienza','') is not null) origine,
count(distinct id) filter(where exists(select from public.appalto_rendiconto_righe r where r.da_rapportino_id=x.id and r.categoria='materiale' and r.order_id=x.order_id)) riportati,
count(distinct id) filter(where exists(select from public.rendiconti_giornalieri g where g.order_id=x.order_id and g.data=x.data_lavoro and g.stato<>'annullato')) con_giorno from x;

with c as (select id, order_id, data_lavoro, materiali_usati from public.campo_rapportini where company_id='d2000000-0000-4000-a000-000000000002'::uuid and stato='approvato' and annullato_at is null and jsonb_typeof(materiali_usati)='array' and materiali_usati<>'[]'),
x as (select c.*,e from c cross join lateral jsonb_array_elements(materiali_usati) e)
select count(*) filter(where nullif(e->>'stock_item_id','') is not null and s.id is null) stock_assente, count(*) filter(where nullif(e->>'order_item_id','') is not null and o.id is null) voce_assente,
count(*) filter(where o.stock_item_id is not null and s.id is not null and o.stock_item_id<>s.id) stock_diverso,
count(*) filter(where e->>'quantita' is null or replace(e->>'quantita',',','.') !~ '^[0-9]+([.][0-9]+)?$') quantita_anomala,
count(*) filter(where s.id is not null and public.ddt_unita(public.unita_confrontabile(s.unita_misura))<>public.ddt_unita(public.unita_confrontabile(coalesce(nullif(e->>'unita',''),e->>'unita_misura')))) unita_diverse

from x
left join public.warehouse_stock s on s.company_id='d2000000-0000-4000-a000-000000000002'::uuid and s.id::text=e->>'stock_item_id'
left join public.order_items o on o.order_id=x.order_id and o.id::text=e->>'order_item_id';

with c as (select id, order_id, data_lavoro, materiali_usati from public.campo_rapportini where company_id='d2000000-0000-4000-a000-000000000002'::uuid and stato='approvato' and annullato_at is null and jsonb_typeof(materiali_usati)='array' and materiali_usati<>'[]'),
x as (select c.*,e from c cross join lateral jsonb_array_elements(materiali_usati) e)
select s.id is null as assente, o.stock_item_id is null as voce_senza_stock, count(*) as righe,
count(distinct e->>'stock_item_id') as riferimenti,
count(distinct x.id) rapporti, count(*) filter(where e->>'stock_item_id' ~* '^[a-f0-9-]{36}$') uuid, min(data_lavoro),max(data_lavoro)
from x
left join public.warehouse_stock s on s.company_id='d2000000-0000-4000-a000-000000000002'::uuid and s.id::text=e->>'stock_item_id'
left join public.order_items o on o.order_id=x.order_id and o.id::text=e->>'order_item_id' where nullif(e->>'stock_item_id','') is not null group by 1,2;

with periodo as (select date '2026-10-01' dal, date '2026-12-01' al), c as (
select id, order_id, materiali_usati from public.campo_rapportini,periodo
where company_id='d2000000-0000-4000-a000-000000000002'::uuid and stato='approvato' and annullato_at is null and data_lavoro>=dal and data_lavoro<al and jsonb_typeof(materiali_usati)='array' and materiali_usati<>'[]'),
x as (select c.*,e from c cross join lateral jsonb_array_elements(materiali_usati) e)
select count(distinct x.id) rapporti,
count(distinct order_id) commesse,
count(*) voci,
count(*) filter(where nullif(e->>'stock_item_id','') is not null and s.id is null) senza_stock_attuale,
(select count(*) from public.fatture_ricevute,periodo where company_id='d2000000-0000-4000-a000-000000000002'::uuid and data_fattura>=dal and data_fattura<al) fatture,
(select count(*) from public.ddt_ricezione,periodo where company_id='d2000000-0000-4000-a000-000000000002'::uuid and data_ricezione>=dal and data_ricezione<al) ddt,
(select count(*) from public.purchase_orders,periodo where company_id='d2000000-0000-4000-a000-000000000002'::uuid and issue_date>=dal and issue_date<al) ordini

from x
left join public.warehouse_stock s on s.company_id='d2000000-0000-4000-a000-000000000002'::uuid and s.id::text=e->>'stock_item_id';
with dda as (
 select d.id,d.purchase_order_id,d.supplier_id from public.ddt_ricezione d where d.company_id='d2000000-0000-4000-a000-000000000002'::uuid and d.data_ricezione>=date '2026-10-01' and d.data_ricezione<date '2026-12-01'
), fa as (
 select f.id,f.fornitore_id from public.fatture_ricevute f where f.company_id='d2000000-0000-4000-a000-000000000002'::uuid and f.data_fattura>=date '2026-10-01' and f.data_fattura<date '2026-12-01'
), links as (
 select d.id as ddt,f.id as fattura,d.supplier_id,f.fornitore_id from public.fattura_ddt x join dda d on d.id=x.ddt_ricezione_id join fa f on f.id=x.fattura_ricevuta_id where x.company_id='d2000000-0000-4000-a000-000000000002'::uuid
)
select (select count(*) from dda where purchase_order_id is null) senza_ordine_in_testata,
 (select count(*) from dda where not exists(select from links where links.ddt=dda.id)) senza_fattura_bimestre,
 (select count(*) from fa where not exists(select from links where links.fattura=fa.id)) senza_ddt_bimestre,
 count(*) collegamenti, count(*)-count(distinct (ddt,fattura)) ripetizioni,
 count(*) filter(where supplier_id<>fornitore_id) fornitori_diversi from links;
rollback;
