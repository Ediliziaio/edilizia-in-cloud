import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const origin = 'http://127.0.0.1:8109';
const output = new URL('../output/search-engine/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [], external = [], timings = [];
let requests = 0, checks = 0;
const check = (condition, label) => { assert.ok(condition, label); checks++; };
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => { if (request.url().includes('/__search-engine/rpc')) requests++; });
await page.route('**/*', route => {
  if (!route.request().url().startsWith(origin) && !route.request().url().startsWith('data:')) {
    external.push(route.request().url()); return route.abort();
  }
  return route.continue();
});
const input = () => page.getByRole('textbox', { name: 'Cerca nelle fatture, nelle righe e nei riferimenti' });
const results = () => page.getByRole('list', { name: 'Risultati della ricerca', exact: true });
const search = async text => {
  const started = performance.now();
  const response = page.waitForResponse(r => r.url().endsWith('/__search-engine/rpc') && r.request().postDataJSON().args.p_query.raw === text);
  await input().fill(text);
  const r = await response;
  assert.equal(r.status(), 200);
  const data = await r.json();
  if (data.results.length) await results().waitFor();
  else await page.getByText('Nessun risultato nei contenuti attualmente ricercabili. Prova con meno termini o un altro riferimento.').waitFor();
  timings.push({ query: text, elapsedMs: Math.round(performance.now() - started), documents: data.results.length });
  return data;
};
try {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Cerca nelle ricevute', exact: true }).click();
  let data = await search('cemento 25 kg');
  check(data.results.length > 0, 'Search actual Demo2 line content');
  check(data.results.every(r => r.matches.some(m => /cemento/i.test(m.text) && /25\s*kg/i.test(m.text))), 'Every result has a matching original line');
  await page.screenshot({ path: fileURLToPath(new URL('desktop.png', output)), fullPage: true });
  const before = requests;
  await input().fill('%');
  await page.getByRole('alert').waitFor();
  await page.waitForTimeout(450);
  check(requests === before, 'Invalid wildcard-only input does not run a search');
  data = await search('termineimpossibile123456');
  check(data.results.length === 0, 'Empty state is distinct from invalid syntax');
  await page.getByRole('button', { name: 'Cancella', exact: true }).click();
  await page.getByText('Scrivi un prodotto, una misura, un codice o un riferimento.').waitFor();
  check(await input().inputValue() === '', 'Clear resets query');
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click();
  await page.getByRole('button', { name: 'Cerca nelle emesse', exact: true }).click();
  data = await search('importo>=0');
  check(data.results.length > 0 && data.results.length <= 25, 'Native/imported issued invoices are paged');
  check(data.hasMore, 'The sample exercises an actual second page');
  if (data.hasMore) {
    const response = page.waitForResponse(r => r.url().endsWith('/__search-engine/rpc'));
    await page.getByRole('button', { name: 'Successiva', exact: true }).click();
    const next = await (await response).json();
    check(next.results.every(n => !data.results.some(r => r.source === n.source && r.id === n.id)), 'No repeated documents on next page');
    data = next;
  }
  await page.getByRole('button', { name: 'Apri fattura', exact: true }).first().click();
  await page.getByText(/Documento selezionato nel campione locale/).waitFor();
  await page.getByTestId('original-record-id').waitFor();
  check((await page.getByTestId('original-record-id').innerText()).includes(data.results[0].id), 'Opening reads the actual source record under RLS');
  check(!await page.getByRole('dialog').count(), 'Open document resolves the right local selection');
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: 'Cerca nelle ricevute', exact: true }).click();
    await search('cemento');
    const dimensions = await page.getByRole('dialog').evaluate(el => ({ width: el.getBoundingClientRect().width, scroll: el.scrollWidth, client: el.clientWidth }));
    check(dimensions.width <= width && dimensions.scroll <= dimensions.client + 1, `No dialog overflow at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(width === 390 ? 'mobile.png' : 'tablet.png', output)), fullPage: true });
    await page.getByRole('button', { name: 'Chiudi', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Cerca nelle ricevute', exact: true }).click();
  await page.route('**/__search-engine/rpc', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated local outage' }) }));
  await input().fill('cemento');
  await page.getByRole('alert').waitFor();
  check((await page.getByRole('alert').innerText()).includes('La ricerca non è riuscita'), 'Backend failure is not presented as no results');
  await page.unroute('**/__search-engine/rpc');
  await page.getByRole('button', { name: 'Riprova', exact: true }).click();
  await results().waitFor();
  check(true, 'Retry recovers after temporary failure');
  check(errors.length === 0, 'No browser runtime errors');
  check(external.length === 0, 'No external service requests');
  const report = { checks, requests, errors, external, timings, environment: 'Local Vite + PostgreSQL WASM; bounded Demo Azienda 2 snapshot, not online E2E' };
  await writeFile(new URL('browser-test-report.json', output), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
