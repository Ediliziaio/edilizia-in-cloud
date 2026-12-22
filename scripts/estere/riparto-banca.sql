-- Per riferimenti strutturati "A;B". Pagamento parziale solo per singola fattura e conferma esplicita.
drop function if exists public.estere_riparto_banca(uuid,boolean);
create or replace function public.estere_riparto_banca(p_tx uuid,p_anteprima jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c uuid:=public.get_my_company_id(); t public.bank_transactions; f public.fatture_ricevute;
 refs text[]; num text; conto uuid; rata uuid; nr int; quota numeric; somma numeric:=0;
 parti jsonb:='[]'; viste jsonb:='[]'; fornitore uuid;
begin
 if c is distinct from 'd3000000-0000-4000-a000-000000000001'::uuid
 or not exists(select from public.companies where id=c and name='Demo Azienda 2 · Locale')
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 or not exists(select from public.estere_pilota where company_id=c and operatore=auth.uid()) then raise exception 'Demo non abilitata';end if;
 perform public.richiedi_riconciliazione_banca(c);
 select * into strict t from public.bank_transactions where company_id=c and id=p_tx and status='booked'
 and transaction_type='debit' and amount<0 and currency='EUR' and reconciliation_status is distinct from 'ignored'
 and nullif(trim(counterparty_name),'') is not null for update;
 if exists(select from public.bank_reconciliations where transaction_id=t.id and unmatched_at is null) then raise exception 'Bonifico già utilizzato';end if;
 select public.estere_leggi_causale(t.reference,t.description,coalesce(array_agg(upper(trim(numero_fattura))),'{}')) into refs
 from public.fatture_ricevute where company_id=c and upper(trim(cedente_ragione_sociale))=upper(trim(t.counterparty_name));
 if refs is null or cardinality(refs)>100 or ''=any(refs) or cardinality(refs)<>(select count(distinct n) from unnest(refs)n)
 then raise exception 'Riferimenti da verificare';end if;
 foreach num in array refs loop
 select * into strict f from public.fatture_ricevute where company_id=c and upper(trim(numero_fattura))=num
 and upper(trim(cedente_ragione_sociale))=upper(trim(t.counterparty_name)) for update;
 select supplier_id into strict conto from public.company_costs where company_id=c and id=f.company_cost_id and annullato_il is null for update;
 if conto is null or (fornitore is not null and fornitore<>conto) then raise exception 'Verificare il fornitore';end if;
 fornitore:=conto;
 quota:=(public.dettaglio_pagamento_costo(f.company_cost_id)->>'residuo')::numeric;
 if quota is null or quota<=0 then raise exception 'Residuo non valido';end if;
 if cardinality(refs)=1 then quota:=least(quota,-t.amount);end if;
 select count(*),(array_agg(id))[1] into nr,rata from public.rate_fornitori where company_id=c and fattura_ricevuta_id=f.id
 and stato not in ('pagata','stornata');
 if nr>1 then raise exception 'Scegliere la rata';end if;
 somma:=somma+quota;
 parti:=parti||jsonb_build_array(jsonb_build_object('tipo',case when nr=1 then 'rata_fornitore' else 'ricevuta' end,'id',coalesce(rata,f.id),'importo',quota));
 viste:=viste||jsonb_build_array(jsonb_build_object('fattura',num,'quota',quota,'ricevuta',f.id,'rata',rata,'fornitore',conto,'conto',t.account_id,'data',t.booking_date,'movimento',t.id,'causale',t.description,'riferimento',t.reference,'residuo', (public.dettaglio_pagamento_costo(f.company_cost_id)->>'residuo')::numeric));
 end loop;
 if somma<>-t.amount then raise exception 'Importi da verificare';end if;
 if p_anteprima is not null then
 if p_anteprima is distinct from viste then raise exception 'Anteprima superata';end if;
 perform public.riconcilia_movimento_su_documenti(t.id,parti,null);end if;
 return viste;
end $$;
revoke all on function public.estere_riparto_banca(uuid,jsonb) from public,anon;
grant execute on function public.estere_riparto_banca(uuid,jsonb) to authenticated;
create or replace function public.estere_bonifici_aperti(p_company uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_company is distinct from public.get_my_company_id() or p_company is distinct from 'd3000000-0000-4000-a000-000000000001'::uuid
 or not exists(select from public.companies where id=p_company and name='Demo Azienda 2 · Locale')
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 or not exists(select from public.estere_pilota where company_id=p_company and operatore=auth.uid()) then raise exception 'Demo non abilitata';end if;
 perform public.richiedi_riconciliazione_banca(p_company);
 return coalesce((select jsonb_agg(x) from
 (select t.id,t.reference,t.description,t.counterparty_name,-amount importo,t.booking_date from public.bank_transactions t
 where company_id=p_company and t.status='booked' and t.transaction_type='debit' and amount<0 and currency='EUR'
 and t.reconciliation_status is distinct from 'ignored' and nullif(trim(t.counterparty_name),'') is not null and coalesce(nullif(trim(t.reference),''),nullif(trim(t.description),'')) is not null
 and not exists(select from public.bank_reconciliations r where r.transaction_id=t.id and r.unmatched_at is null)
 and not exists(select from public.estere_fx_demo z where z.tx=t.id)
 order by t.booking_date desc,t.id limit 100)x),'[]'::jsonb);
end $$;
revoke all on function public.estere_bonifici_aperti(uuid) from public,anon;
grant execute on function public.estere_bonifici_aperti(uuid) to authenticated;
notify pgrst,'reload schema';
