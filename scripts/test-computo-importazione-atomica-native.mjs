/** Test isolato, nessuna URL remota: due sessioni PostgreSQL17 con sole fixture sintetiche. */
import assert from 'node:assert/strict';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';
import { setup, save, ids, identity, row } from '../src/test/fixtures/computo-importazione-fixture.mjs';
const cluster=startQaCluster(),a=cluster.connect(),b=cluster.connect();let pass=0;
try {
 await setup(a);await identity(b);
 await a.exec('begin');await save(a);
 let settled=false;const waiting=save(b,{request:'d3000000-0000-4000-a000-000000000008'}).then(r=>{settled=true;return r;});
 const query=await a.query('select pg_backend_pid() pid');
 const deadline=Date.now()+5000;let waitingOnLock=false;
 while(Date.now()<deadline) {
  const r=await a.query(`select exists(select 1 from pg_locks where pid<>$1 and locktype='advisory' and not granted) waiting`,[query.rows[0].pid]);
  if(r.rows[0].waiting){waitingOnLock=true;break;}await new Promise(r=>setTimeout(r,20));
 }
 assert.equal(waitingOnLock,true,'la seconda connessione deve attendere il lock advisory reale');assert.equal(settled,false);
 await a.exec('commit');assert.equal((await waiting).riusato,true);pass++;
 assert.equal((await a.query('select count(*)::int n from public.computo_uploads')).rows[0].n,1);pass++;
 assert.equal((await a.query('select count(*)::int n from public.computo_voci_misure')).rows[0].n,1);pass++;
 // Stessa richiesta, payload diverso: aspetta il commit, poi rifiuta senza mutare i figli.
 await a.exec('begin');await a.query('select pg_advisory_xact_lock(hashtextextended($1,2811))',[`${ids.company}:${ids.order}`]);
 const conflict=save(b,{rows:[row({quantita:11})]}).then(()=>null,e=>e);
 await a.exec('commit');assert.equal((await conflict)?.code,'PT409');pass++;
 assert.equal((await a.query('select quantita from public.computo_voci_estratte')).rows[0].quantita,'10.0000');pass++;
 console.log(JSON.stringify({pass,total:5,database:'PostgreSQL17 isolato',auth:'confine sintetico',businessData:false}));
} finally { await Promise.all([a.close(),b.close()]);cluster.stop(); }
