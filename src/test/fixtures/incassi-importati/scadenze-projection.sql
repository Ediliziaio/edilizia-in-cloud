with rate as materialized (
 select s.id,s.company_id,s.invoice_id,s.amount,s.paid_amount,s.status,s.due_date,s.rata_numero,
        i.importo_pagato,i.pagato_at,
        greatest(0,s.amount-coalesce(s.paid_amount,0)) capacita
 from public.scadenze s join public.documenti_fiscali_elenco_con_importate i
   on i.id=s.invoice_id and i.company_id=s.company_id and i.origine='importata'
 where s.direction='entrata' and s.status<>'annullata' and i.deleted_at is null
   and i.tipo not in('nota_credito','proforma') and i.stato not in('bozza','annullata','stornata')
   and not(i.stato='pagata' and i.totale_da_pagare-i.importo_pagato>0.005)
   and not exists(select 1 from public.documenti_fiscali n where n.id=s.invoice_id and n.company_id=s.company_id and n.deleted_at is null)
), allocazione as (
 select r.*,sum(coalesce(r.paid_amount,0))over(partition by r.company_id,r.invoice_id) gia_pagato,
 coalesce(sum(r.capacita)over(partition by r.company_id,r.invoice_id order by r.due_date nulls last,r.rata_numero nulls last,r.id rows between unbounded preceding and 1 preceding),0) precedente
 from rate r
), quote as (
 select a.id,a.pagato_at,round(coalesce(a.paid_amount,0)+least(a.capacita,greatest(0,a.importo_pagato-a.gia_pagato-a.precedente)),2) pagato
 from allocazione a
)
 , chiuse_da_nota as (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.stato='stornata'
 and i.tipo not in('nota_credito','proforma') and i.totale_documento>0 and i.totale_da_pagare<=0
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
)
select projected.* from public.scadenze s left join quote q on q.id=s.id
left join chiuse_da_nota c on c.id=s.invoice_id and c.company_id=s.company_id
cross join lateral jsonb_populate_record(null::public.scadenze,to_jsonb(s)||case
 when c.id is not null and s.direction='entrata' then jsonb_build_object('status','annullata')
 when q.id is not null then
 jsonb_build_object('paid_amount',q.pagato,
 'status',case when q.pagato>=s.amount and s.amount>0 then 'pagata' when q.pagato>0 then 'parziale' when s.status='pagata' then 'da_pagare' else s.status end,
 'paid_date',case when q.pagato>coalesce(s.paid_amount,0) then coalesce((q.pagato_at at time zone 'Europe/Rome')::date,s.paid_date)else s.paid_date end)
 else '{}'::jsonb end)projected;