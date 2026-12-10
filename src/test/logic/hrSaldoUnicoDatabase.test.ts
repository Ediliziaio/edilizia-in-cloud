import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
const company="10000000-0000-4000-8000-000000000001", profile="10000000-0000-4000-8000-000000000002", req="10000000-0000-4000-8000-000000000003";
async function setup() {
  const db=new PGlite();
  await db.exec(`create schema auth; create role authenticated;create role anon;create type app_role as enum('super_admin');
    create function auth.uid() returns uuid language sql as $$select '${profile}'::uuid$$;
    create function e_amministratore_di(uuid) returns boolean language sql as $$select $1='${company}'::uuid$$;
    create function has_role(uuid,app_role) returns boolean language sql as $$select false$$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function log_activity(uuid,text,text,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text) returns void language sql as $$select$$;
    create table profiles(id uuid,company_id uuid);insert into profiles values('${profile}','${company}');
    create table multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
    create table hr_profili(id uuid primary key,company_id uuid,nome text,cognome text,giorni_lavorativi text[],ore_giornaliere numeric,ferie_residue numeric,permessi_residui_ore numeric,rol_residuo_ore numeric,updated_at timestamptz);
    create table hr_richieste(id uuid primary key,company_id uuid,profilo_id uuid,tipo text,data_inizio date,data_fine date,ore_richieste numeric,stato text,note_risposta text,approvata_il timestamptz,approvata_da uuid,updated_at timestamptz);
    create table hr_festivita(company_id uuid,data date,ricorrente boolean);
    create table hr_giornate(id uuid primary key default gen_random_uuid(),company_id uuid,profilo_id uuid,data date,stato text,ore_previste numeric,ore_lavorate numeric,ore_pausa numeric,note text,bloccata boolean,source text,updated_at timestamptz,prima_entrata time,ultima_uscita time,anomalia boolean,anomalia_motivo text);
    insert into hr_profili(id,company_id,nome,cognome,giorni_lavorativi,ore_giornaliere,ferie_residue,permessi_residui_ore,rol_residuo_ore) values('${profile}','${company}','Test','Persona',array['Lun','Mar','Mer','Gio','Ven'],8,20,30,10);
    insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato) values('${req}','${company}','${profile}','ferie','2026-04-03','2026-04-07','in_attesa');
    insert into hr_festivita values('${company}','2026-04-06',false);`);
  await db.exec(readFileSync("src/test/fixtures/hr-request-before-calendar.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20290430150800_ripristina_calendario_ferie_nel_replay.sql","utf8"));
  await db.exec(`create role service_role;create table companies(id uuid primary key,name text);insert into companies values('${company}','Test');
    create table orders(id uuid primary key,company_id uuid);
    create function puo_vedere_persone(uuid) returns boolean language sql as $$select $1='${company}'::uuid$$;
    create function puo_modificare_persone(uuid) returns boolean language sql as $$select $1='${company}'::uuid and coalesce(current_setting('test.readonly',true),'')<>'true'$$;
    alter table hr_richieste add column created_at timestamptz default now();
    alter table hr_giornate add column ore_straordinario numeric;`);
  for(const name of ['20290810000000_hr_contratti_configurabili.sql','20290810001000_hr_registro_edile_documenti.sql','20290810004000_hr_richieste_saldi_minuti.sql','20290901461000_hr_approvazioni_saldo_unico.sql']) await db.exec(readFileSync('supabase/migrations/'+name,'utf8'));
  await db.exec(`update hr_richieste set data_inizio='2026-04-03',data_fine='2026-04-03';update hr_profili set ferie_residue=0,permessi_residui_ore=0;`);
  const config={ccnl:'Contratto scelto',versioneCcnl:'2026',livello:'1',qualifica:'operaio',minutiSettimana:[0,480,480,480,480,480,0],eccezioni:{}};
  await db.query(`select hr_salva_configurazione_contratto($1,$2,'2026-01-01',$3,0,$4)`,[company,profile,JSON.stringify(config),crypto.randomUUID()]);
  for(const causale of ['ferie','permesso_retribuito']) await db.query(`select hr_scrivi_registro_personale($1,$2,$3)`,[company,profile,JSON.stringify({tipo:'movimento',entita:crypto.randomUUID(),attesa:0,richiesta:crypto.randomUUID(),dati:{causale,tipo:'saldo_iniziale',stato:'consuntivata',giorni:[{data:'2026-01-01',minuti:2400,orderId:null}],nota:'40 ore iniziali',origine:null}})]);
  return db;
}

import {saldiEdili,type RigaRegistro,type MovimentoEdile} from '@/lib/personale/registroEdile';
async function saldo(db:PGlite,causale='ferie') {
 const {rows}=await db.query<{registro:RigaRegistro<MovimentoEdile>[]}>(`select hr_leggi_registro_personale($1,$2) registro`,[company,profile]);
 return saldiEdili(rows[0].registro.filter(r=>r.tipo==='movimento'),'2026-12-10').find(s=>s.causale===causale)!;
}
it('40 hours minus 8 approved hours is 32, retry is idempotent and revocation restores 40 without touching legacy balances',async()=>{
 const db=await setup();try {
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);
 expect((await saldo(db)).residuo).toBe(1920);
 expect((await db.query('select ferie_residue from hr_profili')).rows[0]).toEqual({ferie_residue:'0'});
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);expect((await saldo(db)).residuo).toBe(1920);
 await db.query(`select hr_update_richiesta_stato($1,'revocata')`,[req]);expect((await saldo(db)).residuo).toBe(2400);
 } finally {await db.close();}
},30000);
it('consuntivazione replaces the reservation once and revocation also cancels that movement',async()=>{
 const db=await setup();try {
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);
 const {rows}=await db.query<{registro:RigaRegistro<MovimentoEdile>[]}>(`select hr_leggi_registro_personale($1,$2) registro`,[company,profile]);
 const projected=rows[0].registro.find(r=>r.tipo==='movimento' && r.revisione===0)!;
 await db.query(`select hr_scrivi_registro_personale($1,$2,$3)`,[company,profile,JSON.stringify({tipo:'movimento',entita:crypto.randomUUID(),attesa:0,richiesta:crypto.randomUUID(),dati:{...projected.dati,stato:'consuntivata'}})]);
 expect((await saldo(db)).residuo).toBe(1920);
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);
 expect((await saldo(db)).residuo).toBe(1920);
 await db.query(`select hr_update_richiesta_stato($1,'revocata')`,[req]);
 expect((await saldo(db)).residuo).toBe(2400);
 }finally{await db.close();}
},30000);
it('unpaid permission does not consume paid balances',async()=>{
 const db=await setup();try {
 await db.query(`select hr_scrivi_registro_personale($1,$2,$3)`,[company,profile,JSON.stringify({tipo:'movimento',entita:crypto.randomUUID(),attesa:0,richiesta:crypto.randomUUID(),dati:{causale:'permesso_non_retribuito_giustificato',tipo:'assenza',stato:'approvata',giorni:[{data:'2026-04-03',minuti:120,orderId:null}],nota:'Permesso non retribuito',origine:null}})]);
 expect((await saldo(db)).residuo).toBe(2400);expect((await saldo(db,'permesso_retribuito')).residuo).toBe(2400);
 }finally{await db.close();}
},30000);
it('preserves legacy balance refunds for requests before the opening date',async()=>{
 const db=await setup();try {
 await db.exec("update hr_profili set ferie_residue=20;update hr_richieste set data_inizio='2025-12-10',data_fine='2025-12-10'");
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);
 expect((await db.query('select ferie_residue from hr_profili')).rows[0]).toEqual({ferie_residue:'19'});
 await db.query(`select hr_update_richiesta_stato($1,'revocata')`,[req]);
 expect((await db.query('select ferie_residue from hr_profili')).rows[0]).toEqual({ferie_residue:'20'});
 expect((await saldo(db)).residuo).toBe(2400);
 }finally{await db.close();}
},30000);
it('paid permission uses configured hours, not the old zero balance; rejects insufficient hours atomically',async()=>{
 const db=await setup();try {
 await db.exec("update hr_richieste set tipo='permesso',ore_richieste=4");
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);expect((await saldo(db,'permesso_retribuito')).residuo).toBe(2160);
 expect((await db.query('select ore_previste,bloccata from hr_giornate')).rows[0]).toEqual({ore_previste:'8.0000000000000000',bloccata:false});
 await db.exec(`insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato) values('10000000-0000-4000-8000-000000000009','${company}','${profile}','ferie','2026-04-13','2026-04-20','in_attesa')`);
 await expect(db.query(`select hr_update_richiesta_stato('10000000-0000-4000-8000-000000000009','approvata')`)).rejects.toThrow('Saldo in ore insufficiente');
 expect((await saldo(db)).residuo).toBe(2400);
 }finally{await db.close();}
},30000);
it('freezes individual variable workdays, skips holidays and preserves the snapshot after a contract revision',async()=>{
 const db=await setup();try {
 await db.exec("update hr_richieste set data_inizio='2026-04-03',data_fine='2026-04-07'");
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[req]);expect((await saldo(db)).residuo).toBe(1440);
 const config={ccnl:'Nuovo contratto',versioneCcnl:'2026',livello:'1',qualifica:'impiegato',minutiSettimana:[0,240,240,240,240,240,0],eccezioni:{}};
 await db.query(`select hr_salva_configurazione_contratto($1,$2,'2026-01-01',$3,1,$4)`,[company,profile,JSON.stringify(config),crypto.randomUUID()]);
 expect((await saldo(db)).residuo).toBe(1440);
 await db.exec("set test.readonly='true'");await expect(db.query(`select hr_update_richiesta_stato($1,'revocata')`,[req])).rejects.toThrow('Permessi insufficienti');
 }finally{await db.close();}
},30000);
