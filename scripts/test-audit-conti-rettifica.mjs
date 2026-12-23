/** Maintenance-only fixture; exact native journal/period/header/cost bodies.
 * The complete-history fixture separately exercises every real trigger and RLS. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';

const embedded=process.env.EIC_QA_PGLITE==='1';
const tables=JSON.parse(readFileSync('src/test/fixtures/contoGeneraleNative.json','utf8')).columns;
const before092=JSON.parse(readFileSync('src/test/fixtures/auditContiNative.json','utf8'));
// The journal command has two reviewed bodies: the fixture one and the one 20300115092000 installs, read from the migration itself.
const revision=readFileSync('supabase/migrations/20300115092000_contabilita_scritture_a_comando.sql','utf8');
const installed=name=>{const text=revision.match(new RegExp(`CREATE OR REPLACE FUNCTION ${name.replace('.','\\.')}\\([\\s\\S]*?\\$function\\$;`))?.[0];assert.ok(text,name);return{firma:name,definizione:text};};
const after092=[installed('private.contabilita_origine_comandata'),...before092.map(x=>x.firma==='public.contabilita_inserisci_scrittura'?installed(x.firma):x)];
const command=readFileSync('scripts/sql/audit-conti-rettifica-verificata.sql','utf8');
const prior=readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8');
const id=n=>`af131000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),FOREIGN=id(2),F=id(20),F2=id(21),COST=id(50),OLD=id(100),TARGET=id(101),SUPPLIER=id(102),VAT=id(103),FOREIGN_ACCOUNT=id(104);
const tag='AUDIT-CONTI-SYNTHETIC';let passed=0;
for(const native of[before092,after092]){
const pg=embedded?new(await import('@electric-sql/pglite')).PGlite():null;
const cluster=embedded?{connect:()=>pg,stop:()=>{}}:startQaCluster();
const db=cluster.connect();
const row=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
async function manifest(){return(await db.query(`select f.company_id,f.id,'30.03'::text target_code,$1::uuid target_id,$2::uuid old_core_id,'Verifica sintetica della classificazione documentata'::text reason,
md5(to_jsonb(f)::text)fattura_hash,md5(coalesce(to_jsonb(cc),'null'::jsonb)::text)costo_hash,s.id journal_id,
md5((to_jsonb(s)||jsonb_build_object('righe',(select jsonb_agg(to_jsonb(r)order by r.riga)from public.contabilita_righe r where r.scrittura_id=s.id)))::text)journal_hash,
(select md5(to_jsonb(c)::text)from public.contabilita_conti c where c.id=$1)target_hash
from public.fatture_ricevute f join public.contabilita_scritture s on s.company_id=f.company_id and s.origine_id=f.id and s.origine='fattura_ricevuta' and s.storno_di is null and not exists(select 1 from public.contabilita_scritture z where z.storno_di=s.id)
left join public.company_costs cc on cc.id=f.company_cost_id where f.id in($3,$4)order by f.id`,[TARGET,OLD,F,F2])).rows;}
async function repair(items){await db.exec('begin isolation level repeatable read');try{await db.query("select set_config('eic.audit_conti_manifest',$1,true),set_config('eic.audit_conti_tag',$2,true)",[JSON.stringify(items),tag]);await db.exec(command);await db.exec('commit');}catch(e){await db.exec('rollback');throw e;}}
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;create function auth.uid()returns uuid language sql stable as $$select null::uuid$$;create table public.companies(id uuid primary key,contabilita_generale_attiva boolean);`);
 for(const table of [...new Set(tables.map(c=>c.table))]){await db.exec(`create table public.${table}(${tables.filter(c=>c.table===table).map(c=>`"${c.name}" ${c.type}`).join(',')})`);}
 await db.exec(`alter table public.fatture_ricevute add column conto_generale_id uuid;
 alter table public.contabilita_scritture alter column id set default gen_random_uuid();alter table public.contabilita_scritture alter column a_mano set default false;
 alter table public.contabilita_righe alter column id set default gen_random_uuid();
 create unique index qa_journal_number on public.contabilita_scritture(company_id,esercizio,numero);
 create unique index qa_single_reversal on public.contabilita_scritture(storno_di)where storno_di is not null;
 create table public.fiscalita_periodi(company_id uuid,mese date,stato text);
 create table public.contabilita_escluse(company_id uuid,origine text,origine_id uuid);
 create table public.central_audit_log(id uuid default gen_random_uuid(),company_id uuid,table_name text,operation text,row_pk text,before_data jsonb,after_data jsonb,actor_user_id uuid,actor_role text,request_id text,notes text);
 create function public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)returns jsonb language sql as $$select null::jsonb$$;
 create function private.costo_saldo_native_read(public.company_costs)returns boolean language plpgsql as $$begin raise exception 'Unexpected user permission branch in maintenance-only test';end$$;`);
 for(const table of ['invoices','documenti_fiscali','invoice_payments','prima_nota_entries','bank_transactions','bank_reconciliations'])await db.exec(`create table public.${table}(id uuid,company_id uuid,amount numeric);insert into public.${table} values('${id(700)}','${C}',99),('${id(701)}','${FOREIGN}',88)`);
 for(const entry of native.filter(x=>x.firma!=='public.contabilita_immutabile'))await db.exec(entry.definizione);
 const bool=prior.match(/CREATE OR REPLACE FUNCTION private\.fattura_conto_generale_costo_protetto\([\s\S]*?END \$f\$;/)?.[0];assert.ok(bool);await db.exec(bool);
 await db.exec(`revoke all on function public.contabilita_inserisci_scrittura(uuid,date,text,text,text,date,jsonb,text,uuid,uuid)from public,anon,authenticated;
 create constraint trigger contabilita_quadratura after insert or update or delete on public.contabilita_righe deferrable initially deferred for each row execute function public.contabilita_controlla_quadratura();
 create trigger periodo before insert on public.contabilita_scritture for each row execute function public.contabilita_periodo_chiuso();
 create trigger proteggi_fattura before insert or update of conto_generale_id,categoria_ai,conto_costo_origine,company_id,company_cost_id on public.fatture_ricevute for each row execute function private.fattura_conto_generale_guard();
 create trigger proteggi_costo before update of category,company_id,id on public.company_costs for each row execute function private.fattura_conto_generale_costo_guard();
 insert into public.companies values('${C}',true),('${FOREIGN}',true);
 insert into public.contabilita_conti(id,company_id,codice,descrizione,natura,attivo,movimentabile)values
 ('${OLD}','${C}','30.01','Materiali','costo',true,true),('${TARGET}','${C}','30.03','Servizi','costo',true,true),
 ('${SUPPLIER}','${C}','13.04','Fornitori','passivo',true,true),('${VAT}','${C}','05.10','IVA acquisti','attivo',true,true),('${FOREIGN_ACCOUNT}','${FOREIGN}','30.03','Foreign','costo',true,true);
 insert into public.company_costs(id,company_id,amount,category,name)values('${COST}','${C}',100,'professionisti','Costo sintetico');
 insert into public.fatture_ricevute(id,company_id,company_cost_id,categoria_ai,conto_costo_origine,stato,conti_righe,imponibile_totale,iva_totale,totale_documento,data_fattura)
 values('${F}','${C}','${COST}','professionisti','manuale','contabilizzata','{}',100,22,122,'2026-03-01'),('${F2}','${C}',null,'professionisti','manuale','letta','{}',100,22,122,'2026-03-01');`);
 for(const f of [F,F2])await db.query("select public.contabilita_inserisci_scrittura($1,'2026-03-01','Fattura ricevuta','Originale','SYN-1','2026-03-01',$2::jsonb,'fattura_ricevuta',$3,null)",[C,JSON.stringify([{conto_id:OLD,dare:100,avere:0},{conto_id:VAT,dare:22,avere:0},{conto_id:SUPPLIER,dare:0,avere:122}]),f]);
 const items=await manifest();assert.equal(items.length,2);passed++;
 const before=await row("select md5(jsonb_agg(to_jsonb(s)order by id)::text)hash from public.contabilita_scritture s");
 await db.exec(`update public.fatture_ricevute set note='Changed after preview'where id='${F}'`);
 await assert.rejects(()=>repair(items),e=>e.code==='40001');passed++;
 await db.exec(`update public.fatture_ricevute set note=null where id='${F}'`);
 const current=await manifest();
 const wrong=structuredClone(current);wrong[0].target_id=FOREIGN_ACCOUNT;
 await assert.rejects(()=>repair(wrong),e=>e.code==='40001');passed++;
 await assert.rejects(()=>repair([current[0],current[0]]),e=>e.code==='22023');passed++;
 await db.exec(`insert into public.fatture_ricevute(id,company_id,company_cost_id,stato)values('${id(22)}','${C}','${COST}','letta')`);
 await assert.rejects(()=>repair(current),e=>e.code==='40001');passed++;
 await db.exec(`delete from public.fatture_ricevute where id='${id(22)}'`);
 await db.exec(`insert into public.contabilita_esercizi(company_id,anno,chiuso_il)values('${C}',2026,now())`);
 await assert.rejects(()=>repair(current),e=>e.code==='42501');passed++;
 assert.equal((await row(`select conto_generale_id from public.fatture_ricevute where id='${F}'`)).conto_generale_id,null);passed++;
 assert.equal((await row("select md5(jsonb_agg(to_jsonb(s)order by id)::text)hash from public.contabilita_scritture s")).hash,before.hash);passed++;
 await db.exec('delete from public.contabilita_esercizi');
 await repair(current);passed++;
 assert.equal((await row('select count(*)::int n from public.contabilita_scritture')).n,6);passed++;
 assert.equal((await row("select count(*)::int n from public.central_audit_log where request_id=$1",[tag])).n,7);passed++;
 assert.equal((await row(`select category from public.company_costs where id='${COST}'`)).category,'Servizi');passed++;
 assert.equal((await row('select count(*)::int n from public.fatture_ricevute where conto_generale_id=$1',[TARGET])).n,2);passed++;
 await repair(current);assert.equal((await row('select count(*)::int n from public.contabilita_scritture')).n,6);passed++;
 assert.equal((await row("select md5(jsonb_agg(to_jsonb(s)order by id)::text)hash from public.contabilita_scritture s where storno_di is null and id=any($1::uuid[])",[items.map(x=>x.journal_id)])).hash,before.hash);passed++;
}finally{if(pg)await pg.close();else cluster.stop();}
}
console.log(JSON.stringify({result:'PASS',bodies:2,tests:passed,mode:embedded?'PGlite':'PostgreSQL17',productionWrites:false}));
