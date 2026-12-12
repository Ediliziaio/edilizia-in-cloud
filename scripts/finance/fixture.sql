-- Solo per database di test vuoto.
create role anon; create role authenticated; create schema private;
  create table company_costs(id uuid primary key,company_id uuid,is_paid boolean default false,paid_date date,amount numeric,annullato_il date);
  create table fatture_ricevute(id uuid primary key,company_id uuid,company_cost_id uuid,pagata_il date,pagamento_segnato_at timestamptz);
  create table rate_fornitori(id uuid primary key,company_id uuid,company_cost_id uuid,fattura_ricevuta_id uuid,numero int,importo numeric,scadenza date,stato text,pagata_il date);
  create table bank_transactions(id uuid primary key,booking_date date,company_id uuid);
  create table bank_reconciliations(company_id uuid,transaction_id uuid,rata_fornitore_id uuid,fattura_ricevuta_id uuid,matched_amount numeric,payment_source jsonb,unmatched_at date,prima_nota_id uuid);
  create table prima_nota_entries(company_id uuid,cost_id uuid,bank_transaction_id uuid,entry_date date,direction text,amount numeric,id uuid default gen_random_uuid());

  insert into company_costs values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
  insert into fatture_ricevute values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
  insert into rate_fornitori values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',1,12200,'2026-11-30','da_pagare');
  insert into bank_transactions select md5(i::text)::uuid,date '2026-11-01'+i,'00000000-0000-0000-0000-000000000001' from generate_series(1,4)i;
  create function versa(i int,v numeric,diretta boolean default true) returns void language sql as $$
    insert into bank_reconciliations select company_id,md5(i::text)::uuid,case when diretta then id end,fattura_ricevuta_id,v,'{"tipo":"quota_fornitore"}',null,null from rate_fornitori where numero=1 and id='00000000-0000-0000-0000-000000000001'$$;
alter table company_costs add supplier_id uuid;
alter table rate_fornitori add metodo text, add updated_at timestamptz;
alter table fatture_ricevute add numero_fattura text,add cedente_ragione_sociale text,add totale_documento numeric default 12200;
create table suppliers(id uuid,company_id uuid,name text);
-- Estratto di 20290504093000, quote autorizzate, nessuna rettifica
create function fornitore_quote_per_scadenze(p_company uuid) returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric) language sql set search_path=public as $$
select coalesce(r.company_cost_id,f.company_cost_id),b.rata_fornitore_id,sum(b.matched_amount),0::numeric
from bank_reconciliations b left join rate_fornitori r on r.id=b.rata_fornitore_id and r.company_id=p_company
left join fatture_ricevute f on f.id=b.fattura_ricevuta_id and f.company_id=p_company
where b.company_id=p_company and b.unmatched_at is null and b.payment_source->>'tipo'='quota_fornitore'
group by 1,2$$;

    create role service_role;
    create schema auth;
    create type app_role as enum('super_admin');
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function ai_is_service_role() returns boolean language sql as 'select false';
    create function user_can_read_accountant_company(uuid) returns boolean language sql as 'select false';
    create function has_role(uuid,app_role) returns boolean language sql as 'select false';
    create function get_my_company_id() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
    create function e_amministratore_di(uuid) returns boolean language sql as 'select true';
    create function has_permission(uuid,text) returns boolean language sql as 'select false';
create table bank_accounts(id uuid primary key);
alter table prima_nota_entries add invoice_id uuid, add documento_fiscale_id uuid, add supplier_id uuid;
alter table fatture_ricevute add fornitore_id uuid, add cedente_piva text, add cedente_cf text;
create table contabilita_scritture(company_id uuid,esercizio int,id uuid primary key,storno_di uuid,origine text,origine_id uuid);
create table invoice_payments(company_id uuid,id uuid,invoice_id uuid);
create table invoices(company_id uuid,id uuid,client_vat_number text,client_fiscal_code text,client_id uuid);
create table documenti_fiscali(company_id uuid,id uuid,cliente_snapshot jsonb);
alter table bank_reconciliations add id uuid default gen_random_uuid();
create table contabilita_conti(id uuid primary key,company_id uuid);
alter table contabilita_scritture add data_registrazione date default '2026-03-01';
create table contabilita_righe(company_id uuid,scrittura_id uuid,conto_id uuid,dare numeric,avere numeric);
create index on contabilita_righe(scrittura_id);
create table contabilita_esercizi(company_id uuid,anno int,chiuso_il date,stampato_fino_al date);
create table fiscalita_periodi(company_id uuid,mese date,stato text);
create function azienda_ancora_esiste(uuid) returns boolean language sql as 'select true';

create function puo_vedere_scadenze(uuid) returns boolean language sql as $$select $1=public.get_my_company_id()$$;
create table private.compensazioni_anticipi_fornitori(
  company_id uuid, costo_id uuid, scrittura_id uuid unique, data date, importo numeric(14,2), id uuid default gen_random_uuid()
);
-- Funzioni di lettura dalla migrazione 20290423106000.
CREATE OR REPLACE FUNCTION private.anticipi_compensazioni_al(p_company uuid,p_al date)
RETURNS SETOF private.compensazioni_anticipi_fornitori LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT a.* FROM private.compensazioni_anticipi_fornitori a
  WHERE a.company_id=$1 AND a.data<=$2 AND NOT EXISTS(
    SELECT 1 FROM public.contabilita_scritture s WHERE s.storno_di=a.scrittura_id AND s.company_id=$1 AND s.data_registrazione<=$2
  )
$$;

CREATE OR REPLACE FUNCTION public.anticipi_compensazioni_costo(p_company uuid,p_costo uuid,p_al date)
RETURNS TABLE(data date,importo numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT a.data,a.importo FROM private.anticipi_compensazioni_al($1,$3) a
   WHERE a.costo_id=$2 AND (public.ai_is_service_role() OR public.puo_vedere_scadenze($1))
$$;

CREATE OR REPLACE FUNCTION public.anticipi_compensati_costo(p_company uuid,p_costo uuid,p_al date)
RETURNS numeric LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT coalesce(sum(a.importo),0) FROM public.anticipi_compensazioni_costo($1,$2,$3) a
$$;
CREATE OR REPLACE FUNCTION public.previsionale_compensazioni_anticipi(p_company_id uuid,p_al date)
RETURNS TABLE(id uuid,cost_id uuid,entry_date date,amount numeric,direction text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT a.id,a.costo_id,a.data,a.importo,'uscita'::text FROM private.anticipi_compensazioni_al($1,$2) a
    WHERE public.ai_is_service_role() OR public.puo_vedere_scadenze($1)
$$;
