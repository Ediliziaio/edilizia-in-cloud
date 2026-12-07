create role anon;create role authenticated;create role service_role;create schema auth;create schema private;grant usage on schema auth,private to authenticated;
 create function auth.uid()returns uuid language sql as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create function public.user_can_access_company(uuid)returns boolean language sql as $$select $1='10000000-0000-4000-a000-000000000001'::uuid and auth.uid() is not null$$;
 create function public.puo_incassare_fatture(uuid)returns boolean language sql as $$select public.user_can_access_company($1) and current_setting('app.edit',true)<>'off'$$;
 create function public.utente_sola_lettura(uuid)returns boolean language sql as $$select current_setting('app.readonly',true)='on'$$;
 create table public.invoices(id uuid primary key,company_id uuid,total numeric,paid_amount numeric default 0,external_provider text default 'xml_import',document_type text default 'invoice',status text default 'issued',deleted_at timestamptz,credited_invoice_id uuid,payment_date date,updated_at timestamptz default now());
 create table public.invoice_payments(id uuid primary key default gen_random_uuid(),company_id uuid,invoice_id uuid,amount numeric,payment_date date,payment_method text,created_by uuid,reference text);
 create table public.prima_nota_test(payment_id uuid primary key,amount numeric);
 create function public.effetti_pagamento()returns trigger language plpgsql security definer as $$begin
  if TG_OP='INSERT' then insert into public.prima_nota_test values(new.id,new.amount);end if;
  if TG_OP='DELETE' then delete from public.prima_nota_test where payment_id=old.id;end if;
  return coalesce(new,old);end$$;
 create trigger ledger after insert or delete on public.invoice_payments for each row execute function public.effetti_pagamento();
 alter table public.invoices enable row level security;alter table public.invoice_payments enable row level security;
 create policy source on public.invoices to authenticated using(company_id='10000000-0000-4000-a000-000000000001'::uuid and id::text<>coalesce(nullif(current_setting('app.hidden',true),''),'none')) with check(company_id='10000000-0000-4000-a000-000000000001'::uuid);
 create policy payments on public.invoice_payments to authenticated using(company_id='10000000-0000-4000-a000-000000000001'::uuid) with check(company_id='10000000-0000-4000-a000-000000000001'::uuid and public.puo_incassare_fatture(company_id) and not public.utente_sola_lettura(company_id));
 grant select,update on public.invoices to authenticated;grant select,insert,delete on public.invoice_payments to authenticated;
 
 create function public.commercial_document_access(c uuid,t text,i uuid,a text)returns boolean language sql as $$select public.user_can_access_company(c) and i::text IS DISTINCT FROM nullif(current_setting('app.hidden',true),'')$$;

 create table public.bank_reconciliations(id uuid primary key,company_id uuid,invoice_id uuid,matched_amount numeric,unmatched_at timestamptz);
 create table private.bank_imported_allocations(reconciliation_id uuid primary key,company_id uuid,invoice_id uuid,amount numeric,reversed_at timestamptz);
