create table bank_accounts(id uuid,company_id uuid,is_active boolean,iban text);
insert into bank_accounts select account_id,company_id,true,null from bank_transactions;
create table companies(id uuid,titolare_user_id uuid);
insert into companies select company_id,account_id from bank_transactions;
create table tesoreria_esiti(transaction_id uuid primary key,company_id uuid,scartato_at timestamptz,scartato_chiavi text[],calcolato_at timestamptz);
create table fatture_ricevute(id uuid,company_id uuid,fornitore_id uuid,numero_fattura text,cedente_ragione_sociale text,data_fattura date,pagata_il date,totale_documento numeric,netto_a_pagare numeric,stato text,tipo_documento text);
create table rate_fornitori(id uuid,company_id uuid,fattura_ricevuta_id uuid,stato text,importo numeric);
create table documenti_fiscali(id uuid,company_id uuid,totale_da_pagare numeric);
alter table invoices add column issue_date date default current_date;
create view documenti_fiscali_elenco_operativo as select id,company_id,invoice_number numero,issue_date data_emissione,
'{"ragione_sociale":"Alfa","partita_iva":"12345678901"}'::jsonb cliente_snapshot,total totale_da_pagare,paid_amount importo_pagato,0 stornato,
deleted_at,'emessa'::text stato,'fattura'::text tipo from invoices;
create table tesoreria_iban_verificati(company_id uuid,chiave_fiscale text,iban text,confermato_at timestamptz,revocato_at timestamptz);
create table fornitori_iban_storico(company_id uuid,fornitore_id uuid,iban text,confermato boolean,confermato_at timestamptz);
create function public.partner_tax_key(text) returns text language sql as 'select $1';
create function public.azienda_collegamento_automatico(uuid) returns boolean language sql as 'select true';
create table private.bank_imported_allocations(reconciliation_id uuid primary key,company_id uuid,invoice_id uuid,amount numeric,reversed_at timestamptz);
alter table prima_nota_entries add column company_id uuid,add column id uuid,add column movimento_id uuid,add column invoice_id uuid,add column scadenza_id uuid;
alter table bank_reconciliations add column prima_nota_id uuid,add column movimento_id uuid;
alter table bank_reconciliations add column payment_source jsonb, add column prove jsonb, add column regola text;
truncate invoice_payments,bank_reconciliations;
update invoices set paid_amount=0,status='issued',payment_date=null;
create table private.bank_reconciliation_batches(id uuid,company_id uuid,user_id uuid,payload jsonb,result jsonb);
create function private.bank_movimento_links(uuid,uuid) returns jsonb language sql as $$select '{"remaining":732,"revision":0}'::jsonb$$;
create function private.fatture_ricevute_calcola_saldi(uuid,uuid,uuid) returns table(residuo numeric)
language sql as $$select coalesce(netto_a_pagare,totale_documento) from public.fatture_ricevute where id=$3 and company_id=$1$$;
alter table public.fatture_ricevute add column company_cost_id uuid, add column pagamento_segnato_da uuid, add column pagamento_segnato_at timestamptz;
alter table public.rate_fornitori add column company_cost_id uuid,add column numero int,add column pagata_il date,add column stato_cambiato_il timestamptz;
alter table public.scadenze add column cost_id uuid,add column direction text,add column status text,add column is_previsionale boolean;
create table public.company_costs(id uuid,company_id uuid,is_paid boolean,paid_date date,updated_at timestamptz,annullato_il date);
create function public.e_nota_credito_ricevuta(text) returns boolean language sql as $$select $1='TD04'$$;
create function public.e_autofattura_ricevuta(text) returns boolean language sql as $$select $1='TD17'$$;
create function private.fornitore_residuo_rata(public.rate_fornitori) returns numeric language sql as $$select $1.importo$$;

create table tesoreria_paganti_autorizzati(company_id uuid,revocato_at timestamptz,created_at timestamptz,prova text,soggetto_nome text,pagante_nome text,pagante_iban text);
