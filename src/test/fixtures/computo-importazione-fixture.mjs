/** Solo QA sintetico: schemi computo e guardie dal repository, confine auth/RBAC simulato. */
import { readFileSync } from 'node:fs';
const read = name => readFileSync(`supabase/migrations/${name}`, 'utf8');
export const ids = { company:'d3000000-0000-4000-a000-000000000001', other:'d3000000-0000-4000-a000-000000000002',
 user:'d3000000-0000-4000-a000-000000000003', user2:'d3000000-0000-4000-a000-000000000004',
 order:'d3000000-0000-4000-a000-000000000005', otherOrder:'d3000000-0000-4000-a000-000000000006', request:'d3000000-0000-4000-a000-000000000007' };
export const row = (extra = {}) => ({ voce:{ ordine:0,numero_ordine:'1',codice_voce:'A1',codice_tariffa:'A1',codice_prezzario:'A1',
 descrizione_breve:'Intonaco sintetico',descrizione_estesa:null,unita_misura:'mq',quantita:10,prezzo_unitario_computo:20,importo_computo:200,
 capitolo_nome:'Murature',super_categoria:'Murature',categoria:null,sotto_categoria:null,is_sicurezza:false,is_detrazione:false,
 a_corpo:false,is_included:true,warnings:[],confidence:1,...extra },
 misure:[{ordine:0,descrizione:'Parete',parti_uguali:1,lunghezza:5,larghezza:2,altezza_peso:null,quantita:10,formula:null}] });
export const header = (extra = {}) => ({ titolo:'Computo sintetico',file_name:'computo.xlsx',file_type:'xlsx',file_size:100,
 storage_path:'',extraction_method:'xlsx_parse',totale_dichiarato:200,origine:'genera-materiali',file:[],
 provenienze:[{ordine:0,documento_ref:'computo.xlsx',posizione_ref:'1',provenienza_documentale:{foglio:'Computo',cella:'C2'}}],...extra });
export async function identity(db, user = ids.user, company = ids.company) {
 await db.query(`select set_config('qa.user',$1,false),set_config('qa.company',$2,false)`,[user,company]);
 await db.exec('set role authenticated');
}
export async function setup(db) {
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.user',true),'')::uuid$$;
 create function public.utente_bloccato() returns boolean language sql stable as $$select coalesce(current_setting('qa.blocked',true),'')='true'$$;
 create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$select coalesce(current_setting('qa.external',true),'')='true'$$;
 create function public.utente_sola_lettura(uuid) returns boolean language sql stable as $$select coalesce(current_setting('qa.readonly',true),'')='true'$$;
 create function public.user_can_access_company(uuid) returns boolean language sql stable as $$select $1::text=current_setting('qa.company',true)$$;
 create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql stable as $$select public.user_can_access_company($3) and coalesce(current_setting('qa.can_edit',true),'true')<>'false'$$;
 create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql stable as $$select true$$;
 create table auth.users(id uuid primary key);create table public.companies(id uuid primary key);
 create table public.profiles(id uuid primary key,company_id uuid);
 create table public.orders(id uuid primary key,company_id uuid,assigned_to uuid,destination_warehouse_id uuid);
 create table public.quotes(id uuid primary key);
 create table public.planimetrie(id uuid primary key,company_id uuid,order_id uuid,deleted_at timestamptz);
 create function public.azienda_ancora_esiste(uuid) returns boolean language sql stable as $$select exists(select 1 from public.companies where id=$1)$$;
 grant usage on schema public,private,auth to authenticated;
 grant select on public.companies,public.profiles,public.orders,public.planimetrie to authenticated;`);
 const initial=read('20260915000001_computo_metrico_ai.sql');
 await db.exec(initial.slice(initial.indexOf('CREATE TABLE public.computo_uploads'),initial.indexOf('-- 3. prezzari')));
 await db.exec(read('20281022231000_computo_di_commessa_misure_lavori_pubblici.sql'));
 await db.exec(read('20281023053000_computo_contrattuale_bloccato_e_varianti.sql'));
 const plans=read('20281030260000_planimetrie_base.sql');
 await db.exec(plans.slice(plans.indexOf('alter table public.computo_voci_misure add column'),plans.indexOf('create or replace function public.computo_misure_planimetria_stessa_azienda')));
 await db.exec(plans.slice(plans.indexOf('create or replace function public.computo_misure_planimetria_stessa_azienda'),plans.indexOf('for each row execute function public.computo_misure_planimetria_stessa_azienda();')+'for each row execute function public.computo_misure_planimetria_stessa_azienda();'.length));
 for(const name of ['computo_uploads','computo_voci_estratte']) {
  await db.exec(`alter table public.${name} enable row level security; grant select,insert,update,delete on public.${name} to authenticated;
   create policy qa_scope on public.${name} to authenticated using(company_id in(select company_id from public.profiles where id=auth.uid()))
    with check(company_id in(select company_id from public.profiles where id=auth.uid()));`);
 }
 await db.exec(`insert into public.companies values('${ids.company}'),('${ids.other}');
 insert into auth.users values('${ids.user}'),('${ids.user2}');insert into public.profiles values('${ids.user}','${ids.company}'),('${ids.user2}','${ids.company}');
 insert into public.orders(id,company_id) values('${ids.order}','${ids.company}'),('${ids.otherOrder}','${ids.other}');`);
 await db.exec(readFileSync('docs/sql-proposte/computo-importazione-atomica.sql','utf8'));
 await identity(db);
}
export async function save(db, options = {}) {
 const { request=ids.request, company=ids.company, order=ids.order, rows=[row()], testata=header(), old=null, version=null }=options;
 const r=await db.query('select public.computo_importa_commessa_atomico($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7) r',
 [order,company,request,JSON.stringify(testata),JSON.stringify(rows),old,version]);
 return r.rows[0].r;
}
