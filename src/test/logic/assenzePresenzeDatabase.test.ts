import {readFileSync} from 'node:fs';
import {saldiEdili,type RigaRegistro,type MovimentoEdile} from '@/lib/personale/registroEdile';
import {it,expect} from 'vitest';
import {setup as base} from '../fixtures/hrSaldoUnicoSetup';
const company='10000000-0000-4000-8000-000000000001', profile='10000000-0000-4000-8000-000000000002', day='2026-04-03';
async function setup() {
 const db=await base();
 await db.exec(`delete from hr_richieste;alter table hr_profili add column attivo boolean default true,add column data_assunzione date,add column data_cessazione date;
 alter table hr_richieste add column motivo text;alter table hr_giornate add unique(profilo_id,data);
 create table hr_chiusure_mensili(company_id uuid,mese date,stato text);`);
 await db.exec(readFileSync('supabase/migrations/20290901462000_hr_assenze_da_presenze.sql','utf8'));
 return db;
}
type Db=Awaited<ReturnType<typeof setup>>;
async function save(db:Db,{tipo='permesso',absence=2,work=6,op=crypto.randomUUID(),old=null,version=null,oldVersion=null}:{tipo?:string;absence?:number;work?:number;op?:string;old?:string|null;version?:string|null;oldVersion?:string|null}={}) {
 return db.query(`select hr_salva_assenza_presenze($1,$2,$3,$4,$5,$6,$7,'Prova presenza con assenza',$8,$9,$10) id`,[company,profile,day,op,tipo,absence,work,version,old,oldVersion]);
}
async function state(db:Db) {
 const g=(await db.query<{updated_at:string;ore_lavorate:string;stato:string;anomalia:boolean}>('select updated_at::text,ore_lavorate,stato,anomalia from hr_giornate')).rows[0];
 const r=(await db.query<{id:string;updated_at:string;consumo_ferie:string}>('select id,updated_at::text,consumo_ferie from hr_richieste where stato=\'approvata\'')).rows[0];
 return {g,r};
}
async function balances(db:Db) {
 const r=(await db.query<{registro:RigaRegistro<MovimentoEdile>[]}>(`select hr_leggi_registro_personale($1,$2) registro`,[company,profile])).rows[0].registro;
 return saldiEdili(r.filter(x=>x.tipo==='movimento'),'2026-12-10').map(x=>x.residuo);
}
it('saves 6 worked + 2 paid once, replaces with 4 leave and refunds it on cancellation',async()=>{
 const db=await setup();try {
 const op=crypto.randomUUID();await save(db,{op});await save(db,{op});
 expect(await balances(db)).toEqual([2400,2280]);
 let s=await state(db);expect(s.g).toMatchObject({ore_lavorate:'6',stato:'permesso',anomalia:false});
 expect((await db.query('select count(*)::int n from hr_richieste')).rows[0]).toEqual({n:1});
 await save(db,{tipo:'ferie',absence:4,work:4,old:s.r.id,oldVersion:s.r.updated_at,version:s.g.updated_at});
 s=await state(db);expect(s.g.ore_lavorate).toBe('4');expect(await balances(db)).toEqual([2160,2400]);
 const ctx=(await db.query<{c:{registro:{tipo:string;revisione:number}[]}}>('select hr_contesto_assenza_presenze($1,$2,$3) c',[company,profile,day])).rows[0].c;
 expect(ctx.registro.filter(x=>x.tipo==='movimento'&&x.revisione===0)).toHaveLength(1);
 await save(db,{tipo:'annulla',absence:0,work:4,old:s.r.id,oldVersion:s.r.updated_at,version:s.g.updated_at});
 expect((await state(db)).g).toMatchObject({ore_lavorate:'4',stato:'presente'});expect(await balances(db)).toEqual([2400,2400]);
 expect((await db.query("select count(*)::int n from hr_richieste where stato='approvata'")).rows[0]).toEqual({n:0});
 }finally{await db.close();}
},30000);
it('rolls back replacement when the balance is insufficient and rejects stale versions, closed months and read-only users',async()=>{
 const db=await setup();try {
 await save(db);const s=await state(db);
 await db.exec("update hr_personale_registro set dati=jsonb_set(dati,'{giorni,0,minuti}','60') where dati->>'causale'='ferie'");
 await expect(save(db,{tipo:'ferie',absence:4,work:4,old:s.r.id,oldVersion:s.r.updated_at,version:s.g.updated_at})).rejects.toThrow('Saldo in ore insufficiente');
 expect((await state(db)).r.id).toBe(s.r.id);
 await expect(save(db,{absence:8,work:8,version:s.g.updated_at})).rejects.toThrow('superano');
 await expect(save(db)).rejects.toThrow('giornata è cambiata');
 await db.exec(`insert into hr_chiusure_mensili values('${company}','2026-04-01','chiuso')`);
 await expect(save(db,{version:s.g.updated_at})).rejects.toThrow('Mese HR chiuso');
 await db.exec("set test.readonly='true'");await expect(save(db)).rejects.toThrow('non autorizzata');
 }finally{await db.close();}
},30000);
it('uses exact fractional legacy days and restores the original balance; rejects duplicate and holiday requests',async()=>{
 const db=await setup();try {
 await db.exec("delete from hr_personale_registro;update hr_profili set ferie_residue=20,permessi_residui_ore=30");
 await save(db,{tipo:'ferie',absence:2,work:6});let s=await state(db);
 expect(Number(s.r.consumo_ferie)).toBe(.25);
 expect(Number((await db.query<{ferie_residue:string}>('select ferie_residue from hr_profili')).rows[0].ferie_residue)).toBe(19.75);
 await expect(save(db,{version:s.g.updated_at})).rejects.toThrow('già una richiesta');
 await save(db,{tipo:'annulla',absence:0,work:6,old:s.r.id,oldVersion:s.r.updated_at,version:s.g.updated_at});
 expect(Number((await db.query<{ferie_residue:string}>('select ferie_residue from hr_profili')).rows[0].ferie_residue)).toBe(20);
 s=await state(db);await db.exec(`insert into hr_festivita values('${company}','${day}',false)`);
 await expect(save(db,{version:s.g.updated_at})).rejects.toThrow('Nessuna ora prevista');
 }finally{await db.close();}
},30000);
