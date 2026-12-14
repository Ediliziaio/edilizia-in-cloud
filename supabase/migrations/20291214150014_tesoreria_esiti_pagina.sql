create or replace function public.tesoreria_esiti_pagina(p_company uuid,p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.bank_operativa_access(p_company,false);
 if cardinality(p_ids)>100 then raise exception 'Massimo 100 movimenti'; end if;
 return (select coalesce(jsonb_object_agg(t.id,jsonb_build_object(
   'esito',case when e.scartato_at is not null then 'scartato' else e.esito end,
   'natura',e.natura,'il',e.calcolato_at)), '{}'::jsonb)
 from public.bank_transactions t left join public.tesoreria_esiti e
 on e.transaction_id=t.id and e.company_id=t.company_id
 where t.company_id=p_company and t.id=any(p_ids) and t.status='booked'
 and t.chiuso_senza_documento is null
 and coalesce(t.reconciliation_status,'pending') in ('pending','suggestion','parziale'));
end $$;
revoke all on function public.tesoreria_esiti_pagina(uuid,uuid[]) from public,anon;
grant execute on function public.tesoreria_esiti_pagina(uuid,uuid[]) to authenticated;
