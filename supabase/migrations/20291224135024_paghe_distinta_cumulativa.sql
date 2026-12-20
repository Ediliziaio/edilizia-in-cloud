-- Solo riferimenti di Tesoreria. Nessun aggiornamento dello scadenzario.
create or replace function public.paghe_collega_distinta(p_company uuid,p_anno int,p_mese int,p_tx uuid,p_quote jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  t public.bank_transactions; n int; vincoli jsonb; d date:=make_date(p_anno,p_mese,1);
begin
  if auth.uid() is null or public.utente_bloccato() is not false
    or public.e_amministratore_di(p_company) is not true
    or public.contabilita_puo_scrivere(p_company) is not true
    or private.commercial_rpc_restricted(p_company,array[p_company,p_tx]) is not false
    then raise exception 'Accesso negato' using errcode='42501'; end if;
  perform private.bank_operativa_access(p_company,true);
  n:=jsonb_array_length(p_quote);
  if n is null or n not between 2 and 250 or d is null then raise exception 'Distinta non valida';end if;
  select * into t from public.bank_transactions where company_id=p_company and id=p_tx
    and status='booked' and reconciliation_status='pending' and currency='EUR' and amount<0
    and booking_date>=d and booking_date<d+interval '3 months'
    and linked_scadenza_id is null and linked_invoice_id is null and linked_cost_id is null
    and linked_installment_id is null and reconciled_invoice_id is null and chiuso_senza_documento is null
    for update;
  if not found or exists(select from public.bank_reconciliations where transaction_id=p_tx and unmatched_at is null)
    then raise exception 'Movimento non disponibile';end if;
  perform h.id from public.hr_cedolini h join public.scadenze s on s.id=h.scadenza_id and s.company_id=h.company_id
    where h.company_id=p_company and h.id in (select x.id from jsonb_to_recordset(p_quote) x(id uuid))
    order by h.id for update of h,s;
  vincoli:=public.paghe_riscontri(p_company,p_anno,p_mese);
  if (vincoli->'occupati' ? p_tx::text) is not false or jsonb_typeof(vincoli->'gestiti') is distinct from 'array'
    or not exists(
      select 1 from jsonb_to_recordset(p_quote) x(id uuid,cent bigint,persona uuid)
      join public.hr_cedolini h on h.id=x.id and h.employee_id=x.persona and h.company_id=p_company
      join public.scadenze s on s.id=h.scadenza_id and s.company_id=p_company
      where h.anno=p_anno and h.mese=p_mese and h.stato='emesso' and h.netto>0 and h.netto*100=x.cent
        and s.status='da_pagare' and coalesce(s.paid_amount,0)=0 and s.amount=h.netto and s.due_date is not null
        and not (vincoli->'gestiti' ? h.id::text)
      having count(distinct h.id)=n and count(distinct s.id)=n and count(distinct h.employee_id)=n and sum(h.netto)=-t.amount
    ) then raise exception 'Distinta cambiata o già collegata. Aggiorna i controlli.';end if;
  insert into public.bank_transaction_contexts(company_id,transaction_id,kind,target_id,amount,note,created_by)
    select p_company,p_tx,'cedolino',x.id,x.cent/100.0,'Distinta stipendi '||to_char(d,'MM/YYYY'),auth.uid()
    from jsonb_to_recordset(p_quote) x(id uuid,cent bigint);
  update public.bank_transactions set operativita_revision=operativita_revision+1 where id=p_tx and company_id=p_company;
  return n;
end $$;
revoke all on function public.paghe_collega_distinta(uuid,int,int,uuid,jsonb) from public,anon;
grant execute on function public.paghe_collega_distinta(uuid,int,int,uuid,jsonb) to authenticated;
