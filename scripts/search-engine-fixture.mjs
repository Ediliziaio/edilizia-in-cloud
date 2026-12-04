/** Local-only PostgreSQL laboratory. Never opens a network connection. */
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
export const COMPANY_A='00000000-0000-4000-8000-000000000001';
export const COMPANY_B='00000000-0000-4000-8000-000000000002';
export const USER_A='00000000-0000-4000-8000-000000000011';
export const fixtureSchema=`
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user',true),'')::uuid $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table public.fatture_ricevute(id uuid primary key,company_id uuid not null,numero_fattura text,data_fattura date,cedente_ragione_sociale text,cedente_piva text,cedente_cf text,cedente_indirizzo text,cedente_cap text,cedente_comune text,cedente_provincia text,totale_documento numeric,imponibile_totale numeric,iva_totale numeric,stato text,tipo_documento text,righe jsonb,note text,note_interne text,rettifica_motivo text,xml_raw text,indice_corpo int default 0,purchase_order_id uuid,data_ricezione_sdi timestamptz,piano_pagamento jsonb);
create table public.documenti_fiscali(id uuid primary key,company_id uuid not null,numero text,data_emissione date,cliente_snapshot jsonb,totale_documento numeric,imponibile_totale numeric,iva_totale numeric,stato text,tipo text default 'fattura',righe jsonb,note_documento text,note_interne text,causale jsonb,riferimenti_ddt jsonb,riferimenti_ordine jsonb,riferimenti_pa jsonb,cup text,cig text,codice_commessa_convenzione text,ddt_fattura_id uuid,pagato_at timestamptz,data_scadenza date,deleted_at timestamptz);
create table public.invoices(id uuid primary key,company_id uuid not null,invoice_number text,issue_date date,client_company_name text,client_vat_number text,client_fiscal_code text,client_address text,client_city text,client_zip text,total numeric,subtotal numeric,tax_amount numeric,status text,document_type text default 'invoice',notes text,note_interne text,footer_text text,rif_fattura_numero text,payment_date date,due_date date,deleted_at timestamptz);
create table public.invoice_lines(id uuid primary key,invoice_id uuid references public.invoices on delete cascade,description text,product_code text,unit text,tax_nature text,unit_price numeric,quantity numeric,tax_rate numeric,line_net numeric,line_gross numeric,sort_order int);
create function public.fixture_can_read(company uuid) returns boolean language sql stable as $$ select company=nullif(current_setting('app.company',true),'')::uuid and current_setting('app.billing',true)='true' and auth.uid() is not null $$;
alter table public.fatture_ricevute enable row level security;
alter table public.documenti_fiscali enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
create policy fixture_read on public.fatture_ricevute for select to authenticated using(public.fixture_can_read(company_id));
create policy fixture_read on public.documenti_fiscali for select to authenticated using(public.fixture_can_read(company_id));
create policy fixture_read on public.invoices for select to authenticated using(public.fixture_can_read(company_id));
create policy fixture_read on public.invoice_lines for select to authenticated using(exists(select 1 from public.invoices i where i.id=invoice_id));
grant select on public.fatture_ricevute,public.documenti_fiscali,public.invoices,public.invoice_lines to authenticated;
create table public.fattura_allegati(id uuid primary key,company_id uuid not null,invoice_id uuid,documento_fiscale_id uuid,fattura_ricevuta_id uuid,file_name text,descrizione text,tipo text,storage_path text,created_at timestamptz default now());
create table public.document_analysis_results(id uuid primary key,company_id uuid not null,storage_bucket text,storage_path text,file_name text,raw_text text,structured_fields jsonb,related_entities jsonb,status text check(status in ('pending','processing','success','failed','review_required')),sha256_hash text,updated_at timestamptz default now(),created_at timestamptz default now());
create table public.ddt_ricezione(id uuid primary key,company_id uuid not null,numero_ddt text,data_ricezione date,note text,purchase_order_id uuid);
create table public.ddt_righe(id uuid primary key,company_id uuid not null,ddt_ricezione_id uuid references public.ddt_ricezione on delete cascade,posizione integer,codice_articolo text,descrizione text,unita_misura text,note text,testo_grezzo text,prezzo_unitario numeric);
create table public.fattura_ddt(id uuid primary key,company_id uuid not null,fattura_ricevuta_id uuid references public.fatture_ricevute on delete cascade,ddt_ricezione_id uuid references public.ddt_ricezione on delete cascade,numero_ddt text,data_ddt date,origine text);
create table public.purchase_orders(id uuid primary key,company_id uuid not null,oda_number text,notes text,supplier_reference text,status text);
create table public.purchase_order_items(id uuid primary key,company_id uuid not null,purchase_order_id uuid references public.purchase_orders on delete cascade,description text,sku text,unit_of_measure text,notes text,riferimento text,misure_testo text,colore text,sort_order integer,unit_price numeric,quantity numeric,vat_rate numeric);
create table public.fattura_ricevuta_ordini(id uuid primary key,company_id uuid not null,fattura_id uuid references public.fatture_ricevute on delete cascade,purchase_order_id uuid references public.purchase_orders on delete cascade,importo numeric);
create table public.rate_fornitori(id uuid primary key,company_id uuid not null,fattura_ricevuta_id uuid references public.fatture_ricevute on delete cascade,scadenza date,importo numeric,stato text,pagata_il date);
create table public.fixture_receipt_balances(id uuid primary key,company_id uuid,dovuto numeric,pagato numeric,residuo numeric,iva_split numeric,pagata_il date,data_saldo date,rate_pagate integer,rate_totali integer,stornata boolean,segnata_non_registrata numeric);
create table public.fixture_emitted_balances(id uuid,company_id uuid,origine text,elenco_residuo numeric,elenco_prossima_scadenza date,pagato_at timestamptz,elenco_incasso text,primary key(id,origine));
create function public.fixture_area(company uuid,area text) returns boolean language sql stable as $$ select public.fixture_can_read(company) and coalesce(nullif(current_setting('app.'||area,true),''),'true')='true' $$;
DO $policies$ declare t text;area text;begin
 foreach t in array array['fattura_allegati','document_analysis_results','ddt_ricezione','ddt_righe','fattura_ddt','purchase_orders','purchase_order_items','fattura_ricevuta_ordini','rate_fornitori','fixture_receipt_balances','fixture_emitted_balances'] loop
  area:=case t when 'fattura_allegati' then 'attachments' when 'document_analysis_results' then 'analysis' when 'fattura_ddt' then 'links' when 'fattura_ricevuta_ordini' then 'links' when 'ddt_ricezione' then 'ddt' when 'ddt_righe' then 'ddt' when 'purchase_orders' then 'purchasing' when 'purchase_order_items' then 'purchasing' else 'payments' end;
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy fixture_read on public.%I for select to authenticated using(public.fixture_area(company_id,%L))',t,area);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $policies$;
create function public.user_can_access_company(company uuid)returns boolean language sql stable as $$select public.fixture_can_read(company)$$;
create function public.user_can_read_accountant_company(company uuid)returns boolean language sql stable as $$select false$$;
create function public.utente_bloccato()returns boolean language sql stable as $$select false$$;
create function public.utente_e_cliente_esterno()returns boolean language sql stable as $$select false$$;
create function public.e_super_admin_dentro(company uuid)returns boolean language sql stable as $$select false$$;
create function public.has_permission_for_company(person uuid,permission text,company uuid)returns boolean language sql stable as $$select public.fixture_area(company,'payments')$$;
create function public.e_nota_credito_ricevuta(tipo text)returns boolean language sql immutable as $$select upper(coalesce(tipo,''))in('TD04','TD08','NOTA_CREDITO')$$;
create function public.e_autofattura_ricevuta(tipo text)returns boolean language sql immutable as $$select upper(coalesce(tipo,''))in('TD16','TD17','TD18','TD19','TD20','TD27')$$;
create view public.documenti_fiscali_elenco_operativo with(security_invoker=true) as select * from public.fixture_emitted_balances;
create function public.fatture_ricevute_saldi(p_company_id uuid,p_anno integer default null) returns table(id uuid,dovuto numeric,pagato numeric,residuo numeric,iva_split numeric,pagata_il date,data_saldo date,rate_pagate integer,rate_totali integer,stornata boolean,segnata_non_registrata numeric) language sql stable security invoker as $$ select b.id,b.dovuto,b.pagato,b.residuo,b.iva_split,b.pagata_il,b.data_saldo,b.rate_pagate,b.rate_totali,b.stornata,b.segnata_non_registrata from public.fixture_receipt_balances b join public.fatture_ricevute f on f.id=b.id and f.company_id=b.company_id where b.company_id=p_company_id and (p_anno is null or extract(year from f.data_fattura)=p_anno) $$;
grant select on public.documenti_fiscali_elenco_operativo to authenticated;
grant execute on function public.fatture_ricevute_saldi(uuid,integer) to authenticated;

`;
export async function createSearchDatabase({demoFixture,performancePatch=process.env.SEARCH_TEST_IDS==='1',partialSearch=process.env.SEARCH_TEST_PARTIAL==='1'}={}) {
 const db=new PGlite();
 try {
  await db.exec(fixtureSchema);
  await db.exec(await readFile(new URL('../supabase/search-engine/engine.sql',import.meta.url),'utf8'));
  if(performancePatch)await db.exec(await readFile(new URL('../supabase/search-engine/ids-performance.sql',import.meta.url),'utf8'));
  if(partialSearch)await db.exec(await readFile(new URL('../supabase/migrations/20290802100000_fatture_ricerca_parziale.sql',import.meta.url),'utf8'));
  if(demoFixture) {
   if(demoFixture===true) demoFixture=await(await import('./load-search-demo.mjs')).loadSearchDemo();
   const mapping={ricevute:'fatture_ricevute',emesse:'documenti_fiscali',importate:'invoices',righe_importate:'invoice_lines',oda:'purchase_orders',righe_oda:'purchase_order_items',ddt:'ddt_ricezione',righe_ddt:'ddt_righe',link_ddt:'fattura_ddt',link_oda:'fattura_ricevuta_ordini',allegati:'fattura_allegati',analisi:'document_analysis_results',rate_fornitori:'rate_fornitori',saldi_ricevute:'fixture_receipt_balances',emesse_operative:'fixture_emitted_balances'};
   for(const [key,table] of Object.entries(mapping)) {
    const columns=(await db.query('select column_name from information_schema.columns where table_schema=$1 and table_name=$2 order by ordinal_position',['public',table])).rows.map(r=>r.column_name);
    for(let row of demoFixture[key]??[]) {
     if(table==='fixture_receipt_balances'&&!row.company_id){const parent=(demoFixture.ricevute??[]).find(r=>r.id===row.id);if(parent)row={...row,company_id:parent.company_id};}
     const keys=columns.filter(k=>Object.hasOwn(row,k));
     await db.query(`insert into public.${table}(${keys.join(',')}) select ${keys.join(',')} from jsonb_populate_record(null::public.${table},$1::jsonb)`,[JSON.stringify(row)]);
    }
   }
  }
  return db;
 }catch(error){await db.close();throw error;}
}
export async function asSearchUser(db,company=COMPANY_A,{billing=true,user=USER_A}={}) {
 await db.exec('reset role');
 await db.query(`select set_config('app.company',$1,false),set_config('app.user',$2,false),set_config('app.billing',$3,false)`,[company,user,billing?'true':'false']);
 await db.exec('set role authenticated');
}
