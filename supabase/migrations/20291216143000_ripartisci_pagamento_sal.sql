create or replace function public.ripartisci_pagamento_sal(p_sal uuid,p_movimento uuid,p_quote jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 s public.sal_subappaltatori; p public.prima_nota_entries; f public.fatture_ricevute;
 q record; gruppo uuid; movimento uuid; esito jsonb; prima boolean:=true;
begin
 select * into strict s from public.sal_subappaltatori where id=p_sal;
 perform public.spesa_pagamento_autorizza(s.company_id);
 if auth.uid() is null or not exists(select from public.user_roles u join public.profiles pr on pr.id=u.user_id where u.user_id=auth.uid() and u.role='company_admin' and pr.company_id=s.company_id)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',s.company_id),false)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',s.company_id),false)
 then raise exception 'Riparto non autorizzato' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(s.company_id::text,2810));
 select * into strict s from public.sal_subappaltatori where id=p_sal and stato in ('verificato','pagato') for update;
 select * into strict p from public.prima_nota_entries where id=p_movimento and company_id=s.company_id and sal_sub_id=s.id for update;
 if p.cost_id is not null or p.gruppo_id is not null or p.auto_source is distinct from 'sal_sub_payment'
 or p.direction is distinct from 'uscita' or p.scadenza_id is not null or p.reversal_of is not null
 or p.bank_transaction_id is not null or p.movimento_id is not null or p.amount<=0
 or exists(select from public.prima_nota_entries where reversal_of=p.id)
 or not exists(select from public.sal_sub_pagamenti a where a.prima_nota_id=p.id and a.company_id=s.company_id and a.sal_id=s.id and a.importo=p.amount)
 then raise exception 'Pagamento non disponibile o già ripartito';end if;
 if jsonb_typeof(p_quote) is distinct from 'array' or jsonb_array_length(p_quote) not between 2 and 100 then raise exception 'Seleziona almeno due fatture';end if;
 if (select count(distinct fattura)<>jsonb_array_length(p_quote) or sum(importo) is distinct from p.amount
   or bool_or(importo is null or importo<=0 or importo<>round(importo,2))
   from jsonb_to_recordset(p_quote) as x(fattura uuid,importo numeric))
 then raise exception 'Controlla fatture, centesimi e totale delle quote';end if;
 insert into public.prima_nota_gruppi(company_id,direction,descrizione,importo,entry_date,payment_method,reference_number,created_by)
 values(s.company_id,'uscita',p.description,p.amount,p.entry_date,p.payment_method,p.reference_number,auth.uid()) returning id into gruppo;
 for q in select * from jsonb_to_recordset(p_quote) as x(fattura uuid,importo numeric) order by fattura loop
   select * into strict f from public.fatture_ricevute where id=q.fattura and company_id=s.company_id
    and contratto_subappalto_id=s.contratto_id and sal_subappaltatore_id=s.id and company_cost_id is not null
    and stato is distinct from 'rifiutata' and coalesce(tipo_documento,'') not in ('TD04','passive_credit_note') and not coalesce(subappalto_acconto,false) for update;
   if not exists(select from public.company_costs where id=f.company_cost_id and company_id=s.company_id and not is_paid)
    or exists(select from public.fatture_ricevute where id<>f.id and company_cost_id=f.company_cost_id)
    then raise exception 'Costo non disponibile o già saldato';end if;
   esito:=public.spesa_pagamento_sincronizza(f.company_cost_id);
   if q.importo>coalesce((esito->>'residuo')::numeric,0) then raise exception 'Quota superiore al residuo della fattura %',f.numero_fattura;end if;
   if prima then
    update public.prima_nota_entries set cost_id=f.company_cost_id,amount=q.importo,gruppo_id=gruppo where id=p.id returning id into strict movimento;
    update public.sal_sub_pagamenti set importo=q.importo where prima_nota_id=p.id and sal_id=s.id;
    if not found then raise exception 'Quota SAL non modificabile';end if;
    prima:=false;
   else
    insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,reference_number,order_id,sal_sub_id,is_auto,auto_source,created_by,cost_id,gruppo_id,bank_account_id,conto_liquidita_id,account_label)
     values(p.company_id,p.direction,p.category,p.description,q.importo,p.entry_date,p.payment_method,p.reference_number,p.order_id,s.id,p.is_auto,p.auto_source,auth.uid(),f.company_cost_id,gruppo,p.bank_account_id,p.conto_liquidita_id,p.account_label) returning id into movimento;
    insert into public.sal_sub_pagamenti(company_id,sal_id,prima_nota_id,importo,request_id,payload)
     values(s.company_id,s.id,movimento,q.importo,gen_random_uuid(),jsonb_build_object('riparto',gruppo,'origine',p.id));
   end if;
   perform public.spesa_pagamento_sincronizza(f.company_cost_id);
   update public.fatture_ricevute set updated_at=now() where id=f.id;
 end loop;
 if p.amount is distinct from (select sum(e.amount) from public.prima_nota_entries e join public.sal_sub_pagamenti a on a.prima_nota_id=e.id and a.sal_id=s.id and a.importo=e.amount where e.gruppo_id=gruppo)
 then raise exception 'Importi non riconciliati';end if;
 return gruppo;
end $$;
revoke all on function public.ripartisci_pagamento_sal(uuid,uuid,jsonb) from public,anon;
grant execute on function public.ripartisci_pagamento_sal(uuid,uuid,jsonb) to authenticated;
