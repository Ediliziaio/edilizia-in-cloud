// affida_righe (migrazione in attesa 20300214090000): reinvio, concorrenza, residui, prezzi, permessi.
// La parte SAL della migrazione si prova in sal.test.mjs.
import assert from 'node:assert/strict';
import { database, conAffidaRighe, id, order, voce, user } from './database.mjs';
const db = await database();
let n = 0;
const ok = (a, b) => { assert.deepEqual(a, b); n++; };
const affida = (righe) => db.query('select public.affida_righe($1,$2::jsonb) as r', [order, JSON.stringify(righe)]).then(x => x.rows[0].r);
const rifiuta = async (righe, code, controlla) => {
  await assert.rejects(affida(righe), e => { assert.equal(e.code, code, e.message); controlla?.(e); return true; }); n++;
};
const stato = async () => (await db.query('select voce_id,subappaltatore_id s,quantita::float8 q,prezzo_unitario::float8 p from subappalto_affidamenti order by voce_id,subappaltatore_id')).rows;
const A = id(30), B = id(31), C = id(32), rec = id(21);
try {
  // Difetto d'origine: affida_voci raddoppia al reinvio. Resta qui come prova del perché.
  await db.exec('begin; set local role authenticated');
  for (let i = 0; i < 2; i++) await db.query('select affida_voci($1,$2,$3::jsonb)', [order, A, JSON.stringify([{ voce_id: voce, quantita: 35 }])]);
  ok((await stato())[0].q, 70);
  await db.exec('rollback');

  await conAffidaRighe(db);
  await conAffidaRighe(db); // idempotente
  await db.exec('set role authenticated');
  // Caso B: 60 m² a A e 40 a B sulla stessa voce (100), prezzi per riga.
  const primo = [
    { voce_id: rec, subappaltatore_id: A, quantita: 60, prezzo: 22, gia_affidata: 0, gia_ditta: 0 },
    { voce_id: rec, subappaltatore_id: B, quantita: 40, prezzo: 25, gia_affidata: 0, gia_ditta: 0 }];
  ok(await affida(primo), { affidate: 2, gia_registrata: false });
  ok((await stato()).map(r => r.q * r.p), [1320, 1000]);
  // Stesso invio dopo una risposta persa: niente di nuovo.
  ok(await affida(primo), { affidate: 2, gia_registrata: true });
  ok((await stato()).map(r => r.q), [60, 40]);
  // Un metro in più: rifiutato con il residuo.
  await rifiuta([{ voce_id: rec, subappaltatore_id: C, quantita: 1, prezzo: 20, gia_affidata: 100, gia_ditta: 0 }], '23514',
    e => assert.equal(JSON.parse(e.detail).residuo, 0));

  // Concorrenza sugli ultimi 10: due schermate hanno visto 290 affidati su 300.
  await affida([{ voce_id: voce, subappaltatore_id: A, quantita: 290, prezzo: 10, gia_affidata: 0, gia_ditta: 0 }]);
  await affida([{ voce_id: voce, subappaltatore_id: B, quantita: 10, prezzo: 11, gia_affidata: 290, gia_ditta: 0 }]);
  await rifiuta([{ voce_id: voce, subappaltatore_id: C, quantita: 10, prezzo: 12, gia_affidata: 290, gia_ditta: 0 }], '40001',
    e => assert.deepEqual(JSON.parse(e.detail), { voce_id: voce, attivita: '', residuo: 0 }));
  ok((await stato()).filter(r => r.voce_id === voce).reduce((t, r) => t + r.q, 0), 300);

  // Tutto o niente: la seconda riga sbaglia, la prima non resta scritta.
  const prima = await stato();
  await rifiuta([
    { voce_id: voce, subappaltatore_id: C, quantita: 300, prezzo: 1, attivita: 'Noleggio', gia_affidata: 0, gia_ditta: 0 },
    { voce_id: rec, subappaltatore_id: C, quantita: 5, prezzo: 1, gia_affidata: 100, gia_ditta: 0 }], '23514');
  ok(await stato(), prima);

  // Prezzo mancante resta vuoto, non zero; zero è zero.
  await affida([{ voce_id: voce, subappaltatore_id: C, quantita: 100, attivita: 'Noleggio', gia_affidata: 0, gia_ditta: 0 },
    { voce_id: voce, subappaltatore_id: B, quantita: 100, prezzo: 0, attivita: 'Noleggio', gia_affidata: 0, gia_ditta: 0 }]);
  ok((await db.query("select prezzo_unitario::float8 p from subappalto_affidamenti where attivita='Noleggio' order by subappaltatore_id")).rows, [{ p: 0 }, { p: null }]);
  // Anche senza attività: il listino propone 10, ma se la riga è senza prezzo resta senza.
  await db.query('select affidamento_togli(array(select id from subappalto_affidamenti where voce_id=$1))', [rec]);
  await affida([{ voce_id: rec, subappaltatore_id: A, quantita: 10, gia_affidata: 0, gia_ditta: 0 }]);
  ok((await stato()).find(r => r.voce_id === rec).p, null);
  // Quota in bozza con altro prezzo: non si riprezzano i metri già affidati.
  await rifiuta([{ voce_id: rec, subappaltatore_id: A, quantita: 5, prezzo: 9, gia_affidata: 10, gia_ditta: 10 }], '23514', e => assert.match(e.message, /altro prezzo/));
  // Stessa ditta due volte, voce o ditta di altri, dati incompleti.
  const base = { voce_id: rec, subappaltatore_id: B, quantita: 5, prezzo: 9, gia_affidata: 10, gia_ditta: 0 };
  await rifiuta([base, base], '22023');
  await rifiuta([{ ...base, voce_id: id(22), gia_affidata: 0 }], '22023');
  await rifiuta([{ ...base, subappaltatore_id: id(33) }], '22023');
  await rifiuta([{ ...base, quantita: 0 }], '22023');
  await rifiuta([{ ...base, prezzo: 1.234 }], '22023');
  await rifiuta([{ ...base, gia_affidata: undefined }], '22023');
  await rifiuta([], '22023');
  // Chi non ha i permessi.
  await db.exec(`reset role; set test.uid='${id(91)}'; set role authenticated`);
  await rifiuta([base], '42501');
  await db.exec(`reset role; set test.uid='${user}'`);
  ok((await db.query("select has_function_privilege('anon','public.affida_righe(uuid,jsonb)','execute') a, prosecdef d from pg_proc where proname='affida_righe'")).rows, [{ a: false, d: false }]);
  console.log(`${n} verifiche superate: affida_righe.`);
} catch (e) { console.error(e.message, e.where ?? '', e.stack); process.exitCode = 1; }
finally { await db.close(); }
