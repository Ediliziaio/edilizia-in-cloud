// Caso F con sessioni PostgreSQL vere (non PGlite, che ha una connessione sola): istanza temporanea, solo su socket.
// Serve PostgreSQL 17 installato: `node dev/multi-subappaltatori/concorrenza.test.mjs`. Niente rete, tutto cancellato alla fine.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { database, conAffidaRighe, id as ia, order, voce, user } from './database.mjs';
import { databaseSal, conOrigine, conAcconto, id as is, az, ordine, scheda, utente } from './database-sal.mjs';

const bin = process.env.PG_BIN ?? '/opt/homebrew/opt/postgresql@17/bin';
process.env.LC_ALL = 'C'; // su macOS il server non parte senza una lingua valida
const dir = mkdtempSync(join(tmpdir(), 'eic-f-'));
const conn = ['-h', dir, '-p', '54999', '-U', 'prova', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'];
const sessione = (dbn, sql) => new Promise(ok => {
  const p = spawn(join(bin, 'psql'), [...conn, '-v', 'VERBOSITY=verbose', '-d', dbn]); let out = '', err = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
  p.on('close', c => ok({ bene: c === 0, out: out.trim(), codice: err.match(/ERROR:\s+(\w{5}):/)?.[1], err })); p.stdin.end(sql);
});
// Lo stesso SQL del laboratorio in memoria, ricopiato su PostgreSQL vero.
async function copia(nome, prepara) {
  const righe = [], exec = PGlite.prototype.exec;
  PGlite.prototype.exec = function (s, ...a) { righe.push(s); return exec.call(this, s, ...a); };
  try { await (await prepara()).close(); } finally { PGlite.prototype.exec = exec; }
  const f = join(dir, nome + '.sql'); // I ruoli valgono per tutta l'istanza: la seconda copia li trova già.
  writeFileSync(f, righe.join('\n;\n').replace(/create role (\w+);/g, (r, ruolo) => `do $r$ begin if not exists(select 1 from pg_roles where rolname='${ruolo}') then ${r} end if; end $r$;`));
  execFileSync(join(bin, 'createdb'), ['-h', dir, '-p', '54999', '-U', 'prova', nome]);
  execFileSync(join(bin, 'psql'), [...conn, '-d', nome, '-f', f], { stdio: ['ignore', 'ignore', 'pipe'] });
}
let n = 0; const ok = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const come = u => `set test.uid='${u}'; set role authenticated; begin;`;
// Ogni sessione tiene aperta la transazione mezzo secondo: la seconda arriva mentre la prima non ha finito.
const insieme = (dbn, u, ...sql) => Promise.all(sql.map(s => sessione(dbn, `${come(u)} ${s}; select pg_sleep(0.5); commit;`)));
const valore = async (dbn, sql) => { const r = await sessione(dbn, sql); assert.ok(r.bene, r.err); return r.out; };
try {
  execFileSync(join(bin, 'initdb'), ['-D', join(dir, 'd'), '-U', 'prova', '-A', 'trust', '--locale=C', '-E', 'UTF8'], { stdio: 'ignore' });
  execFileSync(join(bin, 'pg_ctl'), ['-D', join(dir, 'd'), '-w', '-o', `-c listen_addresses='' -k ${dir} -p 54999 -c fsync=off`, '-l', join(dir, 'log'), 'start'], { stdio: 'ignore' });
  await copia('righe', async () => { const d = await database(); await conAffidaRighe(d); return d; });
  await copia('sal', async () => { const d = await databaseSal(); await conOrigine(d); await conAcconto(d); return d; });

  // Ultimi 10 m²: due persone, due ditte, nello stesso istante.
  const riga = (ditta, q, gia) => `select public.affida_righe('${order}','${JSON.stringify([{ voce_id: voce, subappaltatore_id: ditta, quantita: q, prezzo: 10, comprende: 'posa', attivita: '', gia_affidata: gia, gia_ditta: 0 }])}'::jsonb)`;
  ok((await insieme('righe', user, riga(ia(30), 290, 0)))[0].bene, true);
  const due = await insieme('righe', user, riga(ia(31), 10, 290), riga(ia(32), 10, 290));
  ok(due.filter(r => r.bene).length, 1, due.map(r => r.err).join());
  ok(due.find(r => !r.bene).codice, '40001');
  ok(Number(await valore('righe', `select sum(quantita) from subappalto_affidamenti where voce_id='${voce}'`)), 300);

  const C = is(40), Q = is(41), V = is(42), S = is(50), M = is(51), P = is(47);
  const voci = JSON.stringify([{ id: V, descrizione: 'Intonaco', base: 'misura', unita: 'm²', quantita: 60, prezzo: 22 }]);
  await valore('sal', `insert into contratti_subappalto(id,company_id,order_id,subappaltatore_id,numero_contratto,importo_contrattuale,ritenuta_garanzia_pct) values('${C}','${az}','${ordine}','${scheda}','S-1',1320,5),('${P}','${az}','${ordine}','${scheda}','S-2',1000,5);
    ${come(utente)} select subappalto_quadro_registra('${az}','${C}','${Q}','${voci}'::jsonb,'sal_periodici',30,'Quadro di prova',1320); commit;`);
  const mis = `select subappalto_misura_registra('${az}','${Q}','${V}','${M}',current_date,25,'Rilievo in cantiere')`;
  await insieme('sal', utente, mis, mis);
  ok(Number(await valore('sal', `select count(*) from subappalto_misure`)), 1, 'misura doppia');
  await valore('sal', `${come(utente)} select subappalto_misura_verifica('${az}','${M}',1,25,'Misura verificata'); commit;`);
  const emetti = s => `select subappalto_sal_da_misure('${az}','${C}','${s}',array['${M}']::uuid[],current_date,5,null)`;
  const sal = await insieme('sal', utente, emetti(S), emetti(is(52)));
  ok(sal.filter(r => r.bene).length, 1, 'stessa misura in due SAL');
  const emesso = await valore('sal', `select id from sal_subappaltatori where contratto_id='${C}'`);
  const paga = (req, i) => `select registra_pagamento_sal_sub('${emesso}','${req}',${i},current_date,'bonifico',null,null,null)`;
  await insieme('sal', utente, paga(is(60), 200), paga(is(60), 200));
  ok(Number(await valore('sal', `select sum(importo) from sal_sub_pagamenti`)), 200, 'stesso pagamento inviato due volte');
  const r = await insieme('sal', utente, paga(is(61), 322.5), paga(is(62), 322.5)); // netto 522,50 − 200
  ok(r.filter(x => x.bene).length, 1, r.map(x => x.err).join());
  ok(Number(await valore('sal', `select sum(importo) from sal_sub_pagamenti`)), 522.5);
  // Due persone preparano un SAL insieme: numeri diversi, nessuno perso.
  const prep = s => `select sal_sub_prepara('${az}','${P}','${s}',current_date,100,5,'preparato_impresa','ricevuto',null,null)`;
  const pr = await insieme('sal', utente, prep(is(70)), prep(is(71)), prep(is(72)));
  ok(pr.map(x => x.bene), [true, true, true], pr.map(x => x.err).join());
  ok(await valore('sal', `select string_agg(numero_sal::text,',' order by numero_sal) from sal_subappaltatori where contratto_id='${P}'`), '1,2,3');
  console.log(`PASS · ${n} verifiche con sessioni PostgreSQL simultanee`);
} finally {
  try { execFileSync(join(bin, 'pg_ctl'), ['-D', join(dir, 'd'), '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } catch { /* mai partito */ }
  rmSync(dir, { recursive: true, force: true });
}
