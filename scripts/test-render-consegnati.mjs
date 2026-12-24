// Un render consegnato resta pagato: quando un tentativo successivo sulla stessa sessione fallisce torna solo il
// credito di quel tentativo. PostgreSQL locale (WASM): nessun accesso alla produzione.
//
//   node scripts/test-render-consegnati.mjs                      le prove
//   node scripts/test-render-consegnati.mjs --senza-correzione   le stesse sul codice di prima: devono cadere
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creaDatabase, MODULI, ultimaDefinizione } from './render-crediti-db.mjs';

const corretto = !process.argv.includes('--senza-correzione');
const db = await creaDatabase({ corretto });
const uno = async (sql, parametri = []) => (await db.query(sql, parametri)).rows[0];
const INFISSI = MODULI[0];
const STANZA = MODULI.find(([t]) => t === 'render_stanza_sessions');

/** Un'azienda con 10 crediti e una sessione: i passi sono quelli delle edge function, nello stesso ordine. */
async function scena(modulo, { illimitata = false } = {}) {
  const [tabella, stato, consegnato, fallito, riparte] = modulo;
  const azienda = randomUUID(), sessione = randomUUID(), utente = randomUUID();
  await db.query('INSERT INTO render_credits VALUES ($1,10,0,$2,now())', [azienda, illimitata]);
  await db.query(`INSERT INTO ${tabella}(id,company_id,created_by,${stato}) VALUES ($1,$2,$3,$4)`, [sessione, azienda, utente, riparte]);
  const s = {
    azienda, sessione, utente,
    rimborsa: async () => (await uno('SELECT refund_render_credit_all($1,$2,$3) r', [azienda, sessione, { source: 'prova' }])).r,
    addebita: async () => (await uno('SELECT deduct_render_credit_v3($1,$2,$3,$4) r', [azienda, sessione, utente, { vertical: tabella }])).r,
    presa: async () => (await uno(
      tabella === 'render_sessions' ? 'SELECT claim_render_session($1,170,true) r'
        : tabella === 'render_bagno_sessions' ? 'SELECT claim_render_bagno_session($1,170) r'
        : `SELECT claim_render_vertical_session('${tabella}',$1,170) r`, [sessione])).r,
    /** Presa in carico, rimborso del tentativo morto se c'è, addebito. `inclusa`: la correzione gratuita. */
    avvia: async ({ inclusa = false } = {}) => {
      const presa = await s.presa();
      assert.equal(presa.claimed, true, `presa in carico: ${presa.reason}`);
      if (presa.stale_takeover) await s.rimborsa();
      if (!inclusa) assert.equal((await s.addebita()).status, 'ok');
      return presa;
    },
    consegna: () => db.query(`UPDATE ${tabella} SET ${stato}=$2, processing_completed_at=clock_timestamp() WHERE id=$1`, [sessione, consegnato]),
    fallisce: async () => {
      const r = await s.rimborsa();
      await db.query(`UPDATE ${tabella} SET ${stato}=$2, processing_completed_at=clock_timestamp() WHERE id=$1`, [sessione, fallito]);
      return r;
    },
    /** La pagina che salva la nuova configurazione, coi permessi di chi è collegato. */
    riapre: async () => {
      await db.exec('SET ROLE authenticated');
      try { await db.query(`UPDATE ${tabella} SET ${stato}=$2 WHERE id=$1`, [sessione, riparte]); }
      finally { await db.exec('RESET ROLE'); }
    },
    /** Il server si è spento a metà lavoro: la sessione resta «in lavorazione» da `minuti`. */
    siBlocca: (minuti) => db.query(`UPDATE ${tabella} SET processing_started_at=now()-make_interval(mins=>$2) WHERE id=$1`, [sessione, minuti]),
    riga: () => uno(`SELECT ${stato} AS stato, error_message, processing_completed_at FROM ${tabella} WHERE id=$1`, [sessione]),
    saldo: async () => (await uno('SELECT balance FROM render_credits WHERE company_id=$1', [azienda])).balance,
    avviso: () => uno('SELECT title, body FROM notifications WHERE entity_id=$1', [sessione]),
  };
  return s;
}
const pulisci = async () => (await uno('SELECT sweep_stuck_render_sessions() n')).n;

const casi = [];
const caso = (nome, prova) => casi.push([nome, prova]);

for (const modulo of MODULI) {
  const nome = modulo[0];
  caso(`${nome}: consegnato, poi fallito: torna un credito solo`, async () => {
    const s = await scena(modulo);
    await s.avvia(); await s.consegna(); await s.riapre(); await s.avvia();
    assert.equal(await s.saldo(), 8);
    assert.equal((await s.fallisce()).refunded, 1);
    assert.equal(await s.saldo(), 9);
    assert.equal((await s.rimborsa()).refunded, 0, 'ripetere il rimborso non restituisce altro');
    // Un terzo giro sulla stessa sessione si comporta come il secondo.
    await s.riapre(); await s.avvia(); await s.fallisce();
    assert.equal(await s.saldo(), 9);
  });
  caso(`${nome}: il primo tentativo che fallisce torna intero`, async () => {
    const s = await scena(modulo);
    await s.avvia(); await s.fallisce();
    assert.equal(await s.saldo(), 10);
  });
  caso(`${nome}: ripresa di un lavoro bloccato dopo una consegna`, async () => {
    const s = await scena(modulo);
    await s.avvia(); await s.consegna(); await s.riapre(); await s.avvia(); await s.siBlocca(4);
    assert.equal((await s.avvia()).stale_takeover, true);
    assert.equal(await s.saldo(), 8, 'reso il tentativo morto, addebitato il nuovo');
    await s.consegna();
    assert.equal(await s.saldo(), 8, 'due render consegnati, due crediti');
  });
  caso(`${nome}: il cron chiude un lavoro bloccato dopo una consegna`, async () => {
    const s = await scena(modulo);
    await s.avvia(); await s.consegna(); await s.riapre(); await s.avvia(); await s.siBlocca(10);
    assert.equal(await pulisci(), 1);
    assert.equal((await s.riga()).stato, modulo[3]);
    assert.equal(await s.saldo(), 9);
    assert.equal(await pulisci(), 0);
  });
}

caso('consegnato, poi due tentativi interrotti senza rimborso: ne tornano due', async () => {
  const s = await scena(INFISSI);
  await s.avvia(); await s.consegna();
  await s.avvia(); await s.addebita();
  assert.equal((await s.fallisce()).refunded, 2);
  assert.equal(await s.saldo(), 9);
});

caso('un tentativo mai rimborsato prima della consegna non passa per consegnato', async () => {
  const s = await scena(INFISSI);
  await s.addebita(); // tentativo morto, e il suo rimborso non è riuscito
  await s.avvia(); await s.consegna();
  await s.avvia({ inclusa: true }); await s.consegna(); // la correzione inclusa non ha un consumo suo
  await s.avvia();
  assert.equal((await s.fallisce()).refunded, 2);
  assert.equal(await s.saldo(), 9);
});

caso('un tentativo sostituito che arriva tardi non fa pagare il render due volte', async () => {
  const s = await scena(INFISSI);
  await s.avvia(); await s.siBlocca(4);
  await s.avvia(); await s.consegna(); // consegna il primo
  await s.consegna(); // e poi il secondo
  assert.equal(await s.saldo(), 9);
  assert.equal((await s.rimborsa()).refunded, 0);
});

caso('correzione a pagamento fallita col ripristino del render di prima', async () => {
  const s = await scena(INFISSI);
  await s.avvia(); await s.consegna();
  const { processing_completed_at: prima } = await s.riga();
  const ripristina = () => db.query("UPDATE render_sessions SET status='completed', processing_completed_at=$2 WHERE id=$1", [s.sessione, prima]);
  for (let giro = 0; giro < 2; giro++) {
    await s.avvia(); await s.rimborsa(); await ripristina();
    assert.equal(await s.saldo(), 9);
  }
  // Anche se il ripristino arrivasse prima del rimborso: rimettere il render di prima non è una consegna.
  await s.avvia(); await ripristina();
  assert.equal((await s.rimborsa()).refunded, 1);
  assert.equal(await s.saldo(), 9);
});

caso('correzione inclusa interrotta: niente da restituire, e il cron non dice il contrario', async () => {
  const s = await scena(INFISSI);
  await s.avvia(); await s.consegna(); await s.avvia({ inclusa: true }); await s.siBlocca(10);
  assert.equal(await pulisci(), 1);
  assert.equal(await s.saldo(), 9);
  assert.doesNotMatch((await s.riga()).error_message, /credito/i);
  const avviso = await s.avviso();
  assert.doesNotMatch(`${avviso.title} ${avviso.body}`, /credito/i);
});

caso('il cron dice «credito rimborsato» solo quando è tornato', async () => {
  const reso = await scena(STANZA); await reso.avvia(); await reso.siBlocca(10);
  const illimitato = await scena(STANZA, { illimitata: true }); await illimitato.avvia(); await illimitato.siBlocca(10);
  assert.equal(await pulisci(), 2);
  assert.match((await reso.riga()).error_message, /Il credito è stato rimborsato/);
  assert.equal((await reso.avviso()).title, 'Render interrotto — credito rimborsato');
  assert.doesNotMatch((await illimitato.riga()).error_message, /credito/i);
  assert.equal((await illimitato.avviso()).title, 'Render interrotto');
});

caso('il cron lascia stare un render consegnato e riaperto, ma chiude un addebito rimasto appeso', async () => {
  const riaperta = await scena(INFISSI), appesa = await scena(INFISSI);
  await riaperta.avvia(); await riaperta.consegna(); await riaperta.riapre();
  await appesa.addebita();
  await db.query("UPDATE render_sessions SET created_at=now()-interval '20 minutes' WHERE id=ANY($1)", [[riaperta.sessione, appesa.sessione]]);
  assert.equal(await pulisci(), 1);
  assert.equal((await riaperta.riga()).stato, 'pending'); assert.equal(await riaperta.saldo(), 9);
  assert.equal((await appesa.riga()).stato, 'failed'); assert.equal(await appesa.saldo(), 10);
});

caso('crediti illimitati: si chiude solo il consumo fallito e il saldo non si muove', async () => {
  const s = await scena(INFISSI, { illimitata: true });
  await s.avvia(); await s.consegna(); await s.avvia();
  const r = await s.fallisce();
  assert.equal(r.refunded, 0); assert.equal(r.closed_consumes, 1);
  assert.equal(await s.saldo(), 10);
  assert.equal((await uno("SELECT count(*)::int n FROM render_credit_ledger WHERE session_id=$1 AND reason='refund'", [s.sessione])).n, 1);
});

caso('i crediti comprati tornano sul loro acquisto, solo quello del tentativo fallito', async () => {
  const s = await scena(INFISSI), acquisto = randomUUID();
  await db.query('INSERT INTO render_credit_purchases(id,company_id,credits_remaining,price_per_credit_eur) VALUES ($1,$2,5,0.4)', [acquisto, s.azienda]);
  await s.avvia(); await s.consegna(); await s.avvia(); await s.fallisce();
  assert.equal((await uno('SELECT credits_remaining n FROM render_credit_purchases WHERE id=$1', [acquisto])).n, 4);
  assert.equal(Number((await uno("SELECT sum(revenue_eur) n FROM render_credit_ledger WHERE session_id=$1", [s.sessione])).n), 0.4);
});

caso('render consegnati prima della correzione, senza segno: restano pagati', async () => {
  const s = await scena(INFISSI);
  await db.exec('ALTER TABLE render_sessions DISABLE TRIGGER USER');
  await s.avvia(); await s.consegna(); await s.avvia(); await s.consegna();
  await db.exec('ALTER TABLE render_sessions ENABLE TRIGGER USER');
  await s.avvia();
  assert.equal((await s.fallisce()).refunded, 1);
  assert.equal(await s.saldo(), 8);
});

caso('rimborsi storici senza riferimento al consumo', async () => {
  const s = await scena(INFISSI);
  await s.addebita();
  await db.query("INSERT INTO render_credit_ledger(company_id,delta,balance_after,reason,session_id) VALUES ($1,1,10,'refund',$2)", [s.azienda, s.sessione]);
  await db.query('UPDATE render_credits SET balance=10,total_used=0 WHERE company_id=$1', [s.azienda]);
  await s.avvia(); await s.consegna(); await s.avvia();
  assert.equal((await s.fallisce()).refunded, 1);
  assert.equal(await s.saldo(), 9);
});

caso('stanza: la chiusura del tentativo restituisce solo il suo credito', async () => {
  const s = await scena(STANZA);
  const lavora = async () => {
    const presa = (await uno('SELECT claim_render_stanza_lavoro($1,$2) r', [s.azienda, s.sessione])).r;
    assert.equal(presa.claimed, true);
    assert.equal((await uno('SELECT addebita_render_stanza_lavoro($1,$2,$3,$4) r', [s.azienda, s.sessione, presa.preso_il, s.utente])).r.status, 'ok');
    return presa.preso_il;
  };
  await lavora(); await s.consegna(); await s.riapre();
  const presoIl = await lavora();
  assert.equal((await uno('SELECT termina_render_stanza_lavoro($1,$2,$3,$4) r', [s.azienda, s.sessione, presoIl, 'errore'])).r, true);
  assert.equal(await s.saldo(), 9);
});

caso('se il registro non risponde il render si consegna lo stesso', async () => {
  const s = await scena(INFISSI);
  await s.avvia();
  await db.exec('ALTER TABLE render_credit_ledger RENAME TO registro_spento');
  try { await s.consegna(); } finally { await db.exec('ALTER TABLE registro_spento RENAME TO render_credit_ledger'); }
  assert.equal((await s.riga()).stato, 'completed');
  // Il segno mancato si recupera alla riapertura.
  await s.avvia(); await s.fallisce();
  assert.equal(await s.saldo(), 9);
});

caso('ogni tabella di render presa in carico segna le consegne', async () => {
  const elenco = ultimaDefinizione('claim_render_vertical_session').sql.match(/ARRAY\[([^\]]+)\]/)[1].match(/render_\w+/g);
  assert.deepEqual([...elenco, 'render_sessions', 'render_bagno_sessions'].sort(), MODULI.map(([t]) => t).sort(), 'un modulo nuovo va aggiunto a MODULI e ai trigger');
  const { rows } = await db.query("SELECT tgrelid::regclass::text t, count(*)::int n FROM pg_trigger WHERE tgname LIKE 'render_segna_%' GROUP BY 1");
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.t, r.n])), Object.fromEntries(MODULI.map(([t]) => [t, 2])));
});

caso('le funzioni nuove sono chiuse a chi è collegato', async () => {
  const { rows } = await db.query("SELECT proname, has_function_privilege('authenticated',oid,'EXECUTE') a, has_function_privilege('anon',oid,'EXECUTE') b FROM pg_proc WHERE pronamespace='private'::regnamespace");
  assert.equal(rows.length, 2);
  for (const r of rows) assert.deepEqual([r.a, r.b], [false, false], r.proname);
});

let caduti = 0;
for (const [nome, prova] of casi) {
  try { await prova(); }
  catch (e) { caduti++; console.error(`✗ ${nome}\n    ${String(e.message).split('\n').filter(Boolean).slice(0, 4).join(' ')}`); }
}
await db.close();
console.log(`Render consegnati: ${casi.length - caduti} prove superate su ${casi.length}${corretto ? '' : ' (codice di prima)'}.`);
process.exitCode = caduti ? 1 : 0;
