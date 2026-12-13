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
 , note_parziali as materialized (
 select i.id,i.company_id,least(i.totale_documento,greatest(0,i.totale_documento-i.totale_da_pagare)) riduzione
 from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.tipo not in('nota_credito','proforma')
 and i.stato not in('bozza','annullata','stornata') and i.totale_documento>0 and i.totale_da_pagare>0
 and i.totale_documento-i.totale_da_pagare>0.005
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
 and abs((select sum(s.amount)from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')-i.totale_documento)<=0.005
), piani_da_verificare as materialized (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.tipo not in('nota_credito','proforma')
 and i.stato not in('bozza','annullata','stornata','pagata')and i.totale_documento>0 and i.totale_da_pagare>0
 and i.totale_documento-i.totale_da_pagare>0.005
 and exists(select 1 from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')
 and abs((select sum(s.amount)from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')-i.totale_documento)>0.005
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
), rate_note as (
 select s.id,s.amount,n.riduzione,least(s.amount,coalesce(q.pagato,s.paid_amount,0)) paid_cap,
 greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)) unpaid_cap,
 sum(greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id)unpaid_total,
 coalesce(sum(greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id order by s.due_date desc nulls first,s.rata_numero desc nulls first,s.id desc rows between unbounded preceding and 1 preceding),0)successive,
 coalesce(sum(least(s.amount,coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id order by s.due_date desc nulls first,s.rata_numero desc nulls first,s.id desc rows between unbounded preceding and 1 preceding),0)paid_successive
 from public.scadenze s join note_parziali n on n.company_id=s.company_id and n.id=s.invoice_id
 left join quote q on q.id=s.id
 where s.direction='entrata'and s.status<>'annullata'
), importi_netti as (
 select r.id,round(greatest(0,r.amount
 -least(r.unpaid_cap,greatest(0,r.riduzione-r.successive))
 -least(r.paid_cap,greatest(0,r.riduzione-r.unpaid_total-r.paid_successive))),2)amount from rate_note r
), chiuse_da_nota as (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.stato='stornata'
 and i.tipo not in('nota_credito','proforma') and i.totale_documento>0 and i.totale_da_pagare<=0
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
)
select projected.*,coalesce(review.id is not null and s.direction='entrata'and s.status<>'annullata',false) piano_nc_da_verificare,(net.id is not null) credit_note_applied from public.scadenze s left join quote q on q.id=s.id
left join importi_netti net on net.id=s.id
left join piani_da_verificare review on review.company_id=s.company_id and review.id=s.invoice_id
left join chiuse_da_nota c on c.id=s.invoice_id and c.company_id=s.company_id
cross join lateral jsonb_populate_record(null::public.scadenze,to_jsonb(s)||case
 when c.id is not null and s.direction='entrata' then jsonb_build_object('status','annullata')
 when q.id is not null or net.id is not null then
 jsonb_build_object('amount',coalesce(net.amount,s.amount),'paid_amount',coalesce(q.pagato,s.paid_amount),
 'status',case when coalesce(net.amount,s.amount)<=0 then case when coalesce(q.pagato,s.paid_amount,0)>0 then 'pagata'else 'annullata'end when coalesce(q.pagato,s.paid_amount,0)>=coalesce(net.amount,s.amount)then 'pagata' when coalesce(q.pagato,s.paid_amount,0)>0 then 'parziale' when s.status='pagata' then 'da_pagare' else s.status end,
 'paid_date',case when q.pagato>coalesce(s.paid_amount,0) then coalesce((q.pagato_at at time zone 'Europe/Rome')::date,s.paid_date)else s.paid_date end)
 else '{}'::jsonb end)projected;
