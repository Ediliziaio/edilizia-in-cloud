import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
export const company='a1000000-0000-4000-a000-000000000002',other='a1000000-0000-4000-a000-000000000003';
export const supplier='b1000000-0000-4000-a000-000000000001',supplier2='b1000000-0000-4000-a000-000000000002';
export const oda='c1000000-0000-4000-a000-000000000001',oda2='c1000000-0000-4000-a000-000000000002';
export const sent='d1000000-0000-4000-a000-000000000001';

export async function creaDatabaseConversazioniDemo2(){
 const db=new PGlite();

 await db.exec(`create role anon;create role authenticated;create table conversazioni(id uuid primary key default gen_random_uuid(),company_id uuid,entita_tipo text,entita_id uuid,stato text default 'aperta',assegnato_a uuid,last_read_at timestamptz,updated_at timestamptz, constraint conversazioni_tipo_chk check(entita_tipo in ('contatto','cliente')),unique(company_id,entita_tipo,entita_id));create table suppliers(id uuid primary key,company_id uuid,name text,email text,phone text,contact_email text,altri_referenti jsonb,email_ordini text);create table subappaltatori(id uuid,company_id uuid,ragione_sociale text,email text,telefono text,supplier_id uuid);create table purchase_orders(id uuid,company_id uuid,supplier_id uuid);create table supplier_rfqs(id uuid,company_id uuid);create table supplier_rfq_suppliers(rfq_id uuid,supplier_id uuid);create table email_outbox(id uuid primary key,company_id uuid,thread_id uuid,provider_message_id text,rfc_message_id text,procurement_context jsonb,status text,to_emails text[],subject text,body_text text,sent_at timestamptz,created_at timestamptz default now(),attachments jsonb,in_reply_to_id uuid);create table email_inbox(id uuid,company_id uuid,subject text,raw_text text,received_at timestamptz default now(),status text,thread_id uuid,from_email text,to_email text,in_reply_to text,is_personale boolean default false,is_trashed boolean default false,attachments jsonb);create table procurement_document_events(id uuid,company_id uuid,purchase_order_id uuid,rfq_id uuid,outbox_id uuid,kind text,payload jsonb,created_at timestamptz default now());
 create function public.conversazioni_puo_accedere(p_company_id uuid) returns boolean language sql stable as $$ select p_company_id=current_setting('test.company',true)::uuid and coalesce(nullif(current_setting('test.staff',true),''),'on')='on' $$;
 grant usage on schema public to authenticated;grant select on all tables in schema public to authenticated;
 `);
 for(const table of ['conversazioni','suppliers','subappaltatori','purchase_orders','supplier_rfqs','email_outbox','email_inbox','procurement_document_events'])await db.exec(`alter table ${table} enable row level security;create policy tenant on ${table} for select to authenticated using(company_id=current_setting('test.company')::uuid);`);
 await db.exec(`alter table supplier_rfq_suppliers enable row level security;create policy tenant on supplier_rfq_suppliers for select to authenticated using(exists(select 1 from supplier_rfqs r where r.id=rfq_id));`);
 await db.exec("grant insert,update on conversazioni to authenticated;create policy tenant_write on conversazioni for all to authenticated using(company_id=current_setting('test.company')::uuid) with check(company_id=current_setting('test.company')::uuid);");
 await db.exec(await readFile('supabase/migrations/20290812010000_conversazioni_fornitori_contesto.sql','utf8'));
 await db.query(`insert into suppliers(id,company_id,name,email,email_ordini) values($1,$2,'Serramenti DEMO','info@demo.invalid','ordini@demo.invalid'),($3,$2,'Idraulica DEMO',null,null),('b1000000-0000-4000-a000-000000000003',$4,'Segreto','segreto@other.invalid',null)`,[supplier,company,supplier2,other]);
 await db.query('insert into purchase_orders values($1,$2,$3),($4,$2,$3)',[oda,company,supplier,oda2]);
 await db.query(`insert into email_outbox(id,company_id,to_emails,subject,body_text,status,provider_message_id,procurement_context,sent_at) values($1,$2,array['ordini@demo.invalid'],'OdA A','Due finestre','sent','<test@demo.invalid>',$3,now())`,[sent,company,JSON.stringify({tipo:'oda',id:oda})]);
 await db.query(`insert into email_inbox(id,company_id,from_email,subject,raw_text,in_reply_to) values('e1000000-0000-4000-a000-000000000001',$1,'tecnico@demo.invalid','Risposta','Consegna martedì','<test@demo.invalid>')`,[company]);
 await db.exec(`set role authenticated;set test.company='${company}';`);
 return db;
}
