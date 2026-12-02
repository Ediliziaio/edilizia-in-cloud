/** Synthetic local-only records. Production SQL functions run under actual PostgreSQL RLS;
 * company/permission providers are simulated, not a reconstruction of Supabase Auth. */
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(`supabase/migrations/${name}`,'utf8');
export const migration='20290801090003_preventivi_progressivi_copie_atomiche.sql';
export const ids={company:'a1000000-0000-4000-a000-000000000001',other:'a1000000-0000-4000-a000-000000000002',user:'a1000000-0000-4000-a000-000000000003',user2:'a1000000-0000-4000-a000-000000000004',source:'a1000000-0000-4000-a000-000000000005',row:'a1000000-0000-4000-a000-000000000006',row2:'a1000000-0000-4000-a000-000000000007',request:'a1000000-0000-4000-a000-000000000008'};
export const prefixes=['rst','bgn','tet','clm','ele','idr','pav','pis'];
export async function identity(db,{user=ids.user,company=ids.company,edit=true,cost=true,view=true}={}){
 await db.query(`select set_config('qa.user',$1,false),set_config('qa.company',$2,false),set_config('qa.edit',$3,false),set_config('qa.cost',$4,false),set_config('qa.view',$5,false)`,[user,company,String(edit),String(cost),String(view)]);
 await db.exec('set role authenticated');
}
function columnsFromTypes(table){
 const types=readFileSync('src/integrations/supabase/types.ts','utf8');
 const start=types.indexOf(`      ${table}: {\n        Row: {`);
 if(start<0){
  if(table==='sr_manodopera_progetto')return read('20260511240000_sr_manodopera_progetto.sql').split('CREATE TABLE IF NOT EXISTS public.sr_manodopera_progetto (')[1].split(');')[0].replace(/--[^\n]*/g,'').replace(/REFERENCES [\w.]+\([^)]*\) ON DELETE (?:CASCADE|SET NULL)/gi,'');
  throw Error(`Missing generated schema ${table}`);
 }
 const block=types.slice(start,types.indexOf('        Insert:',start));
 return [...block.matchAll(/^ {10}(\w+): (.+)$/gm)].map(([,name,ts])=>{
  const type=ts.includes('Json')?'jsonb':ts.includes('number')?'numeric':ts.includes('boolean')?'boolean':name==='id'||name.endsWith('_id')||name.endsWith('_by')?'uuid':name.endsWith('_at')?'timestamptz':'text';
  return `"${name}" ${type}${name==='id'?' primary key default gen_random_uuid()':name==='created_by'?' default auth.uid()':name==='created_at'||name==='updated_at'?' default now()':''}`;
 }).join(',');
}
export async function setup(db){
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('qa.user',true),'')::uuid$$;
 create function public.utente_bloccato()returns boolean language sql stable as $$select coalesce(current_setting('qa.blocked',true),'false')='true'$$;
 create function public.utente_e_cliente_esterno()returns boolean language sql stable as $$select false$$;
 create function public.utente_sola_lettura(uuid)returns boolean language sql stable as $$select false$$;
 create function public.user_can_access_company(uuid)returns boolean language sql stable as $$select $1::text=current_setting('qa.company',true)$$;
 create function public.has_permission_for_company(uuid,text,uuid)returns boolean language sql stable as $$select public.user_can_access_company($3)and case when $2 in('can_view_costs','can_view_margins')then current_setting('qa.cost',true)='true'else current_setting('qa.edit',true)='true'end$$;
 create function public.resolve_company_feature(uuid,text)returns table(is_enabled boolean,access_level text)language sql stable as $$select true,'enabled'::text$$;
 create table auth.users(id uuid primary key);insert into auth.users values('${ids.user}'),('${ids.user2}');
 create table public.companies(id uuid primary key);insert into public.companies values('${ids.company}'),('${ids.other}');
 create sequence public.qa_quote_number;create function public.generate_quote_number(uuid)returns text language sql as $$select 'QA-'||nextval('public.qa_quote_number')$$;
 create function public.genera_codice_progetto(uuid,text)returns text language sql as $$select 'QA-'||nextval('public.qa_quote_number')$$;
 create function public.fv_genera_numero_progetto(uuid)returns text language sql as $$select 'QA-'||nextval('public.qa_quote_number')$$;
 grant usage on schema public,auth,private to authenticated;grant usage,select on sequence public.qa_quote_number to authenticated;
 grant select on public.companies to authenticated;`);
 const tables=['supplier_rfqs','supplier_rfq_suppliers','supplier_rfq_items','supplier_rfq_quotes','quotes','quote_items','computo_preventivo_drafts','computo_voci_estratte','quote_pdf_materials','quote_pdf_attachments',...prefixes.flatMap(p=>[p+'_progetti',p+'_computo_voci',p+'_listino_voci',p+'_listino_capitoli']),
 'fv_progetti','fv_componenti_progetto','fv_manodopera_progetto','fv_servizi_progetto','fv_pannelli_layout','fv_calcolo_finanziario','sr_progetti','sr_serramenti_progetto','sr_accessori_progetto','sr_manodopera_progetto','sr_servizi_progetto','sr_calcolo_risparmio'];
 for(const table of tables){
  let cols;
  if(table==='computo_preventivo_drafts'){const sql=read('20261028065953_computo_preventivi_demo2_cloud.sql');cols=sql.slice(sql.indexOf('(')+1,sql.indexOf(');')).replace(/constraint computo_demo2_only check[^\n]+/,'check(true)');}
  else cols=columnsFromTypes(table);
  await db.exec(`create table public.${table}(${cols});grant select,insert,update,delete on public.${table} to authenticated;alter table public.${table} enable row level security;`);
  if(cols.includes('company_id'))await db.exec(`create policy fixture_read on public.${table} for select to authenticated using(public.user_can_access_company(company_id)and current_setting('qa.view',true)='true');
   create policy fixture_insert on public.${table} for insert to authenticated with check(public.user_can_access_company(company_id)and current_setting('qa.edit',true)='true');
   create policy fixture_update on public.${table} for update to authenticated using(public.user_can_access_company(company_id)and current_setting('qa.edit',true)='true')with check(public.user_can_access_company(company_id)and current_setting('qa.edit',true)='true');
   create policy fixture_delete on public.${table} for delete to authenticated using(public.user_can_access_company(company_id)and current_setting('qa.edit',true)='true');`);
  else await db.exec(`create policy fixture_child on public.${table} to authenticated using(current_setting('qa.view',true)='true')with check(current_setting('qa.edit',true)='true');`);
 }
 await db.exec(`create table public.preventivo_analisi_costi(company_id uuid,tipo text check(tipo in('computo','preventivo')),documento_id uuid,revisione text default '',versione integer default 1,dati jsonb,fotografia jsonb,primary key(company_id,tipo,documento_id,revisione));
 alter table public.preventivo_analisi_costi enable row level security;grant select,insert on public.preventivo_analisi_costi to authenticated;grant update(dati,versione)on public.preventivo_analisi_costi to authenticated;
 create function public.puo_leggere_analisi_preventivo(uuid,text,uuid)returns boolean language sql stable as $$select public.user_can_access_company($1)and current_setting('qa.cost',true)='true'$$;
 create policy preventivo_analisi_lettura on public.preventivo_analisi_costi for select to authenticated using(public.puo_leggere_analisi_preventivo(company_id,tipo,documento_id));
 create table public.computo_preventivo_costi(company_id uuid,draft_id uuid,costi jsonb,primary key(company_id,draft_id));alter table public.computo_preventivo_costi enable row level security;
 grant select,insert,update on public.computo_preventivo_costi to authenticated;create policy fixture_cost on public.computo_preventivo_costi to authenticated using(public.user_can_access_company(company_id)and current_setting('qa.cost',true)='true')with check(public.user_can_access_company(company_id)and current_setting('qa.cost',true)='true');`);
 const draftBase=read('20261028065953_computo_preventivi_demo2_cloud.sql');const guardEnd='for each row execute function public.computo_draft_revision_guard();';
 await db.exec(draftBase.slice(draftBase.indexOf('create function public.computo_draft_revision_guard'),draftBase.indexOf(guardEnd)+guardEnd.length));
 await db.exec(read('20281030120000_computo_totale_in_elenco.sql'));
 await db.exec(read('20281005200000_sr_progetti_autocode_vede_tutti_i_preventivi.sql'));await db.exec('create trigger fixture_sr_code before insert on public.sr_progetti for each row execute function public.sr_progetti_autocode()');
 await db.exec(read('20281105370000_preventivo_tiene_il_legame_col_computo.sql'));
 const analysis=read('20290507120200_preventivo_analisi_costi.sql');const start=analysis.indexOf('do $$');await db.exec(analysis.slice(start,analysis.indexOf('$$;',start)+4));
 await db.exec(read('20281025140000_computo_salva_atomico.sql'));
 for(const block of read(migration).split(/(?<=\$\$;)/)){if(block.trim())await db.exec(block); }
 await identity(db);
 await seed(db);
}
export async function seed(db){
 const stato={version:1,quantita:{stato:'attesa_misura'},materiale:{stato:'da_definire'},vendita:{stato:'confermato'},trattamento:'normale',partecipazione:'inclusa',basePrezzo:'misura'};
 await db.query(`insert into public.quotes(id,company_id,title,status,quote_number,created_by,signature_token,contratto_firmato,custom_field_values)values($1,$2,'Synthetic quote','accettata','OLD', $3,'signed','{}','{"prova_firma":{"name":"Synthetic"},"safe":{"v":1}}')`,[ids.source,ids.company,ids.user]);
 await db.query(`insert into public.quote_items(id,quote_id,company_id,item_type,name,quantity,unit_price,analisi_riga_id,progressione_dati)values($1,$2,$3,'product','Synthetic row',null,10,$1,$4)`,[ids.row,ids.source,ids.company,stato]);
 for(const p of prefixes){
  await db.query(`insert into public.${p}_progetti(id,company_id,code,stato,created_by)values($1,$2,'OLD','bozza',$3)`,[ids.source,ids.company,ids.user]);
  await db.query(`insert into public.${p}_computo_voci(id,company_id,progetto_id,descrizione,quantita,prezzo_unitario,analisi_riga_id,progressione_dati)values($1,$2,$3,'Synthetic row',null,10,$1,$4)`,[ids.row,ids.company,ids.source,stato]);
 }
 await db.query(`insert into public.computo_preventivo_drafts(id,company_id,payload)values($1,$2,$3)`,[ids.source,ids.company,{versione:1,titolo:'Synthetic computo',numero:'OLD',allegati:[],voci:[{id:ids.row,descrizione:'Synthetic row',quantita:'',prezzo:'10',progressione:stato}],revisioni:[],prova_firma:{signed:true}}]);
}
export async function copy(db,{type='classico',request=ids.request,company=ids.company,source=ids.source,options={}}={}){
 return(await db.query('select public.duplica_preventivo_atomic($1,$2,$3,$4,$5::jsonb) result',[company,type,source,request,options])).rows[0].result;
}
