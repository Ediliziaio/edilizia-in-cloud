import {beforeAll,afterAll,beforeEach,expect,it} from "vitest";
import {readFile} from "node:fs/promises";
import {FREE_PLAN_ID,MONTH_TRIAL_ID} from "../../../shared/freemium";
import {SaltTestDatabase} from "../helpers/saltedgeDatabase";
const db=new SaltTestDatabase();const c="aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",other="bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb",conn="dddddddd-dddd-4ddd-dddd-dddddddddddd";
const ids=[1,2,3,4].map(n=>`eeeeeeee-eeee-4eee-aeee-eeeeeeeeeee${n}`);
beforeAll(async()=>{await db.setup();await db.pg.exec(`
 CREATE SCHEMA vault;CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);INSERT INTO vault.decrypted_secrets VALUES('cron_secret','synthetic');
 CREATE SCHEMA net;CREATE TABLE net.requests(body jsonb);
 CREATE FUNCTION net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $$BEGIN INSERT INTO net.requests VALUES(body);RETURN 1;END$$;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT 'cccccccc-cccc-4ccc-cccc-cccccccccccc'::uuid$$;
 CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.blocked',true)='true'$$;
 CREATE FUNCTION public.has_permission_for_company(uuid,text,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT $3='${c}' AND coalesce(current_setting('test.denied',true),'false')<>'true'$$;
 CREATE FUNCTION public.is_super_admin(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.admin',true)='true'$$;
 `);await db.pg.exec(await readFile("supabase/migrations/20290316130000_bank_account_choice_and_schedule.sql","utf8"));
 await db.pg.exec("ALTER TABLE companies ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS name text; ALTER TABLE bank_connections ADD COLUMN IF NOT EXISTS error_message text, ADD COLUMN IF NOT EXISTS last_sync_at timestamptz, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now()");
 await db.pg.exec(await readFile("supabase/migrations-pending/20291231152000_banca_aggiornamento_automatico_per_tutti.sql","utf8"));
 const ripresa="20300126170000_banca_giri_ripresi.sql";
 await db.pg.exec(await readFile(`supabase/migrations/${ripresa}`,"utf8").catch(()=>readFile(`supabase/migrations-pending/${ripresa}`,"utf8")));},30000);
afterAll(()=>db.pg.close());
beforeEach(async()=>{await db.pg.exec(`reset role;set test.blocked='false';set test.denied='false';set test.admin='false';TRUNCATE bank_sync_runs,bank_account_choices,bank_sync_settings,bank_accounts,bank_connections,net.requests CASCADE;
 INSERT INTO bank_sync_settings(company_id,account_limit,automatic_sync) VALUES('${c}',3,true);
 INSERT INTO bank_connections(id,company_id,provider_slug,institution_id,institution_name,status,provider_connection_id) VALUES('${conn}','${c}','distyra','test','Test','linked','remote');
 ${ids.map((id,i)=>`INSERT INTO bank_accounts(id,company_id,connection_id,external_account_id,is_active) VALUES('${id}','${c}','${conn}','a${i}',true);`).join('\n')}`);});
it("non preseleziona conti; conferma tre conti e la quarta scelta non cambia nulla",async()=>{
 expect((await db.pg.query<{n:number}>("select count(*)::int n from bank_accounts where is_active")).rows[0].n).toBe(0);
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,ids.slice(0,3)]);
 expect((await db.pg.query<{n:number}>("select count(*)::int n from bank_accounts where is_active")).rows[0].n).toBe(3);
 await expect(db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,ids])).rejects.toThrow(/massimo 3/);
 expect((await db.pg.query<{n:number}>("select count(*)::int n from bank_account_choices")).rows[0].n).toBe(3);
});
it("finalize e saldi non riattivano il quarto conto",async()=>{
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,[ids[0]]]);await db.pg.exec("update bank_accounts set is_active=true");
 await db.pg.exec(`insert into bank_accounts(company_id,connection_id,external_account_id,is_active) values('${c}','${conn}','a0',true) on conflict(company_id,external_account_id) do update set is_active=excluded.is_active;`);
 expect((await db.pg.query<{n:number}>("select count(*)::int n from bank_accounts where is_active")).rows[0].n).toBe(1);
});
it("scelta revocabile, duplicati e conti di altra azienda rifiutati",async()=>{
 await expect(db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,[ids[0],ids[0]]])).rejects.toThrow(/massimo/);
 await expect(db.pg.query("select bank_select_accounts($1,$2::uuid[])",[other,ids.slice(0,1)])).rejects.toThrow(/Accesso negato/);
 await expect(db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,["ffffffff-ffff-4fff-afff-ffffffffffff"]])).rejects.toThrow(/non disponibile/);
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,[]]);
});
it("solo superadmin aumenta il limite e abilita il quarto senza sceglierlo",async()=>{
 await expect(db.pg.query("select bank_set_account_limit($1,4)",[c])).rejects.toThrow(/Solo il superadmin/);
 await db.pg.exec("set test.admin='true'");await db.pg.query("select bank_set_account_limit($1,4)",[c]);
 expect((await db.pg.query<{n:number}>("select count(*)::int n from bank_account_choices")).rows[0].n).toBe(0);
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,ids]);
 await expect(db.pg.query("select bank_set_account_limit($1,3)",[c])).rejects.toThrow(/Riduci prima/);
});
it("schedula alle 7 e 18 italiane, estate e inverno, senza duplicati né conti non scelti",async()=>{
 const run=async(t:string)=>(await db.pg.query<{n:number}>("select bank_sync_enqueue($1::timestamptz) n",[t])).rows[0].n;
 expect(await run("2026-11-13T06:00:00Z")).toBe(0);
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,[ids[0]]]);
 expect(await run("2026-11-13T05:00:00Z")).toBe(0);
 expect(await run("2026-11-13T06:00:00Z")).toBe(1);expect(await run("2026-11-13T06:00:00Z")).toBe(0);
 expect(await run("2026-11-13T17:00:00Z")).toBe(1);
 expect(await run("2027-07-13T05:00:00Z")).toBe(1);expect(await run("2027-07-13T16:00:00Z")).toBe(1);
 expect((await db.pg.query<{n:number}>("select count(*)::int n from net.requests")).rows[0].n).toBe(4);
});
it("ruoli pubblici non modificano limiti o scelte direttamente né lanciano il job",async()=>{
 await db.pg.exec("set role authenticated");
 await expect(db.pg.exec("update bank_sync_settings set account_limit=99")).rejects.toThrow(/permission denied/);
 await expect(db.pg.exec("delete from bank_account_choices")).rejects.toThrow(/permission denied/);
 await expect(db.pg.exec("select bank_sync_enqueue(now())")).rejects.toThrow(/permission denied/);
});

it("senza riga di impostazioni aggiorna i conti attivi, non ne spegne nessuno e rispetta chi l'ha spento",async()=>{
 const run=async(t:string)=>(await db.pg.query<{n:number}>("select bank_sync_enqueue($1::timestamptz) n",[t])).rows[0].n;
 const attivi=async()=>(await db.pg.query<{n:number}>("select count(*)::int n from bank_accounts where is_active")).rows[0].n;
 await db.pg.exec(`delete from bank_sync_settings;update bank_accounts set is_active=true where id<>'${ids[3]}'`);
 expect(await run("2026-12-22T17:00:00Z")).toBe(1);expect(await run("2026-12-22T17:00:00Z")).toBe(0);
 expect(await attivi()).toBe(3);
 expect((await db.pg.query("select 1 from bank_sync_settings")).rows).toEqual([]);
 await db.pg.exec("update bank_accounts set is_active=false");
 expect(await run("2026-12-23T06:00:00Z")).toBe(0);
 await db.pg.exec("update bank_accounts set is_active=true;update companies set deleted_at=now()");
 expect(await run("2026-12-23T17:00:00Z")).toBe(0);
 await db.pg.exec("update companies set deleted_at=null");
 for(const piano of [FREE_PLAN_ID,MONTH_TRIAL_ID]){
  await db.pg.query("update companies set subscription_plan_id=$1",[piano]);expect(await run("2026-12-24T06:00:00Z")).toBe(0);
 }
 await db.pg.exec("update companies set subscription_plan_id=null");
 expect(await run("2026-12-24T06:00:00Z")).toBe(1);
 await db.pg.exec(`insert into bank_sync_settings(company_id,account_limit,automatic_sync) values('${c}',3,false)`);
 expect(await run("2026-12-24T17:00:00Z")).toBe(0);
});
it("la regola dell'automatico non si interroga dal browser",async()=>{
 await db.pg.exec("set role authenticated");
 await expect(db.pg.exec(`select bank_sync_automatico('${c}')`)).rejects.toThrow(/permission denied/);
});

it("un giro mai partito si ritenta con lo stesso run_id e poi si chiude come fallito",async()=>{
 await db.pg.query("select bank_select_accounts($1,$2::uuid[])",[c,[ids[0]]]);
 await db.pg.exec("select bank_sync_enqueue('2026-12-22T17:00:00Z')");
 const riprendi=async(t:string)=>(await db.pg.query<{n:number}>("select bank_sync_riprendi($1::timestamptz) n",[t])).rows[0].n;
 const giro=async()=>(await db.pg.query<{status:string;error_message:string|null}>("select status,error_message from bank_sync_runs")).rows;
 const errore=async()=>(await db.pg.query<{e:string|null}>("select error_message e from bank_connections")).rows[0].e;
 expect(await riprendi("2026-12-22T17:01:00Z")).toBe(0);
 for(const m of ["03","08","13"]) expect(await riprendi(`2026-12-22T17:${m}:00Z`)).toBe(1);
 const corpi=(await db.pg.query<{body:Record<string,string>}>("select body from net.requests")).rows.map(r=>r.body);
 expect(corpi).toHaveLength(4);expect(new Set(corpi.map(b=>JSON.stringify(b))).size).toBe(1);
 expect(await errore()).toBeNull();
 expect(await riprendi("2026-12-22T17:33:00Z")).toBe(0);
 expect(await giro()).toMatchObject([{status:"failed",error_message:expect.stringContaining("non è partito")}]);
 expect(await errore()).toContain("non è partito");
});
it("non ritenta i giri partiti o falliti, chiude quelli interrotti e non segna errori su una banca già aggiornata",async()=>{
 const riprendi=async(t:string)=>(await db.pg.query<{n:number}>("select bank_sync_riprendi($1::timestamptz) n",[t])).rows[0].n;
 await db.pg.exec(`insert into bank_sync_runs(company_id,connection_id,slot,status,started_at) values
  ('${c}','${conn}','2026-12-22T17:00:00Z','running','2026-12-22T17:00:10Z'),('${c}','${conn}','2026-12-22T06:00:00Z','failed',null);
  update bank_connections set last_sync_at='2026-12-22T17:20:00Z'`);
 expect(await riprendi("2026-12-22T17:03:00Z")).toBe(0);
 await riprendi("2026-12-22T17:33:00Z");
 expect((await db.pg.query("select status from bank_sync_runs order by slot desc")).rows).toEqual([{status:"failed"},{status:"failed"}]);
 expect((await db.pg.query("select error_message from bank_connections")).rows).toEqual([{error_message:null}]);
 expect((await db.pg.query("select 1 from net.requests")).rows).toEqual([]);
 await db.pg.exec("set role authenticated");
 await expect(db.pg.exec("select bank_sync_riprendi()")).rejects.toThrow(/permission denied/);
});
