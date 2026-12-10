/** Prova AI circoscritta: helper PDF/prompt e controlli veri, trasporto OpenRouter.
 * Non esegue endpoint, autenticazione, ledger o salvataggi aziendali. Non è un E2E live.
 * Senza --execute prepara soltanto la prova. Mai retry automatici di chiamate pagate.
 */
import { readFile, writeFile, mkdir, open, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import { PDFDocument } from 'pdf-lib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha = value => createHash('sha256').update(value).digest('hex');
const referenceHash = '233bf59c20caf53431ec1c6745fa235755e6108ae56413b1c42372b11614e352';
export function allowedNext(events, { maxCalls = 4, budget = 2, reserve = 1 } = {}) {
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 4 || !Number.isFinite(budget) || budget <= 0 || budget > 2 || !Number.isFinite(reserve) || reserve <= 0) return false;
  const starts = events.filter(e => e.state === 'started');
  if (starts.length >= maxCalls) return false;
  let spent = 0;
  for (const s of starts) {
    const done = events.find(e => e.id === s.id && e.state === 'finished');
    if (!done || !Number.isFinite(done.costUsd) || done.costUsd < 0) return false;
    spent += done.costUsd;
  }
  return spent + reserve <= budget;
}
function sliceBetween(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error('Il sorgente del gestionale è cambiato: aggiornare e ricontrollare il banco.');
  return source.slice(a, b);
}
export function loadAppFunctions(source, qualitySource, callOpenAI) {
  // Sorgenti locali controllati, mai testo estratto o risposte AI eseguiti come codice.
  const prompt = sliceBetween(source, 'const COMPUTO_TEXT_EXTRACTION_PROMPT =', 'const COMPUTO_METADATA_PROMPT =');
  const helper = sliceBetween(source, 'async function callPdfVisionAI(', 'function guessImageMimeType(');
  const quality = qualitySource.slice(0, qualitySource.indexOf('export async function commitComputoExtraction'));
  const javascript = ts.transpileModule(`${prompt}\n${helper}\n${quality.replace(/export /g, '')}\n({callPdfVisionAI,checkComputoExtraction,COMPUTO_TEXT_EXTRACTION_PROMPT})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return vm.runInNewContext(javascript, { callOpenAI, arrayBufferToBase64: b => Buffer.from(b).toString('base64') }, { timeout: 1000 });
}
export function compareRows(expected, result) {
  const actual = (result?.capitoli ?? []).flatMap(c => c.voci ?? []);
  const key = value => String(value ?? '').replace(/\s/g, '').toUpperCase();
  const unit = value => key(value).replace(/M[²2]/g, 'MQ').replace(/M[³3]/g, 'MC').replace(/^ML$/, 'M');
  return expected.map(e => {
    // Non correggere O/0, tariffe o ordinali per far sembrare giusto un errore OCR.
    const matches = actual.filter(a => key(a.codice_voce) === key(e.number) || (e.code && key(a.codice_prezzario) === key(e.code)));
    if (matches.length !== 1) return { reference: e, status: matches.length ? 'ambiguous' : 'missing' };
    const a = matches[0], fields = {};
    for (const [source, target] of [['quantity','quantita'], ['price','prezzo_unitario'], ['amount','importo']]) {
      fields[source] = e[source] === null ? a[target] === null : typeof a[target] === 'number' && Math.abs(e[source] - a[target]) <= .005;
    }
    fields.unit = unit(e.unit) === unit(a.unita_misura);
    return { reference: e, actual: a, fields, status: Object.values(fields).every(Boolean) ? 'correct' : 'mismatch' };
  });
}
async function main() {
  const args = process.argv.slice(2), execute = args.includes('--execute');
  const opt = (k, fallback) => args.find(v => v.startsWith(`--${k}=`))?.slice(k.length + 3) ?? fallback;
  const dataset = resolve(opt('dataset', '/Users/andriciuc/outputs/computi-pubblici-20261201'));
  const output = resolve(opt('out', '/Users/andriciuc/outputs/computi-prova-ai-20261201'));
  const models = opt('models', 'anthropic/claude-haiku-5.5').split(',');
  if (!models.length || models.length > 2 || new Set(models).size !== models.length || models.some(m => !/^(anthropic|google)\/[a-z0-9._:-]+$/.test(m))) throw new Error('Usare uno o due modelli espliciti.');
  const referenceBytes = await readFile(`${dataset}/riferimento-congelato.json`);
  if (sha(referenceBytes) !== referenceHash) throw new Error('Riferimento indipendente modificato: prova interrotta.');
  const reference = JSON.parse(referenceBytes);
  const source = await readFile(`${root}/supabase/functions/computo-ai-extract/index.ts`, 'utf8');
  const qualitySource = await readFile(`${root}/supabase/functions/_shared/computoExtractionQuality.ts`, 'utf8');
  const app = loadAppFunctions(source, qualitySource, () => { throw new Error('Trasporto non configurato'); });
  const documents = [];
  for (const id of ['castrofilippo-scuola', 'piacenza-strade']) {
    const d = reference.documents.find(v => v.id === id), original = await readFile(d.file);
    if (sha(original) !== d.sha256) throw new Error(`Originale modificato: ${id}`);
    const pdf = await PDFDocument.load(original);
    const last = id === 'piacenza-strade' ? 3 : pdf.getPageCount();
    const subset = await PDFDocument.create();
    for (const p of await subset.copyPages(pdf, Array.from({ length: last }, (_, i) => i))) subset.addPage(p);
    const bytes = id === 'piacenza-strade' ? Buffer.from(await subset.save()) : original;
    documents.push({ id, bytes, originalHash: d.sha256, sentHash: sha(bytes), pages: last, originalPages: pdf.getPageCount(), complete: last === pdf.getPageCount(), expected: reference.rows.filter(r => r.document === id && r.page <= last) });
  }
  await mkdir(output, { recursive: true, mode: 0o700 });
  const plan = { generatedAt: new Date().toISOString(), execute, models, budgetUsd: 2, maxCalls: 4, callReserveUsd: 1,
    referenceHash, sourceHash: sha(source), qualityHash: sha(qualitySource), promptHash: sha(app.COMPUTO_TEXT_EXTRACTION_PROMPT),
    scope: 'Helper PDF vision e validatore del gestionale, trasporto diretto. Non testa router, credito aziendale, persistenza o interfaccia live.',
    documents: documents.map(({ bytes, expected, ...d }) => ({ ...d, bytes: bytes.length, expectedRows: expected.length })),
    businessRecordsCreated: 0 };
  await writeFile(`${output}/piano.json`, JSON.stringify(plan, null, 2), { mode: 0o600 });
  if (!execute) { console.log(JSON.stringify({ ...plan, newAiCalls: 0 })); return; }
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY non disponibile: nessuna chiamata a pagamento eseguita.');
  const lock = await open(`${output}/esecuzione.lock`, 'wx', 0o600);
  try {
    const journal = `${output}/tentativi.jsonl`;
    const events = (await readFile(journal, 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; })).split('\n').filter(Boolean).map(JSON.parse);
    const append = async event => { const f = await open(journal, 'a', 0o600); try { await f.writeFile(JSON.stringify(event) + '\n'); await f.sync(); events.push(event); } finally { await f.close(); } };
    const catalogRes = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20000) });
    if (!catalogRes.ok) throw new Error(`Catalogo HTTP ${catalogRes.status}`);
    const catalog = await catalogRes.json();
    const selected = models.map(id => catalog.data.find(m => m.id === id));
    if (selected.some(m => !m)) throw new Error('Modello non disponibile: nessun ripiego automatico.');
    // Riserva prudenziale sull'intero contesto e massima tariffa di fascia, non un costo misurato.
    for (const m of selected) {
      const bands = [m.pricing, ...(m.pricing.overrides ?? [])];
      const ceiling = Number(m.context_length) * Math.max(...bands.map(p => Number(p.prompt))) + 8000 * Math.max(...bands.map(p => Number(p.completion)));
      if (!Number.isFinite(ceiling) || ceiling > 1) throw new Error(`Riserva insufficiente per ${m.id}: nessuna chiamata effettuata.`);
    }
    await writeFile(`${output}/catalogo-modelli.json`, JSON.stringify(selected, null, 2), { mode: 0o600 });
    for (const model of models) for (const d of documents) {
      const id = sha(JSON.stringify([model, d.sentHash, plan.promptHash, plan.qualityHash]));
      if (events.some(e => e.id === id)) continue; // Neanche l'esito sconosciuto viene pagato di nuovo.
      if (!allowedNext(events)) throw new Error('Budget, limite o precedente costo/esito ignoto: prova fermata.');
      const run = loadAppFunctions(source, qualitySource, async (messages, max_tokens) => {
        await append({ state: 'started', id, model, document: d.id, at: new Date().toISOString(), costUsd: null });
        const start = Date.now();
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'EiC public computo bounded QA' },
          signal: AbortSignal.timeout(130000),
          body: JSON.stringify({ model, messages, temperature: .1, max_tokens, response_format: { type: 'json_object' }, usage: { include: true }, provider: { allow_fallbacks: false } }),
        });
        const raw = await response.json();
        const receipt = { state: 'finished', id, model, actualModel: raw.model ?? null, document: d.id, http: response.status, generationId: raw.id ?? null,
          finishReason: raw.choices?.[0]?.finish_reason ?? null, ms: Date.now() - start, costUsd: typeof raw.usage?.cost === 'number' ? raw.usage.cost : null,
          usage: raw.usage ?? null, at: new Date().toISOString() };
        await writeFile(`${output}/${d.id}-${model.replaceAll('/', '_')}-raw.json`, JSON.stringify(raw, null, 2), { mode: 0o600 });
        await append(receipt);
        if (!response.ok || raw.error) throw new Error(`Provider HTTP ${response.status}: vedere ricevuta, nessun retry.`);
        if (raw.model !== model) throw new Error('Modello usato diverso da quello richiesto.');
        if (!['stop', 'end_turn'].includes(receipt.finishReason)) throw new Error('Risposta incompleta: nessuna importazione parziale.');
        return JSON.parse(raw.choices[0].message.content);
      });
      const extracted = await run.callPdfVisionAI(d.bytes.buffer.slice(d.bytes.byteOffset, d.bytes.byteOffset + d.bytes.byteLength), `${d.id}.pdf`, run.COMPUTO_TEXT_EXTRACTION_PROMPT,
        'Analizza il PDF allegato (computo metrico estimativo italiano) e restituisci il JSON strutturato come da regole.');
      const quality = run.checkComputoExtraction(extracted);
      const comparison = compareRows(d.expected, extracted);
      const result = { model, document: d.id, sampleOnly: !d.complete, pages: d.pages, originalPages: d.originalPages,
        comparisonScope: 'Identificativo voce, unità, quantità, prezzo unitario e importo. Le descrizioni richiedono anche revisione umana; nessuna percentuale globale di accuratezza.', extracted, quality, comparison,
        counts: Object.fromEntries(['correct','mismatch','ambiguous','missing'].map(s => [s, comparison.filter(r => r.status === s).length])), businessRecordsCreated: 0 };
      await writeFile(`${output}/${d.id}-${model.replaceAll('/', '_')}-risultato.json`, JSON.stringify(result, null, 2), { mode: 0o600 });
      console.log(JSON.stringify({ document: d.id, model, counts: result.counts, requiresReview: quality.checks?.requires_review, sampleOnly: !d.complete }));
    }
  } finally { await lock.close(); await unlink(`${output}/esecuzione.lock`); }
}
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1; });
