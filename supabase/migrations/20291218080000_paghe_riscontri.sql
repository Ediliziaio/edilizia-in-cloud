-- Lettura dei vincoli. Nessun movimento o contesto modificato.
create or replace function public.paghe_riscontri(p_company uuid,p_anno int,p_mese int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date:=make_date(p_anno,p_mese,1); esito jsonb;
begin
 if auth.uid() is null or public.e_amministratore_di(p_company) is not true
 or public.contabilita_puo_scrivere(p_company) is not true or d is null
 or p_anno not between 2000 and 2200 then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.bank_operativa_access(p_company,false);
 with paghe as (
 select id,scadenza_id from public.hr_cedolini where company_id=p_company and anno=p_anno and mese=p_mese and stato in ('emesso','pagato')
 ), mov as (
 select id from public.bank_transactions where company_id=p_company and booking_date>=d and booking_date<d+interval '3 months'
 and amount<0 and status='booked' and currency='EUR' and reconciliation_status='pending'
 ), usati as (
 select m.id from mov m join public.bank_transaction_contexts c on c.transaction_id=m.id and c.company_id=p_company and c.removed_at is null
 union select m.id from mov m join public.prima_nota_entries e on e.bank_transaction_id=m.id and e.company_id=p_company
 union select m.id from mov m join public.bank_transactions b on b.id=m.id where b.cassa_voce_id is not null or b.proposta_rifiutata_at is not null
 ), collegati as (
 select h.id from paghe h join public.bank_transaction_contexts c on c.target_id=h.id and c.kind='cedolino' and c.company_id=p_company and c.removed_at is null
 union select h.id from paghe h join public.prima_nota_entries e on (e.cedolino_id=h.id or e.scadenza_id=h.scadenza_id) and e.company_id=p_company
 union select h.id from paghe h join public.scadenze s on s.id=h.scadenza_id and s.company_id=p_company where s.paid_amount>0 or s.status='pagata'
 union select h.id from paghe h join public.bank_transactions b on b.linked_scadenza_id=h.scadenza_id and b.company_id=p_company
 )
 select jsonb_build_object('occupati',array(select id from usati),'gestiti',array(select id from collegati)) into esito;
 return esito;
end $$;
revoke all on function public.paghe_riscontri(uuid,int,int) from public,anon;
grant execute on function public.paghe_riscontri(uuid,int,int) to authenticated;
