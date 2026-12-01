import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fixtureSchema, asSearchUser, COMPANY_A } from './search-engine-fixture.mjs';

const enginePath = process.env.SEARCH_IMPORT_ENGINE;
const sql = await readFile(enginePath ?? new URL('../supabase/search-engine/engine.sql', import.meta.url), 'utf8');
const db = new PGlite();
const hash = value => createHash('sha256').update(value).digest('hex');
const id = n => `00000000-0000-4000-9100-${String(n).padStart(12, '0')}`;
const query = filters => ({ version: 1, raw: '', terms: [], phrases: [], excluded: [], filters, errors: [] });
let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };

async function versions(table) {
  const token = table === 'invoice_postings' ? "||':'||token" : '';
  const rows = (await db.query(`select source||':'||document_id::text||':'||unit_key${token} key,xmin::text version from search_private.${table} where company_id=$1`, [COMPANY_A])).rows;
  return new Map(rows.map(row => [row.key, row.version]));
}
function changes(before, after) {
  return {
    created: [...after.keys()].filter(key => !before.has(key)).length,
    deleted: [...before.keys()].filter(key => !after.has(key)).length,
    touched: [...after].filter(([key, value]) => before.has(key) && before.get(key) !== value).length,
  };
}
const scenarios = [];
async function measure(name, statement, params = []) {
  const oldUnits = await versions('invoice_units'), oldPostings = await versions('invoice_postings');
  const started = performance.now();
  await db.query(statement, params);
  const elapsedMs = performance.now() - started;
  const units = changes(oldUnits, await versions('invoice_units'));
  const postings = changes(oldPostings, await versions('invoice_postings'));
  const result = { name, elapsedMs, units, postings };
  scenarios.push(result);
  return result;
}
try {
  await db.exec(fixtureSchema);
  await db.exec('alter table public.fatture_ricevute add column if not exists updated_at timestamptz;');
  await db.exec(sql);
  const rows = Array.from({ length: 20 }, (_, n) => ({ descrizione: `Materiale di prova ${n}`, codice_articolo: `CODE-${n}`, unita_misura: 'pz', prezzo_unitario: 5, quantita: 10, aliquota_iva: 22 }));
  let started = performance.now();
  await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,totale_documento,righe)
    select md5('import-test-'||n)::uuid,$1,'IMP-'||n,'2026-11-30','Fornitore test','ricevuta',100,$2::jsonb from generate_series(1,100)n`, [COMPANY_A, JSON.stringify(rows)]);
  const initialImportMs = performance.now() - started;
  const state = await measure('document status only, 100 invoices', "update public.fatture_ricevute set stato='contabilizzata' where company_id=$1", [COMPANY_A]);
  check(state.units.touched === 0 && state.postings.touched === 0, 'State update must not reindex text');
  const replay = await measure('identical reimport, 100 invoices', 'update public.fatture_ricevute set righe=righe,updated_at=now() where company_id=$1', [COMPANY_A]);
  check(replay.units.created + replay.units.deleted + replay.units.touched === 0, 'Identical reimport must reuse units');
  const prices = await measure('JSON price/quantity only, 100 invoices', `update public.fatture_ricevute f set righe=(select jsonb_agg(jsonb_set(jsonb_set(v,'{prezzo_unitario}','35'::jsonb),'{quantita}','12'::jsonb) order by ord) from jsonb_array_elements(f.righe) with ordinality r(v,ord)) where company_id=$1`, [COMPANY_A]);
  if (!enginePath) check(prices.units.created + prices.units.deleted + prices.units.touched + prices.postings.created + prices.postings.deleted + prices.postings.touched === 0, 'Numeric-only JSON edits must not rebuild lexical projection');
  await asSearchUser(db);
  const response = (await db.query('select public.search_invoice_documents($1,$2,$3::jsonb,25,0) result', [COMPANY_A, 'ricevute', JSON.stringify(query([{ field: 'prezzo', operator: '=', value: '35' }]))])).rows[0].result;
  check(response.results.length === 25 && response.hasMore, 'Changed price must be immediately searchable from authoritative rows');
  await db.exec('reset role');
  await measure('note edit, one invoice', "update public.fatture_ricevute set note='Nota nuova da ricercare' where id=(select id from public.fatture_ricevute order by id limit 1)");
  await db.query("insert into public.invoices(id,company_id,invoice_number,issue_date,status,total) values($1,$2,'IMPORT-001','2026-11-30','issued',100)", [id(1), COMPANY_A]);
  await db.query(`insert into public.invoice_lines(id,invoice_id,sort_order,description,product_code,unit_price,quantity,tax_rate,line_net)
    select md5('line-'||n)::uuid,$1,n,'Articolo importato '||n,'SKU-'||n,5,1,22,5 from generate_series(1,100)n`, [id(1)]);
  const singleLine = await measure('one imported line description among 100', "update public.invoice_lines set description='Articolo corretto' where invoice_id=$1 and sort_order=50", [id(1)]);
  check(singleLine.units.created + singleLine.units.touched <= 1, 'One imported line must update at most one unit');
  const linePrice = await measure('imported line price only', 'update public.invoice_lines set unit_price=45 where invoice_id=$1 and sort_order=50', [id(1)]);
  check(linePrice.units.touched === 0 && linePrice.postings.touched === 0, 'Imported price update must not reindex text');
  if (!enginePath) {
    const receipt = (await db.query('select id from public.fatture_ricevute order by id limit 1')).rows[0].id;
    await db.query("insert into public.ddt_ricezione(id,company_id,numero_ddt) values($1,$2,'COLLAUDO-DDT-IMPORT')", [id(2), COMPANY_A]);
    await db.query('insert into public.fattura_ddt(id,company_id,fattura_ricevuta_id,ddt_ricezione_id) values($1,$2,$3,$4)', [id(3), COMPANY_A, receipt, id(2)]);
    const originalsBefore = new Map([...await versions('invoice_units')].filter(([key]) => !key.includes(':extra:')));
    const bulk = await measure('bulk 100 linked DDT lines', `insert into public.ddt_righe(id,company_id,ddt_ricezione_id,posizione,descrizione,codice_articolo)
      select md5('linked-line-'||n)::uuid,$1,$2,n,'Articolo collegato '||n,'LINK-'||n from generate_series(1,100)n`, [COMPANY_A,id(2)]);
    check(bulk.units.created === 100 && bulk.units.touched === 0 && bulk.postings.touched === 0, 'Bulk linked import creates only the 100 linked units without rewriting original units');
    await measure('one linked line description among 100', "update public.ddt_righe set descrizione='Articolo collegato corretto' where ddt_ricezione_id=$1 and posizione=50", [id(2)]);
    const originalsAfter = new Map([...await versions('invoice_units')].filter(([key]) => originalsBefore.has(key)));
    assert.deepEqual(originalsAfter, originalsBefore, 'Linked changes preserve every original unit version'); checks++;
  }
  const fiscalBefore = (await db.query("select md5(string_agg(to_jsonb(f)::text,'' order by id)) digest from public.fatture_ricevute f")).rows[0].digest;
  await asSearchUser(db);
  for (let n = 0; n < 5; n++) await db.query('select public.search_invoice_documents($1,$2,$3::jsonb,25,0)', [COMPANY_A, 'ricevute', JSON.stringify(query([{ field: 'anno', operator: ':', value: '2026' }]))]);
  await db.exec('reset role');
  const fiscalAfter = (await db.query("select md5(string_agg(to_jsonb(f)::text,'' order by id)) digest from public.fatture_ricevute f")).rows[0].digest;
  check(fiscalAfter === fiscalBefore, 'Search must not mutate source invoice data');
  const report = { sqlSha256: hash(sql), checks, initialImport: { documents: 100, sourceLines: 2000, elapsedMs: initialImportMs }, scenarios, environment: 'Local PostgreSQL WASM, synthetic import/update scenarios; xmin observes real cache row rewrites without instrumentation triggers' };
  await mkdir(new URL('../output/search-engine/', import.meta.url), { recursive: true });
  const name = enginePath ? 'import-benchmark-before.json' : 'import-benchmark.json';
  await writeFile(new URL(`../output/search-engine/${name}`, import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await db.close(); }
