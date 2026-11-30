/// <reference types="node" />
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
const uuid=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const [company,other,user,ddt,po,item,line,po2,item2,line2]=[1,2,3,4,5,6,7,8,9,10].map(uuid);
let db:PGlite;
const registra=()=>db.query<{esito:{righe:number;quantita:number}}>('select public.bolla_registra_arrivo($1) as esito',[ddt]);
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 await db.exec(`
 create role anon;create role authenticated;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 create function get_my_company_id() returns uuid language sql stable as $$ select current_setting('test.company')::uuid $$;
 create function utente_bloccato() returns boolean language sql stable as $$ select current_setting('test.blocked',true)='true' $$;
 create function utente_e_cliente_esterno() returns boolean language sql stable as $$ select current_setting('test.external',true)='true' $$;
 create function utente_sola_lettura(c uuid) returns boolean language sql stable as $$ select current_setting('test.readonly',true)='true' $$;
 create function has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql stable as $$ select current_setting('test.permission',true)='true' $$;
 create function riga_e_su_misura(i uuid) returns boolean language sql stable as $$ select false $$;
 create table ddt_ricezione(id uuid primary key,company_id uuid,data_ricezione date,stato text,purchase_order_id uuid);
 create table purchase_orders(id uuid primary key,company_id uuid,status text);
 create table purchase_order_items(id uuid primary key,company_id uuid,purchase_order_id uuid,order_item_id uuid,unit_of_measure text,quantity numeric,quantity_received numeric);
 create table ddt_righe(id uuid primary key,company_id uuid,ddt_ricezione_id uuid,purchase_order_item_id uuid,quantita numeric,unita_misura text,arrivo_registrato_il timestamptz);
 create table chiamate_arrivi(po uuid);
 create function oda_registra_arrivo(a uuid,b jsonb,c text,d date,e uuid,f text,g text,h uuid)
 returns table(righe_registrate integer,quantita_totale numeric,oda_completo boolean,errori jsonb) language plpgsql as $$
 declare x jsonb; begin
 insert into chiamate_arrivi values(a);
 if current_setting('test.fail_po',true)=a::text then raise exception 'Errore controllato arrivo';end if;
 for x in select * from jsonb_array_elements(b) loop
 update purchase_order_items set quantity_received=quantity_received+(x->>'quantity')::numeric where id=(x->>'item_id')::uuid;
 end loop;
 return query select jsonb_array_length(b),sum((v->>'quantity')::numeric),false,'[]'::jsonb from jsonb_array_elements(b) v;
 end $$;
 grant usage on schema public,auth to anon,authenticated;
 grant select on ddt_ricezione,purchase_orders,purchase_order_items,ddt_righe,chiamate_arrivi to authenticated;
 `);
 const units=readFileSync('supabase/migrations/20290214110000_ddt_consegne_materiali.sql','utf8');
 await db.exec(units.slice(units.indexOf('create or replace function public.ddt_unita'),units.indexOf('create or replace function public.ddt_conferma_consegna')));
 const source=readFileSync('supabase/migrations/20290110140000_bolla_registra_arrivo_piu_ordini.sql','utf8');
 await db.exec(source.slice(source.indexOf('create or replace function public.bolla_registra_arrivo')));
 await db.exec(readFileSync('supabase/migrations/20290110150000_bolla_stato_tutti_gli_ordini.sql','utf8'));
 const migration=readFileSync('supabase/migrations/20290713110000_ddt_arrivi_unita_compatibili.sql','utf8');
 await db.exec(migration);await db.exec(migration); // Ripetibile, conserva la patch dello stato precedente.
},60000);
beforeEach(async()=>{
 await db.exec(`reset role;truncate ddt_righe,ddt_ricezione,purchase_orders,purchase_order_items,chiamate_arrivi;
 insert into ddt_ricezione values('${ddt}','${company}','2026-11-30','da_verificare','${po}');
 insert into purchase_orders values('${po}','${company}','confermato');
 insert into purchase_order_items values('${item}','${company}','${po}',null,'pz',10,4);
 insert into ddt_righe values('${line}','${company}','${ddt}','${item}',6,'pz',null);
 select set_config('test.user','${user}',false),set_config('test.company','${company}',false),set_config('test.permission','true',false),set_config('test.readonly','false',false),set_config('test.blocked','false',false),set_config('test.external','false',false),set_config('test.fail_po','',false);
 set role authenticated;`);
});
afterAll(async()=>{await db?.close();});
it('registra unità omogenee una volta sola, senza duplicare il secondo invio',async()=>{
 expect((await registra()).rows[0].esito).toMatchObject({righe:1,quantita:6});
 expect((await db.query('select quantity_received from purchase_order_items')).rows).toEqual([{quantity_received:'10'}]);
 expect((await registra()).rows[0].esito.righe).toBe(0);
 expect((await db.query('select * from chiamate_arrivi')).rows).toHaveLength(1);
});
it('accetta alias della medesima unità senza moltiplicatori',async()=>{
 await db.exec(`reset role;update ddt_righe set unita_misura='PCS';set role authenticated;`);
 expect((await registra()).rows[0].esito.quantita).toBe(6);
});
it.each(['colli','kg','mq','',null])('blocca UM %s prima di cambiare ordine, DDT o marcatura',async um=>{
 await db.exec('reset role');await db.query('update ddt_righe set unita_misura=$1',[um]);await db.exec('set role authenticated');
 await expect(registra()).rejects.toThrow(/Unità di misura diverse o mancanti/);
 expect((await db.query('select quantity_received from purchase_order_items')).rows).toEqual([{quantity_received:'4'}]);
 expect((await db.query('select arrivo_registrato_il from ddt_righe')).rows).toEqual([{arrivo_registrato_il:null}]);
 expect((await db.query('select * from chiamate_arrivi')).rows).toEqual([]);
});
it('richiede anche UM presente nell’ordine',async()=>{
 await db.exec("reset role;update purchase_order_items set unit_of_measure=null;set role authenticated");
 await expect(registra()).rejects.toThrow(/Unità di misura diverse o mancanti/);
});
it('un DDT misto non registra neppure le righe iniziali corrette',async()=>{
 await db.exec(`reset role;insert into purchase_orders values('${po2}','${company}','confermato');
 insert into purchase_order_items values('${item2}','${company}','${po2}',null,'pz',20,0);
 insert into ddt_righe values('${line2}','${company}','${ddt}','${item2}',2,'colli',null);set role authenticated;`);
 await expect(registra()).rejects.toThrow(/Unità di misura diverse o mancanti/);
 expect((await db.query('select * from chiamate_arrivi')).rows).toHaveLength(0);
 expect((await db.query('select quantity_received from purchase_order_items order by id')).rows).toEqual([{quantity_received:'4'},{quantity_received:'0'}]);
});
it('rollback atomico se una registrazione valida successiva fallisce',async()=>{
 await db.exec(`reset role;insert into purchase_orders values('${po2}','${company}','confermato');
 insert into purchase_order_items values('${item2}','${company}','${po2}',null,'pz',20,0);
 insert into ddt_righe values('${line2}','${company}','${ddt}','${item2}',2,'pz',null);
 select set_config('test.fail_po','${po2}',false);set role authenticated;`);
 await expect(registra()).rejects.toThrow(/Errore controllato arrivo/);
 expect((await db.query('select * from chiamate_arrivi')).rows).toHaveLength(0);
 expect((await db.query('select quantity_received from purchase_order_items order by id')).rows).toEqual([{quantity_received:'4'},{quantity_received:'0'}]);
 expect((await db.query<{n:number}>('select count(*)::int as n from ddt_righe where arrivo_registrato_il is not null')).rows[0].n).toBe(0);
});
it.each(['readonly','blocked','external'])('conserva il divieto per account %s',async flag=>{
 await db.query('select set_config($1,$2,false)',[`test.${flag}`,'true']);
 await expect(registra()).rejects.toThrow(/Non puoi registrare arrivi/);
});
it('conserva il controllo dei permessi e l’inaccessibilità anonima',async()=>{
 await db.exec("select set_config('test.permission','false',false)");await expect(registra()).rejects.toThrow(/Non puoi registrare arrivi/);
 await db.exec('set role anon');await expect(registra()).rejects.toThrow(/permission denied/);
});
it('nega collegamenti forzati ad ordini di altra azienda',async()=>{
 await db.exec(`reset role;update purchase_orders set company_id='${other}';set role authenticated;`);
 await expect(registra()).rejects.toThrow(/un’altra azienda/);
 expect((await db.query('select * from chiamate_arrivi')).rows).toHaveLength(0);
});
it('non consente accesso al DDT di altra azienda',async()=>{
 await db.exec(`select set_config('test.company','${other}',false)`);await expect(registra()).rejects.toThrow(/Bolla non trovata/);
});
it('fallisce senza sostituire funzioni inattese durante la migrazione',async()=>{
 await db.exec('reset role');
 const attuale=(await db.query<{def:string}>("select pg_get_functiondef('public.bolla_registra_arrivo(uuid)'::regprocedure) as def")).rows[0].def;
 await db.exec("create or replace function public.bolla_registra_arrivo(p_ddt uuid) returns jsonb language sql security definer set search_path=public as $$ select '{}'::jsonb $$;");
 try {
   await expect(db.exec(readFileSync('supabase/migrations/20290713110000_ddt_arrivi_unita_compatibili.sql','utf8'))).rejects.toThrow(/il corpo di bolla_registra_arrivo è cambiato/);
   const def=(await db.query<{def:string}>("select pg_get_functiondef('public.bolla_registra_arrivo(uuid)'::regprocedure) as def")).rows[0].def;
   expect(def).not.toContain('ddt_arrivo_guardia_unita_v1');
 } finally {await db.exec(attuale);}
});
