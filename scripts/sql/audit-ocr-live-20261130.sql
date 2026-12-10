-- Verifica ripetibile LIVE, esclusivamente in lettura.
-- Non invoca provider, non crea record e non espone contenuti o chiavi API.
-- Le metriche dei log non sono accuratezza OCR né costo completo per documento.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '20s';

-- Prove deterministiche delle funzioni realmente installate.
with cases(input,expected) as (values
  ('m','ml'),('m²','mq'),('m³','mc'),('m2','mq'),('m3','mc'),
  (' MQ ','mq'),('MC','mc'),('nr','pz'),('pcs','pz'),('kg','kg'))
select input,expected,public.ddt_unita(input) actual,
       public.ddt_unita(input)=expected passed from cases;

with cases(a,b,expected_equal) as (values
  ('1/23','12/3',false),(' A 123 ','A123',true),('00012','12',false),
  ('ab-01','AB-01',true),('A/1','A1',false),('1-23','1/23',false))
select a,b,expected_equal,
       (public.ddt_confronto_numero(a)=public.ddt_confronto_numero(b))=expected_equal passed
from cases;

with cases(input,expected) as (values
  ('m','m'),('m²','m2'),('m³','m3'),('mq','m2'),('mc','m3'),('ml','m'),
  ('pz','cad'),('nr.','cad'),('kg','kg'),('ore','h'),('giornate','gg'),('a corpo','a corpo'))
select input,expected,public.unita_normalizzata(input) actual,
       public.unita_normalizzata(input)=expected passed from cases;

-- Stato operativo, non tasso di accuratezza.
select source,status,count(*) jobs,max(attempts) max_attempts
from public.ddt_document_jobs group by source,status order by source,status;

select case
  when last_error is null or trim(last_error)='' then 'no_message'
  when last_error ~* '(payment_method_required|metodo.*pagamento|carta.*pagamento)' then 'payment_method_missing'
  when last_error ~* '(insufficient_credits|crediti insufficienti|crediti.*esaurit|saldo.*insufficient)' then 'company_credits'
  when last_error ~* '(openrouter|provider)' then 'provider_billing'
  when last_error ~* '(abbonamento|sospes|scadut)' then 'subscription'
  else 'other_needs_review'
end category,count(*) jobs
from public.ddt_document_jobs where status='error' group by 1 order by jobs desc;

select count(*) analyses,count(pages_count) with_page_count,count(cost_eur) with_cost,
       count(processing_time_ms) with_latency,
       count(*) filter(where structured_fields ? '_document_segments') with_segmentation,
       count(*) filter(where structured_fields ? '_analysis_claim') with_claim
from public.document_analysis_results;

-- Una sola tabella di log: non sommare altri ledger senza deduplicazione.
select task_key,model_used,status,count(*) calls,
       count(*) filter(where cost_usd is null) cost_unknown,
       round(sum(cost_usd)::numeric,6) recorded_usd,
       round(avg(duration_ms)::numeric,0) avg_ms,
       percentile_disc(0.95) within group(order by duration_ms)
         filter(where duration_ms is not null) p95_ms
from public.ai_router_usage_log
where created_at >= '2026-11-23T00:00:00Z'
  and task_key ~* '(ddt|document|comput|invoice|fattur|ocr|contratt|pdf|vision|bank|listin)'
group by task_key,model_used,status order by calls desc;

rollback;
