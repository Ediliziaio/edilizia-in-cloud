select
(select count(*) from warehouse_stock where quantity<0) negative,
(select count(*) from warehouse_stock where quantity_reserved>quantity or quantity_reserved<0) riserve_anomale,
(select count(*) from warehouse_movements m left join warehouse_stock s on s.id=m.stock_item_id where s.id is null or s.company_id is distinct from m.company_id) movimenti_da_verificare,
(select count(*) from (select company_id,supplier_id,lower(btrim(numero_ddt)),extract(year from data_ricezione) from ddt_ricezione where supplier_id is not null and nullif(btrim(numero_ddt),'') is not null group by 1,2,3,4 having count(*)>1) d) gruppi_ddt_sospetti,
(select count(*) from (select company_id,invio_operazione_id from campo_rapportini where invio_operazione_id is not null group by 1,2 having count(*)>1) r) invii_ripetuti,
(select count(*) from (select rapportino_id from rendiconto_giornaliero_rapportini group by 1 having count(*)>1) g) rapportini_multi_rendiconto,
(select count(*) from purchase_order_items where quantity_received>quantity) sovraconsegne;

with righe as (
select r.id, lower(coalesce(nullif(btrim(e->>'nome'),''),nullif(btrim(e->>'descrizione'),''))) nome, lower(coalesce(nullif(e->>'unita',''),e->>'unita_misura','')) um
from campo_rapportini r cross join lateral jsonb_array_elements(case when jsonb_typeof(materiali_usati)='array' then materiali_usati else '[]'::jsonb end) e
where r.annullato_at is null and r.stato='approvato' and nullif(e->>'order_item_id','') is null and nullif(e->>'stock_item_id','') is null
)
select (select count(*) from (select id,nome,um from righe where nome is not null group by 1,2,3 having count(*)>1) d) chiavi_ambigue,
(select count(*) from rapportino_materiali_regolarizzati g join warehouse_movements m on m.id=g.movimento_id join campo_rapportini r on r.id=g.rapportino_id where r.annullato_at is not null or m.company_id is distinct from r.company_id or m.order_id is distinct from r.order_id) scarichi_da_verificare,
(select count(*) from (select company_id,lower(btrim(name)) from warehouse_stock where quantity_available>0 group by 1,2 having count(distinct warehouse_id)>1) s) nomi_in_piu_depositi;

select
(select count(*) from (select company_id,openapi_id from fatture_ricevute where nullif(btrim(openapi_id::text),'') is not null group by 1,2 having count(*)>1) f) fatture_stessa_origine,
(select count(*) from (select company_id,fornitore_id,lower(btrim(numero_fattura)),data_fattura from fatture_ricevute where fornitore_id is not null and data_fattura is not null and nullif(btrim(numero_fattura),'') is not null group by 1,2,3,4 having count(*)>1) f) gruppi_fatture_da_verificare,
(select count(*) from (select company_id,file_hash from ddt_document_jobs where file_hash is not null group by 1,2 having count(distinct ddt_id)>1) d) file_piu_ddt,
(select count(*) from (select company_id,purchase_order_id,order_id,amount from company_costs where purchase_order_id is not null and amount>0 group by 1,2,3,4 having count(*)>1) c) gruppi_costo_oda,
(select count(*) from fatture_ricevute f left join company_costs c on c.id=f.company_cost_id where f.company_cost_id is not null and (c.id is null or c.company_id is distinct from f.company_id)) legami_costo_incoerenti,
(select count(*) from (select company_id,warehouse_id,lower(btrim(internal_code)) from warehouse_stock where nullif(btrim(internal_code),'') is not null group by 1,2,3 having count(*)>1) s) codici_ripetuti,
(select count(*) from (select movimento_id from rapportino_materiali_regolarizzati where movimento_id is not null group by 1 having count(*)>1) g) movimenti_condivisi,
(select count(*) from (select company_id,request_id from warehouse_operation_requests group by 1,2 having count(*)>1) r) richieste_ripetute;

select (select count(*) from warehouse_stock) articoli,(select count(*) from warehouse_movements) movimenti,(select count(*) from ddt_ricezione) ddt,(select count(*) from fatture_ricevute) fatture,(select count(*) from campo_rapportini) rapportini,(select count(*) from rapportino_materiali_regolarizzati where movimento_id is not null) scarichi_regolarizzati,(select count(*) from rendiconto_giornaliero_rapportini) collegamenti_rendiconto,(select count(*) from company_costs) costi,(select count(*) from warehouse_operation_requests) richieste;

with righe as (
select r.id,e from campo_rapportini r cross join lateral jsonb_array_elements(case when jsonb_typeof(materiali_usati)='array' then materiali_usati else '[]'::jsonb end) e
where r.annullato_at is null and r.stato='approvato' and jsonb_typeof(e)='object')
select count(*) righe_approvate,count(*) filter(where nullif(e->>'order_item_id','') is not null) con_riga_commessa,
count(*) filter(where nullif(e->>'stock_item_id','') is not null) con_articolo,
count(*) filter(where nullif(e->>'stock_item_id','') is null and nullif(e->>'order_item_id','') is null) senza_entrambi,
count(*) filter(where nullif(e->>'stock_item_id','') is null and nullif(e->>'order_item_id','') is null and nullif(btrim(e->>'provenienza'),'') is null) senza_entrambi_e_origine
from righe;

with libere as (
select r.id, lower(coalesce(nullif(btrim(e->>'nome'),''),nullif(btrim(e->>'descrizione'),''))) || '|' || lower(coalesce(nullif(e->>'unita',''),e->>'unita_misura','')) chiave,e
from campo_rapportini r cross join lateral jsonb_array_elements(case when jsonb_typeof(materiali_usati)='array' then materiali_usati else '[]'::jsonb end) e
where r.annullato_at is null and r.stato='approvato' and jsonb_typeof(e)='object' and nullif(e->>'stock_item_id','') is null and nullif(e->>'order_item_id','') is null and nullif(btrim(e->>'provenienza'),'') is null)
select count(distinct l.id) rapportini,count(*) filter(where g.rapportino_id is not null) trattate,
count(*) filter(where l.chiave is null) senza_nome,
count(*) filter(where l.e->>'da_furgone'='true') furgone,
count(*) filter(where g.rapportino_id is null and l.chiave is not null and coalesce(l.e->>'da_furgone','false')<>'true') da_verificare
from libere l left join rapportino_materiali_regolarizzati g on g.rapportino_id=l.id and g.chiave=l.chiave;
