-- Read-only evidence. Never create a reconciliation from an amount alone.
create or replace function public.tesoreria_riscontri(p_company uuid,p_tx uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 t public.bank_transactions%rowtype;
 n text; prev int:=0; paghe int; spese int; ritorni int:=0; simili int;
begin
 perform private.bank_operativa_access(p_company,true);
 select * into t from public.bank_transactions where company_id=p_company and id=p_tx and status='booked';
 if not found or t.chiuso_senza_documento is not null or t.reconciliation_status='reconciled' then return '{}'::jsonb; end if;
 n:=private.tes_natura_causale(private.tes_norm(concat_ws(' ',t.description,t.reference,t.creditor_name)),
  t.transaction_type='credit',t.creditor_iban,t.creditor_name,t.description)->>'natura';
 if n='stipendi' and t.currency='EUR' and (public.e_amministratore_di(p_company) or public.is_super_admin(auth.uid())) then
  select count(*) into paghe from public.hr_cedolini h join public.employees e on e.company_id=h.company_id and e.id=h.employee_id
   where h.company_id=p_company and h.netto=abs(t.amount) and h.netto>0
   and h.anno*12+h.mese between extract(year from t.booking_date)*12+extract(month from t.booking_date)-1 and extract(year from t.booking_date)*12+extract(month from t.booking_date)
   and private.tes_norm(t.creditor_name) in (private.tes_norm(e.first_name||' '||e.last_name),private.tes_norm(e.last_name||' '||e.first_name))
   and length(trim(t.creditor_name))>2;
 elsif n='spesa_carta' and (public.e_amministratore_di(p_company) or public.is_super_admin(auth.uid())) then
  select count(*) into spese from public.expense_report_items i
   where i.company_id=p_company and i.currency=t.currency and i.amount=abs(t.amount)
   and i.expense_date between t.booking_date-3 and t.booking_date
   and (i.bank_transaction_id is null or i.bank_transaction_id=t.id);
 elsif n in ('spesa_bancaria','addebito_diretto') then
  select count(distinct x.booking_date) into prev from public.bank_transactions x
   where x.company_id=p_company and x.account_id=t.account_id and x.status='booked'
   and x.reconciliation_status='reconciled' and x.currency=t.currency and x.amount=t.amount
   and x.booking_date between t.booking_date-365 and t.booking_date-1
   and ((n='spesa_bancaria' and x.category='Bancario' and x.description=t.description)
    or (n='addebito_diretto' and length(trim(t.creditor_iban))>=15 and x.creditor_iban=t.creditor_iban
       and private.tes_norm(x.description)~'\msdd\M'));
  if n='addebito_diretto' and coalesce(length(trim(t.creditor_iban)),0)<15 then
   select count(distinct x.booking_date) into simili from public.bank_transactions x
    where x.company_id=p_company and x.account_id=t.account_id and x.status='booked'
     and x.currency=t.currency and x.transaction_type='debit' and x.booking_date between t.booking_date-365 and t.booking_date-1
     and regexp_replace(private.tes_norm(x.description),'[0-9]+',' ','g')=regexp_replace(private.tes_norm(t.description),'[0-9]+',' ','g');
  end if;
 elsif n='anticipo_fatture' and coalesce(length(trim(t.reference)),0)<6 then
  select count(*) into simili from public.bank_transactions x where x.company_id=p_company and x.id<>t.id
    and x.amount=-t.amount and x.currency=t.currency and x.status='booked'
    and x.transaction_type<>t.transaction_type and abs(x.booking_date-t.booking_date)<=180;
 elsif n='anticipo_fatture' then
  select count(*) into ritorni from public.bank_transactions x where x.company_id=p_company and x.id<>t.id
    and x.reference=t.reference and x.currency=t.currency and x.status='booked'
    and x.transaction_type<>t.transaction_type and abs(x.booking_date-t.booking_date)<=180;
 end if;
 return jsonb_strip_nulls(jsonb_build_object('natura',n,'precedenti',prev,'cedolini',paghe,'spese',spese,'opposti',ritorni,'simili',simili));
end $$;
revoke all on function public.tesoreria_riscontri(uuid,uuid) from public,anon;
grant execute on function public.tesoreria_riscontri(uuid,uuid) to authenticated;
