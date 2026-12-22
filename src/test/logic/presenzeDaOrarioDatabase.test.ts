import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {setup} from '../fixtures/hrSaldoUnicoSetup';
const company='10000000-0000-4000-8000-000000000001',profile='10000000-0000-4000-8000-000000000002';
it('uses personal contract hours and working days, preserves manual work and closed months, and subtracts leave once',async()=>{
 const db=await setup();try {
 await db.exec(`delete from hr_richieste;
 alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date;
 alter table hr_giornate add unique(profilo_id,data);alter table hr_richieste add column motivo text;
 create schema if not exists private;
 create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
 create table hr_timbrature(company_id uuid,profilo_id uuid,data_evento date);`);
 await db.exec(readFileSync('supabase/migrations/20290901462000_hr_assenze_da_presenze.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290901463000_hr_presenze_da_orario.sql','utf8'));
 await db.query('select hr_imposta_presenze_orario($1,$2,$3)',[company,profile,'2026-04-01']);
 const fill=()=>db.query('select hr_completa_presenze_orario($1,$2,$3)',[company,'2026-04-03','2026-04-07']);
 await fill();expect((await db.query('select data::text,ore_lavorate from hr_giornate order by data')).rows).toEqual([{data:'2026-04-03',ore_lavorate:'8.0000000000000000'},{data:'2026-04-07',ore_lavorate:'8.0000000000000000'}]);
 expect((await fill()).rows[0]).toEqual({hr_completa_presenze_orario:0});
 const config={ccnl:'Part time',versioneCcnl:'2026',livello:'1',qualifica:'impiegato',minutiSettimana:[240,0,0,0,0,0,240],eccezioni:{}};
 await db.query(`select hr_salva_configurazione_contratto($1,$2,'2026-04-08',$3,1,$4)`,[company,profile,JSON.stringify(config),crypto.randomUUID()]);
 await db.query(`select hr_completa_presenze_orario($1,'2026-04-10','2026-04-13')`,[company]);
 expect((await db.query("select data::text,ore_lavorate from hr_giornate where data>='2026-04-10' order by data")).rows).toEqual([{data:'2026-04-11',ore_lavorate:'4.0000000000000000'},{data:'2026-04-12',ore_lavorate:'4.0000000000000000'}]);
 await db.exec("update hr_giornate set source='manual',ore_lavorate=3 where data='2026-04-03'");await fill();expect((await db.query("select ore_lavorate from hr_giornate where data='2026-04-03'")).rows[0]).toEqual({ore_lavorate:'3'});
 const id=crypto.randomUUID();await db.query(`insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,ore_richieste,stato) values($1,$2,$3,'permesso','2026-04-07','2026-04-07',2,'in_attesa')`,[id,company,profile]);
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[id]);await fill();expect((await db.query("select ore_lavorate from hr_giornate where data='2026-04-07'")).rows[0]).toEqual({ore_lavorate:'6.0000000000000000'});
 await db.query(`select hr_update_richiesta_stato($1,'revocata')`,[id]);await fill();expect((await db.query("select ore_lavorate from hr_giornate where data='2026-04-07'")).rows[0]).toEqual({ore_lavorate:'8.0000000000000000'});
 await db.exec(`insert into hr_timbrature values('${company}','${profile}','2026-04-18')`);
 await db.query(`select hr_completa_presenze_orario($1,'2026-04-18','2026-04-18')`,[company]);
 expect((await db.query("select count(*)::integer as n from hr_giornate where data='2026-04-18'")).rows[0]).toEqual({n:0});
 await db.query(`select hr_completa_presenze_orario($1,current_date+1,current_date+7)`,[company]);
 expect((await db.query("select count(*)::integer as n from hr_giornate where data>current_date")).rows[0]).toEqual({n:0});
 await db.query('select hr_imposta_presenze_orario($1,$2,null)',[company,profile]);
 expect((await fill()).rows[0]).toEqual({hr_completa_presenze_orario:0});
 await db.query('select hr_imposta_presenze_orario($1,$2,$3)',[company,profile,'2026-04-01']);
 await db.exec(`insert into hr_chiusure_mensili values('${company}','2026-04-01','chiuso')`);expect((await fill()).rows[0]).toEqual({hr_completa_presenze_orario:0});
 await db.exec("set test.readonly='true'");await expect(db.query('select hr_imposta_presenze_orario($1,$2,null)',[company,profile])).rejects.toThrow('non autorizzata');
 }finally{await db.close();}
},30000);

it('le malattie della scheda tolgono la presenza, tornano indietro se eliminate e non si sommano alle richieste',async()=>{
 const db=await setup();try {
 await db.exec(`delete from hr_richieste;
 alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date;
 alter table hr_giornate add unique(profilo_id,data);alter table hr_richieste add column motivo text;
 create schema if not exists private;
 create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
 create table hr_timbrature(company_id uuid,profilo_id uuid,data_evento date);
 create table hr_assenze_eventi(id uuid primary key default gen_random_uuid(),company_id uuid,hr_profilo_id uuid,tipo text,data_inizio date,data_fine date,giorni numeric);`);
 for(const f of ['20290901462000_hr_assenze_da_presenze.sql','20290901463000_hr_presenze_da_orario.sql','20291228090000_presenze_leggono_assenze_scheda.sql']) await db.exec(readFileSync('supabase/migrations/'+f,'utf8'));
 await db.query('select hr_imposta_presenze_orario($1,$2,$3)',[company,profile,'2026-04-01']);
 const fill=async()=>{await db.query('select hr_completa_presenze_orario($1,$2,$3)',[company,'2026-04-07','2026-04-10']);
  return (await db.query<{g:string;stato:string;ore:number}>("select to_char(data,'DD') g,stato,ore_lavorate::float ore from hr_giornate order by data")).rows.map(r=>`${r.g} ${r.stato} ${r.ore}`);};
 expect(await fill()).toEqual(['07 presente 8','08 presente 8','09 presente 8','10 presente 8']);
 const evento=(tipo:string,dal:string,al:string|null,giorni:number|null)=>db.query('insert into hr_assenze_eventi(company_id,hr_profilo_id,tipo,data_inizio,data_fine,giorni) values($1,$2,$3,$4,$5,$6)',[company,profile,tipo,dal,al,giorni]);
 await evento('malattia','2026-04-07','2026-04-08',2);await evento('congedo','2026-04-09',null,null);await evento('malattia','2026-04-10','2026-04-10',0.5);
 expect(await fill()).toEqual(['07 malattia 0','08 malattia 0','09 assente 0','10 malattia 4']);
 const id=crypto.randomUUID();await db.query(`insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,ore_richieste,stato) values($1,$2,$3,'permesso','2026-04-07','2026-04-07',2,'in_attesa')`,[id,company,profile]);
 await db.query(`select hr_update_richiesta_stato($1,'approvata')`,[id]);
 expect((await fill())[0]).toBe('07 permesso 6');
 await db.query(`select hr_update_richiesta_stato($1,'revocata')`,[id]);await db.exec('delete from hr_assenze_eventi');
 expect(await fill()).toEqual(['07 presente 8','08 presente 8','09 presente 8','10 presente 8']);
 }finally{await db.close();}
},30000);
