import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
const company="10000000-0000-4000-8000-000000000001", profile="10000000-0000-4000-8000-000000000002", req="10000000-0000-4000-8000-000000000003";
import {setup} from "../fixtures/hrSaldoUnicoSetup";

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
