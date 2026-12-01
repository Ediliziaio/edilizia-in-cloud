import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { allowedNext, compareRows, loadAppFunctions } from './qa-computi-pagamento.mjs';

const source = await readFile(new URL('../supabase/functions/computo-ai-extract/index.ts', import.meta.url), 'utf8');
const quality = await readFile(new URL('../supabase/functions/_shared/computoExtractionQuality.ts', import.meta.url), 'utf8');
test('budget: nessun retry su tentativo iniziato senza ricevuta', () => {
  assert.equal(allowedNext([{ id: 'a', state: 'started' }]), false);
});
test('budget: costo non noto, negativo o non finito blocca altre chiamate', () => {
  for (const costUsd of [null, undefined, -1, Infinity, NaN]) assert.equal(allowedNext([
    { id: 'a', state: 'started' }, { id: 'a', state: 'finished', costUsd },
  ]), false);
});
test('budget: riserva e limite rigidi, anche con costo nullo', () => {
  const paid = [ { id: 'a', state: 'started' }, { id: 'a', state: 'finished', costUsd: 1.01 } ];
  assert.equal(allowedNext(paid), false);
  const events = Array.from({ length: 4 }, (_, i) => [{ id: `${i}`, state: 'started' }, { id: `${i}`, state: 'finished', costUsd: 0 }]).flat();
  assert.equal(allowedNext(events), false);
  assert.equal(allowedNext([]), true);
  assert.equal(allowedNext([], { budget: 3 }), false);
});
test('helper reale: invia il PDF completo, prompt originale e limite di 8000 token', async () => {
  let captured;
  const app = loadAppFunctions(source, quality, async (...args) => { captured = args; return { capitoli: [] }; });
  const pdf = Uint8Array.from([37,80,68,70]);
  await app.callPdfVisionAI(pdf.buffer, 'originale.pdf', app.COMPUTO_TEXT_EXTRACTION_PROMPT, 'istruzione');
  assert.equal(captured[0][0].content, app.COMPUTO_TEXT_EXTRACTION_PROMPT);
  assert.equal(captured[0][1].content[1].file.file_data, 'data:application/pdf;base64,JVBERg==');
  assert.equal(captured[1], 8000);
  assert.equal(captured[5], true);
});
test('validatore reale: conserva importo stampato e segnala errore nel documento', () => {
  const app = loadAppFunctions(source, quality, () => {});
  const input = { metadata: {}, capitoli: [{ numero: 1, totale: null, voci: [{ descrizione_breve: 'Intonaco', quantita: 268.58, prezzo_unitario: 9.54, importo: 2546.72, confidence: .98 }] }] };
  const result = app.checkComputoExtraction(input);
  assert.equal(input.capitoli[0].voci[0].importo, 2546.72);
  assert.equal(result.checks.requires_review, true);
  assert.match(input.capitoli[0].voci[0].warnings[0], /2562.25/);
});
test('validatore reale: non inventa quantità o prezzi mancanti', () => {
  const app = loadAppFunctions(source, quality, () => {});
  const row = { descrizione_breve: 'Revisione elettrica', quantita: null, prezzo_unitario: null, importo: 200 };
  const result = app.checkComputoExtraction({ metadata: {}, capitoli: [{ voci: [row] }] });
  assert.equal(row.quantita, null);
  assert.equal(row.prezzo_unitario, null);
  assert.equal(result.checks.missing_numeric_fields, 2);
});
const expected = [{ number: '1', code: 'A.01', unit: 'm2', quantity: 2, price: 10, amount: 20 }];
const row = { codice_voce: '1', codice_prezzario: 'A.01', unita_misura: 'mq', quantita: 2, prezzo_unitario: 10, importo: 20 };
test('confronto: risposte sbagliate e mancanti restano distinte', () => {
  assert.equal(compareRows(expected, { capitoli: [{ voci: [row] }] })[0].status, 'correct');
  assert.equal(compareRows(expected, { capitoli: [{ voci: [{ ...row, quantita: 3 }] }] })[0].status, 'mismatch');
  assert.equal(compareRows(expected, { capitoli: [] })[0].status, 'missing');
});
test('confronto: duplicati ambigui e confusione O/0 non vengono normalizzati', () => {
  assert.equal(compareRows(expected, { capitoli: [{ voci: [row, row] }] })[0].status, 'ambiguous');
  assert.equal(compareRows(expected, { capitoli: [{ voci: [{ ...row, codice_voce: '2', codice_prezzario: 'A.O1' }] }] })[0].status, 'missing');
});
test('sorgente incompatibile ferma il banco invece di usare un vecchio prompt', () => {
  assert.throws(() => loadAppFunctions('', quality, () => {}), /sorgente/);
});
test('chiamante reale: libera il budget dal reasoning e continua a rifiutare risposte troncate', async () => {
  const body = source.slice(source.indexOf('async function callOpenAI('), source.indexOf('async function callPdfVisionAI('));
  let captured;
  const build = finish => vm.runInNewContext(ts.transpileModule(`${body}\ncallOpenAI`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText, {
    buildStableAiIdempotencyKey: async () => 'test-only',
    bloccoAiPerUtente: () => false,
    aiRouterComplete: async options => { captured = options; return { content: '{"capitoli":[]}', rawResponse: { choices: [{ finish_reason: finish }] } }; },
  });
  const complete = build('stop');
  await complete([{role:'user',content:'Computo sintetico'}], 8000, {});
  assert.equal(captured.params.reasoning.effort, 'low');
  assert.equal(captured.params.max_tokens, 8000);
  assert.equal(captured.params.timeoutMs, 120000);
  await assert.rejects(() => build('length')([],8000,{}), /interrotta|incompleta/);
});
