-- Synthetic payment schema, based on pagamentoCostoPermessiDatabase; no company data.

    create schema auth; create schema private;
    create role authenticated; create role anon; create role service_role;
    create type public.app_role as enum ('super_admin');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.persona',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select '{"role":"authenticated"}'::jsonb$$;
    create function public.user_can_access_company(uuid) returns boolean language sql as $$select $1='a0000000-0000-4000-a000-000000000001'$$;
    create function public.e_amministratore_di(uuid) returns boolean language sql as $$select $1='a0000000-0000-4000-a000-000000000001' and current_setting('test.admin',true)='yes'$$;
    create function public.has_role(uuid,public.app_role) returns boolean language sql as $$select false$$;
    create function public.utente_bloccato() returns boolean language sql as $$select current_setting('test.blocked',true)='yes'$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('test.readonly',true)='yes'$$;
    create function public.puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select $2='a0000000-0000-4000-a000-000000000001' and (current_setting('test.costs',true)='yes' or current_setting('test.purchasing',true)='yes')$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function public.get_my_company_id() returns uuid language sql as $$select 'a0000000-0000-4000-a000-000000000001'::uuid$$;
    create function public.puo_vedere_documenti_fornitore() returns boolean language sql as $$select current_setting('test.costs',true)='yes' or current_setting('test.purchasing',true)='yes'$$;
    create function public.e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
    create function public.user_can_write_accountant_company(uuid) returns boolean language sql as $$select false$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='a0000000-0000-4000-a000-000000000001' and (current_setting('test.manage',true)='yes' or current_setting('test.admin',true)='yes')$$;
    create function public.contabilita_puo_leggere(uuid) returns boolean language sql as $$select $1='a0000000-0000-4000-a000-000000000001' and (current_setting('test.ledger',true)='yes' or current_setting('test.admin',true)='yes')$$;
    create function public.costo_stornato_da_note(uuid) returns numeric language sql as $$select 0::numeric$$;
    create function public.anticipi_compensati_costo(uuid,uuid,date) returns numeric language sql as $$select 0::numeric$$;
    create function public.anticipi_compensazioni_costo(uuid,uuid,date) returns table(data date) language sql as $$select null::date where false$$;
    create function public.anticipo_costo_ha_storico(uuid,uuid) returns boolean language sql as $$select false$$;
    create table public.companies(id uuid primary key);
    insert into public.companies values ('a0000000-0000-4000-a000-000000000001'), ('b0000000-0000-4000-a000-000000000001');
    create table public.company_costs(id uuid primary key,company_id uuid,name text,amount numeric,vat_rate numeric,is_paid boolean default false,paid_date date,annullato_il timestamptz,due_date date,updated_at timestamptz,order_id uuid,supplier_id uuid);
    create table public.prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,cost_id uuid,invoice_id uuid,is_auto boolean default false,auto_source text,direction text,amount numeric,
      entry_date date,updated_at timestamptz default '2026-11-27T10:00:00Z',bank_transaction_id uuid,documento_fiscale_id uuid,movimento_id uuid,unita_movimento_id uuid,sal_sub_id uuid,
      payment_request_id uuid,description text,scadenza_id uuid,reversal_of uuid references public.prima_nota_entries(id),category text,order_id uuid,supplier_id uuid,bank_account_id uuid,account_label text,payment_method text,created_by uuid,conto_liquidita_id uuid,reference_number text,payment_payload jsonb);
    create table public.scadenze(id uuid primary key,company_id uuid,cost_id uuid,direction text,amount numeric,paid_amount numeric,status text,due_date date,paid_date date,
      prima_nota_entry_id uuid references public.prima_nota_entries(id) on delete set null);
    create table public.fatture_ricevute(company_id uuid,company_cost_id uuid,tipo_documento text,totale_documento numeric,stato text,pagata_il date,pagamento_segnato_da uuid,pagamento_segnato_at timestamptz,id uuid primary key default gen_random_uuid());
    create table public.invoice_payments(company_id uuid,reference text);
    create table public.sal_sub_pagamenti(prima_nota_id uuid references public.prima_nota_entries(id));
    create table public.bank_reconciliations(prima_nota_id uuid,unmatched_at timestamptz,transaction_id uuid);
    create table public.bank_accounts(id uuid,company_id uuid,is_active boolean);
    create view public.bank_accounts_operativi as select * from public.bank_accounts where current_setting('test.banks',true)='yes';
    create table public.contabilita_conti(id uuid,company_id uuid,attivo boolean,movimentabile boolean,natura text);
    create table public.bank_transactions(id uuid,company_id uuid,transaction_type text,currency text,amount numeric,linked_invoice_id uuid,linked_installment_id uuid,linked_scadenza_id uuid,linked_cost_id uuid,reconciliation_status text,reconciled_at timestamptz);
    create table public.unita_movimenti(prima_nota_id uuid,storno_prima_nota_id uuid);
    create table public.rate_fornitori(id uuid primary key,company_id uuid,company_cost_id uuid,stato text,importo numeric,pagata_il date,scadenza date,updated_at timestamptz default '2026-11-27T10:00:00Z');
    create table private.saldi_rapidi_fatture_ricevute(id uuid,company_id uuid,movimento_id uuid,fattura_id uuid,costo_id uuid,annullato_at timestamptz,segnato_at timestamptz,
      importo_movimento numeric,data_saldo date,rate jsonb default '[]',scadenze_precedenti jsonb default '[]',annullato_da uuid);
    grant usage on schema auth,public,private to authenticated;
    grant select,insert,update,delete on all tables in schema public to authenticated;
    alter table public.prima_nota_entries enable row level security;
    create policy lettura on public.prima_nota_entries for select to authenticated using(company_id='a0000000-0000-4000-a000-000000000001' and (current_setting('test.admin',true)='yes' or current_setting('test.ledger',true)='yes'));
    create policy inserimento on public.prima_nota_entries for insert to authenticated with check(company_id='a0000000-0000-4000-a000-000000000001' and (current_setting('test.admin',true)='yes' or current_setting('test.ledger',true)='yes'));
    create policy aggiornamento on public.prima_nota_entries for update to authenticated using(company_id='a0000000-0000-4000-a000-000000000001' and (current_setting('test.admin',true)='yes' or current_setting('test.ledger',true)='yes'));
    create policy eliminazione on public.prima_nota_entries for delete to authenticated using(company_id='a0000000-0000-4000-a000-000000000001' and current_setting('test.admin',true)='yes');

-- Synthetic dependencies only; permission switches belong to this isolated fixture.
alter table public.companies add column contabilita_generale_attiva boolean default false;
alter table public.prima_nota_entries add column created_at timestamptz default now();
alter table public.bank_reconciliations add column id uuid,add column company_id uuid,add column matched_amount numeric,add column payment_source jsonb,add column created_at timestamptz,add column fattura_ricevuta_id uuid,add column rata_fornitore_id uuid;
alter table public.bank_transactions add column booking_date date,add column description text,add column account_id uuid;
alter table public.bank_accounts add column display_name text;
alter table public.rate_fornitori add column fattura_ricevuta_id uuid,add column numero integer;
create function public.user_can_read_accountant_company(uuid) returns boolean language sql as $$select false$$;
create function public.contabilita_puo_scrivere(uuid) returns boolean language sql as $$select false$$;
create function public.pagamento_costo_annullabile(public.prima_nota_entries) returns text language sql as $$select null::text$$;
create function private.tes_nome_conto(uuid,uuid) returns text language sql as $$select null::text$$;
create function private.fatture_ricevute_calcola_saldi(uuid,uuid,uuid) returns table(dovuto numeric,pagato numeric,residuo numeric) language sql as $$select null::numeric,null::numeric,null::numeric where false$$;
create function private.fornitore_residuo_rata(public.rate_fornitori) returns numeric language sql as $$select 0::numeric$$;
create table public.marketing_contacts(id uuid,company_id uuid);
create table public.marketing_opportunities(id uuid,company_id uuid);
create table public.marketing_calendars(id uuid,company_id uuid,booking_settings jsonb);
create table public.appointments(id uuid,company_id uuid);
create table public.quotes(id uuid,company_id uuid);
create table public.orders(id uuid,company_id uuid);
create table public.commercial_resource_policies(company_id uuid);
create function private.commercial_verified_config_actor() returns uuid language sql as $$select auth.uid()$$;
create function private.commercial_member(uuid,uuid) returns boolean language sql as $$select $1 is not null and $2='a0000000-0000-4000-a000-000000000001'::uuid$$;
create function private.commercial_admin(uuid,uuid) returns boolean language sql as $$select private.commercial_member($1,$2) and current_setting('test.admin',true)='yes'$$;
-- Authenticated users deliberately cannot query the banking source directly.
revoke all on public.bank_reconciliations from authenticated;
