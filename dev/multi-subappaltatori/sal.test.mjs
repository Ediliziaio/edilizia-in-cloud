// Casi C, D, E e numerazione, con attesi scritti a mano (sezione 07 dell'incarico).
import assert from 'node:assert/strict';
import { databaseSal, conOrigine, conAcconto, id, az, ordine, ordine2, scheda, utente, estraneo, lettore } from './database-sal.mjs';
const db = await databaseSal();
let n = 0;
const ok = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const uno = async (sql, p) => (await db.query(sql, p)).rows[0];
const no = async (f, code, re) => { await assert.rejects(f, e => { if (code) assert.equal(e.code, code, e.message); if (re) assert.match(e.message, re); return true; }); n++; };
const come = u => db.exec(`reset role; set test.uid='${u}'; set role authenticated`);
const contratto = (c, importo, extra = {}) => db.query(`insert into contratti_subappalto(id,company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,ritenuta_garanzia_pct,acconto_importo,acconto_recupero_pct)
  values($1,$2,$3,$4,$5,'Lavori di prova',$6,5,$7,$8)`, [c, az, extra.ordine ?? ordine, scheda, 'SUB-' + c.slice(-2), importo, extra.acconto ?? 0, extra.pct ?? null]);
const quadro = (c, q, voci, importo) => db.query(`select subappalto_quadro_registra($1,$2,$3,$4::jsonb,'sal_periodici',30,'Quadro lavori di prova',$5)`, [az, c, q, JSON.stringify(voci), importo]);
let prog = 100;
const misura = async (q, v, quanto) => {
  const m = id(++prog);
  await db.query(`select subappalto_misura_registra($1,$2,$3,$4,current_date,$5,'Rilievo in cantiere')`, [az, q, v, m, quanto]);
  await db.query(`select subappalto_misura_verifica($1,$2,1,$3,'Misura verificata')`, [az, m, quanto]);
  return m;
};
const salMisure = (c, s, mis) => uno(`select subappalto_sal_da_misure($1,$2,$3,$4::uuid[],current_date,5,null) r`, [az, c, s, mis]).then(x => x.r);
const sal = s => uno(`select numero_sal n,importo_lordo::float8 lordo,ritenuta_importo::float8 rit,acconto_recuperato::float8 acc,importo_netto::float8 netto,coalesce(pagato_registrato,0)::float8 pagato,stato,origine,creato_da from sal_subappaltatori where id=$1`, [s]);
const paga = (s, req, imp, costo = null, esistente = null) => uno(`select registra_pagamento_sal_sub($1,$2,$3,current_date,'bonifico',null,$4,$5) r`, [s, req, imp, costo, esistente]).then(x => x.r);
const maturato = async () => Number((await uno('select private.sal_sub_da_fatturare($1)::float8 v', [ordine])).v);
const fatturato = async () => Number((await uno(`select coalesce(sum(cc.amount),0)::float8 v from company_costs cc where order_id=$1`, [ordine])).v);
const A = id(40), QA = id(41), VA = id(42), S1 = id(50), S2 = id(51);
try {
  await contratto(A, 1320, { acconto: 100, pct: 100 });
  // Acconto di 100 fatturato e pagato prima del primo SAL.
  await db.query(`insert into company_costs values($1,$2,'Fattura acconto',100,0,false,null,$3,null)`, [id(60), az, ordine]);
  await db.query(`insert into fatture_ricevute(company_id,contratto_subappalto_id,company_cost_id,numero_fattura,imponibile_totale,totale_documento,subappalto_acconto) values($1,$2,$3,'ACC-1',100,100,true)`, [az, A, id(60)]);
  await db.query(`select registra_pagamento_costo($1,$2,100)`, [id(60), id(61)]);

  await quadro(A, QA, [{ id: VA, descrizione: 'Intonaco', base: 'misura', unita: 'm²', quantita: 60, prezzo: 22 }], 1320);
  // Il difetto, prima della correzione: il pagamento dell'acconto è proposto per il SAL.
  await conOrigine(db);
  await db.exec('begin');
  const mPrima = await misura(QA, VA, 25); await salMisure(A, S1, [mPrima]);
  const prima = (await uno('select pagamenti_sal_candidati($1) r', [S1])).r;
  ok(prima.pagamenti.map(p => Number(p.disponibile)), [100], 'prima: acconto proposto');
  await paga(S1, id(62), 100, null, prima.pagamenti[0].id);
  ok((await sal(S1)).netto - (await sal(S1)).pagato, 322.5, 'prima: 100 euro scalati due volte');
  await db.exec('rollback');
  await conOrigine(db); await conAcconto(db); await conAcconto(db);
  await come(utente);

  // ── Caso C ──
  const m1 = await misura(QA, VA, 25);
  const r1 = await salMisure(A, S1, [m1]);
  ok(r1.numero_sal, 1);
  ok(await sal(S1), { n: 1, lordo: 550, rit: 27.5, acc: 100, netto: 422.5, pagato: 0, stato: 'verificato', origine: 'da_misure', creato_da: utente });
  ok((await salMisure(A, S1, [m1])).gia_registrato, true); // doppio invio
  // Costo della commessa: SAL 550, di cui 100 già arrivati con la fattura d'acconto. Il totale resta 550.
  ok([await maturato(), await fatturato()], [450, 100]);
  const cand = (await uno('select pagamenti_sal_candidati($1) r', [S1])).r;
  ok(cand, { documenti: [], pagamenti: [] }, 'dopo: l’acconto non paga il SAL');
  await no(() => paga(S1, id(63), 100, id(60)), null, /non appartenente/);
  const pn = await uno(`select id from prima_nota_entries where cost_id=$1`, [id(60)]);
  await no(() => paga(S1, id(64), 100, null, pn.id), null, /non appartenente/);
  ok((await paga(S1, id(65), 200)).residuo, 222.5);
  ok((await paga(S1, id(65), 200)).gia_registrato, true); // stesso invio: nessuna seconda uscita
  ok((await sal(S1)).pagato, 200);
  await no(() => paga(S1, id(66), 222.51), null, /superiore al residuo/);
  // Arriva la fattura del SAL (450 = 550 − 100 di acconto già fatturato): il costo resta 550.
  await db.exec('reset role');
  await db.query(`insert into company_costs values($1,$2,'Fattura SAL 1',450,0,false,null,$3,null)`, [id(67), az, ordine]);
  await db.query(`insert into fatture_ricevute(company_id,contratto_subappalto_id,sal_subappaltatore_id,company_cost_id,numero_fattura,imponibile_totale,totale_documento) values($1,$2,$3,$4,'F-1',450,450)`, [az, A, S1, id(67)]);
  ok(await maturato() + await fatturato(), 550, 'costo maturato invariato dopo la fattura');
  await come(utente);

  // ── Caso D ──
  const m2 = await misura(QA, VA, 20);
  await salMisure(A, S2, [m2]);
  const d2 = await sal(S2);
  ok([d2.n, d2.lordo, d2.rit, d2.acc, d2.netto], [2, 440, 22, 0, 418]);
  const cum = await uno(`select sum(importo_lordo)::float8 l,sum(ritenuta_importo)::float8 r,(1320-sum(importo_lordo))::float8 residuo from sal_subappaltatori where contratto_id=$1`, [A]);
  ok(cum, { l: 990, r: 49.5, residuo: 330 });
  ok(Number((await uno(`select sum(importo)::float8 v from ritenute_garanzia where contratto_id=$1 and stato='trattenuta'`, [A])).v), 49.5);
  ok(cum.residuo + 1000, 1330); ok(cum.l + cum.residuo + 1000, 2320); // ditta B ancora da eseguire
  // 16 m² quando ne restano 15, e una misura già contabilizzata.
  await no(() => misura(QA, VA, 16), '23514');
  await no(() => salMisure(A, id(52), [m1]), null, /già contabilizzata/);
  // Quadro presente: il SAL a importo non passa, nemmeno da «Prepara».
  const prepara = (c, s, lordo, origine = 'preparato_impresa', x = {}) => uno(`select sal_sub_prepara($1,$2,$3,current_date,$4,5,$5,$6,$7,$8) r`, [az, c, s, lordo, origine, x.stato ?? 'ricevuto', x.numero ?? null, x.note ?? null]).then(y => y.r);
  await no(() => prepara(A, id(53), 100), '23514', /Lavori e quantità/);

  // ── Caso E ── a corpo 10.000: 30%, poi 55%.
  const E = id(44), QE = id(45), VE = id(46);
  await db.exec('reset role'); await contratto(E, 10000); await come(utente);
  await quadro(E, QE, [{ id: VE, descrizione: 'Impianto a corpo', base: 'corpo', unita: 'quota', quantita: 1, prezzo: 10000 }], 10000);
  await salMisure(E, id(54), [await misura(QE, VE, 0.30)]);
  await salMisure(E, id(55), [await misura(QE, VE, 0.25)]);
  ok([(await sal(id(54))).lordo, (await sal(id(55))).lordo], [3000, 2500]);
  ok(Number((await uno(`select (10000-sum(importo_lordo))::float8 v from sal_subappaltatori where contratto_id=$1`, [E])).v), 4500);

  // Variante +1.000. In attesa non tocca il contratto: residuo 4.500 come sopra, e sull'impianto resta solo il 45%.
  await no(() => misura(QE, VE, 0.46), '23514');
  // Approvata: 11.000, nuova revisione del quadro con la sua voce, SAL già emessi invariati, residuo 5.500.
  await uno(`select subappalto_variante_registra($1,$2,11000,0,'Opere aggiuntive approvate') r`, [az, E]);
  const q2 = await uno(`select id,revisione,voci from subappalto_quadri_lavori where contratto_id=$1 order by revisione desc limit 1`, [E]);
  ok([q2.revisione, q2.voci.map(v => Number(v.importo))], [2, [10000, 1000]]);
  ok([(await sal(id(54))).lordo, (await sal(id(55))).lordo], [3000, 2500]);
  const resta = () => uno(`select (c.importo_contrattuale-(select sum(importo_lordo) from sal_subappaltatori where contratto_id=c.id))::float8 v from contratti_subappalto c where id=$1`, [E]).then(x => x.v);
  ok(await resta(), 5500);
  await salMisure(E, id(72), [await misura(q2.id, q2.voci[1].id, 1)]);
  ok([(await sal(id(72))).lordo, await resta()], [1000, 4500]);
  await no(() => misura(q2.id, VE, 0.46), '23514'); // il già eseguito vale anche nella revisione nuova

  // ── Ditta senza accesso, due commesse, contratto senza quadro: lo prepara l'impresa ──
  const P = id(47), P2 = id(48);
  await db.exec('reset role'); await contratto(P, 1000); await contratto(P2, 500, { ordine: ordine2 }); await come(utente);
  ok((await prepara(P, id(56), 300)).numero_sal, 1);
  ok((await prepara(P, id(56), 300)).gia_registrato, true);
  await no(() => prepara(P, id(56), 300, 'ricevuto_dalla_ditta'), '23505');
  ok((await prepara(P, id(57), 200, 'ricevuto_dalla_ditta')).numero_sal, 2); // stesso momento, numero dal server
  ok((await prepara(P2, id(58), 100)).numero_sal, 1); // l'altra commessa ha la sua numerazione
  const p = await sal(id(56)); ok([p.stato, p.origine, p.creato_da], ['ricevuto', 'preparato_impresa', utente]);
  ok((await sal(id(57))).origine, 'ricevuto_dalla_ditta');
  await no(() => prepara(P, id(59), 501), '23514');
  await no(() => prepara(P, id(59), 50, 'firmato_dalla_ditta'), '22023');
  await no(() => paga(id(56), id(68), 10), null, /Approva il SAL/);
  // Origine e autore non si riscrivono, nemmeno con una modifica diretta.
  await db.query(`update sal_subappaltatori set origine='ricevuto_dalla_ditta',creato_da=null where id=$1`, [id(56)]);
  ok([(await sal(id(56))).origine, (await sal(id(56))).creato_da], ['preparato_impresa', utente]);
  // La versione vecchia dell'app continua a registrare: origine non indicata, e non eredita quella precedente.
  await db.query(`select sal_sub_registra_con_garanzia($1,$2,$3,3,current_date,10,5,'ricevuto',null)`, [az, P, id(71)]);
  ok((await sal(id(71))).origine, null);
  // Chi non può.
  await come(estraneo); await no(() => prepara(P, id(72), 10), '42501');
  await come(lettore); await no(() => prepara(P, id(72), 10), '42501');
  await db.exec('reset role');
  ok((await uno(`select has_function_privilege('anon','sal_sub_prepara(uuid,uuid,uuid,date,numeric,numeric,text,text,integer,text)','execute') v`)).v, false);
  console.log(`${n} verifiche superate: casi C, D, E, acconto, numerazione, origine e permessi del SAL.`);
} catch (e) { console.error(e.message, e.where ?? '', (e.stack ?? '').split('\n').filter(r => r.includes('sal.test')).join('\n')); process.exitCode = 1; }
finally { await db.close(); }
