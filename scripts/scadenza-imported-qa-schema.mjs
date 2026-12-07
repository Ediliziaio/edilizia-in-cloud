import{readFileSync}from 'node:fs';
import{installCommercialPaymentWrappers}from './scadenza-imported-qa-wrappers.mjs';
const C='10000000-0000-4000-a000-000000000001';
export async function prepareScheduleQa(a,{restrictedSixArg=false}={}){
await a.exec(readFileSync('src/test/fixtures/incassi-importati/schema.sql','utf8'));
await a.exec(readFileSync('src/test/fixtures/incassi-importati/fn-update-invoice-on-payment.sql','utf8'));
await a.exec(`create table public.scadenze(id uuid primary key,company_id uuid,invoice_id uuid,cost_id uuid,notes text,status text,direction text,amount numeric,paid_amount numeric,prima_nota_entry_id uuid,due_date date,rata_numero integer);
create table public.prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,invoice_id uuid,invoice_payment_id uuid,auto_source text,direction text,amount numeric,notes text,account_label text);
create function public.puo_gestire_scadenze(uuid)returns boolean language sql as $$select public.puo_incassare_fatture($1)$$;
alter table public.scadenze enable row level security;create policy source on public.scadenze to authenticated using(company_id='${C}')with check(company_id='${C}');grant select,update on public.scadenze to authenticated;
grant select on public.prima_nota_entries to authenticated;
create function private.schedule_test_pn()returns trigger language plpgsql security definer as $$begin if TG_OP='DELETE'then delete from public.prima_nota_entries where invoice_payment_id=old.id;return old;end if;insert into public.prima_nota_entries(company_id,invoice_id,invoice_payment_id,auto_source,direction,amount)values(new.company_id,new.invoice_id,new.id,'invoice_payment','entrata',new.amount);return new;end$$;
create trigger schedule_test_pn after insert or delete on public.invoice_payments for each row execute function private.schedule_test_pn();
create view public.scadenze_incassi_canonici with(security_invoker=true)as select s.id,s.company_id,s.invoice_id,s.amount,s.direction,s.due_date,s.rata_numero,
least(s.amount,greatest(0,(select coalesce(sum(amount),0)from public.invoice_payments p where p.invoice_id=s.invoice_id and p.company_id=s.company_id)-coalesce((select sum(amount)from public.scadenze p where p.invoice_id=s.invoice_id and p.rata_numero<s.rata_numero),0)))paid_amount,s.status from public.scadenze s;grant select on public.scadenze_incassi_canonici to authenticated;

`);
await a.exec(readFileSync('src/test/fixtures/incassi-importati/scadenza-originali.sql','utf8'));
await a.exec('revoke all on function public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid),public.annulla_incasso_scadenza_esegui(uuid)from public,anon,authenticated,service_role;grant execute on function public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)to authenticated,service_role');
const ids=await installCommercialPaymentWrappers(a);
await a.exec(readFileSync('supabase/migrations/20290811100000_incassi_importati_idempotenti.sql','utf8'));
await a.exec(readFileSync('supabase/migrations/20290811160000_banca_incassi_importati_budget_canonico.sql','utf8'));
await a.exec(`create function public.mark_scadenza_paid(p_scadenza_id uuid,p_amount numeric,p_payment_method text,p_payment_date date,p_notes text,p_account_label text)returns json language sql security invoker set search_path=''as $$
 select public.mark_scadenza_paid_con_richiesta(p_scadenza_id,p_amount,p_payment_method,p_payment_date,p_notes,p_account_label,gen_random_uuid())
$$;revoke all on function public.mark_scadenza_paid(uuid,numeric,text,date,text,text)from public,anon;grant execute on function public.mark_scadenza_paid(uuid,numeric,text,date,text,text)to authenticated,service_role;`);
if(restrictedSixArg)await a.exec('revoke execute on function public.mark_scadenza_paid(uuid,numeric,text,date,text,text)from authenticated');
await a.exec(readFileSync('supabase/migrations/20290811180000_scadenze_importate_incassi_canonici.sql','utf8'));

// Catalog ACL captured2026-12-04: authenticated has UPDATE on invoice_payments.
await a.exec('grant update on public.invoice_payments to authenticated');
return ids;
}
