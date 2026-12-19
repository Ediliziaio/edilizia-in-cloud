create or replace function public.extra_sal_fatture(p_company uuid,p_order uuid,p_extra uuid,p_fatture boolean default false)
returns table(tipo text, riferimento uuid, numero text, stato text, percentuale numeric, dettaglio text)
language sql stable security invoker set search_path = public, pg_temp as $$
with lavori as materialized (
  select id,phase_id,subphase_id from public.order_work_phase_voci
  where company_id=p_company and order_id=p_order and origine='variante' and origine_codice=p_extra::text
), verbali as materialized (
  select s.id,s.numero_sal,s.stato,v.id as voce,v.fase_id,v.percentuale_avanzamento
  from public.sal_records_visibili s join public.sal_voci_visibili v on v.sal_id=s.id
  where s.company_id=p_company and s.order_id=p_order
  and ((v.fase_id in (select phase_id from lavori) and not exists (
    select 1 from public.sal_voci_sottofasi_visibili x where x.voce_id=v.id))
    or exists (
    select 1 from public.sal_voci_sottofasi_visibili x join lavori l on l.subphase_id=x.sottofase_id where x.voce_id=v.id))
), sal as (
  select v.id,v.numero_sal,v.stato,
    case when count(x.id)=1 then max(x.percentuale_avanzamento)
         when count(x.id)=0 and count(*)=1 then max(v.percentuale_avanzamento) end as perc,
    count(x.id) as n
  from verbali v left join public.sal_voci_sottofasi_visibili x
    on x.voce_id=v.voce and x.sottofase_id in (select subphase_id from lavori)
  group by v.id,v.numero_sal,v.stato
), righe as (
  select d.id,d.numero,d.stato,r->>'id' as chiave
  from public.documenti_fiscali d
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.righe::jsonb)='array' then d.righe::jsonb else '[]'::jsonb end) r
  where p_fatture and d.company_id=p_company and d.deleted_at is null
    and (d.ordine_id=p_order or exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.ordine_id=p_order and f.fattura_id=d.id))
    and d.tipo in ('fattura','fattura_pa','acconto_fattura','fattura_differita_b','fattura_accompagnatoria')
    and d.stato not in ('annullata','stornata')
), legami as (
  select r.id,r.numero,r.stato,'Voce extra' as fonte from righe r join lavori l on r.chiave='fase:'||l.phase_id||':voce:'||l.id
  union
  select r.id,r.numero,r.stato,'Intera fase' from righe r join lavori l on r.chiave='fase:'||l.phase_id
  union
  select r.id,r.numero,r.stato,'SAL '||s.numero_sal from righe r join sal s on r.chiave like 'sal:'||s.id||':%'
)
select 'sal',s.id,s.numero_sal::text,s.stato::text,s.perc::numeric,
  case when n=0 then 'Solo fase' when n=1 then 'Voce extra' else n||' voci extra' end from sal s
union all
select 'fattura',id,numero::text,stato::text,null::numeric,string_agg(fonte,' · ' order by fonte) from legami group by id,numero,stato
order by 1 desc,3 desc,2
$$;
revoke all on function public.extra_sal_fatture(uuid,uuid,uuid,boolean) from public,anon;
grant execute on function public.extra_sal_fatture(uuid,uuid,uuid,boolean) to authenticated;
