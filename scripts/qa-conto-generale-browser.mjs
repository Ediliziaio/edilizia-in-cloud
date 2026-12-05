/** Actual invoice header and modal, synthetic Supabase boundary; no .env or remote backend. */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { chromium, expect } from '@playwright/test';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.argv[2] || path.join(root, '.tmp/conto-generale-browser'));
const temporary = await mkdtemp(path.join(tmpdir(), 'eic-conto-generale-'));
const id = '\0conto-generale-boundary', urlPath = '/conto-generale-qa';
const stubs = `export const qa={calls:[],refreshes:0,changed:0,failNext:location.search.includes('conflict'),readDenied:location.search.includes('denied'),current:{contabilita_attiva:true,version:'2026-12-05T08:00:00Z',conto_generale_id:null,conto_effettivo:{id:'a',codice:'30.01',descrizione:'Materie prime'},categoria_storica:'materiali',modificabile:true,conti:[{id:'a',codice:'30.01',descrizione:'Materie prime'},{id:'b',codice:'30.02',descrizione:'Lavori in subappalto'}]}};
export const supabase={from:()=>{throw Error('Unexpected raw table access');},rpc:async(name,args)=>{qa.calls.push({name,args});if(name==='fattura_conto_generale_leggi')return qa.readDenied?{data:null,error:{message:'Accesso negato'}}:{data:qa.current,error:null};if(name!=='fattura_conto_generale_salva')throw Error('Unexpected RPC');if(qa.failNext)return{data:null,error:{code:'PT409',message:'Modifica concorrente'}};qa.current={...qa.current,version:'2026-12-05T08:01:00Z',conto_generale_id:args.p_conto,conto_effettivo:qa.current.conti.find(c=>c.id===args.p_conto)};return{data:{conto_generale_id:args.p_conto},error:null};}};
export const useT=()=> (text,args)=>text.replace(/\\{([^}]+)\\}/g,(_,key)=>args?.[key]??'{'+key+'}');
export const CommercialPortalConcealment=({children})=>children;`;
let server, browser;
const report = { synthetic: true, productionWrites: false, externalRequests: [], errors: [], checks: [] };
try {
 await mkdir(output, { recursive: true });
 server = await createServer({ configFile: false, root, envDir: temporary, cacheDir: path.join(temporary, 'cache'), appType: 'custom', logLevel: 'error',
 optimizeDeps: { entries: ['scripts/conto-generale-browser-harness.tsx'] },
 resolve: { alias: [{ find: '@/integrations/supabase/client', replacement: id }, { find: '@/lib/campo/lingua/LinguaCampo', replacement: id }, { find: '@/lib/commercial/visibility', replacement: id }, { find: '@', replacement: path.join(root, 'src') }] },
 plugins: [react(), { name: 'conto-generale-qa', resolveId: source => source === id || source === 'virtual:conto-generale-boundary' ? id : undefined, load: source => source === id ? stubs : undefined,
 configureServer(vite) { vite.middlewares.use((req, res, next) => { if (req.url?.split('?')[0] !== urlPath) return next();vite.transformIndexHtml(urlPath, '<!doctype html><html lang="it"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Conto generale QA</title></head><body><div id="root"></div><script type="module" src="/scripts/conto-generale-browser-harness.tsx"></script></body></html>').then(html => { res.setHeader('content-type', 'text/html');res.end(html); }).catch(next); }); } }], server: { host: '127.0.0.1', port: 0, hmr: false } });
 await server.listen();const port = server.httpServer.address().port, origin = `http://127.0.0.1:${port}`;
 let executablePath = chromium.executablePath();try { await access(executablePath, constants.X_OK); } catch { executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'; }
 browser = await chromium.launch({ executablePath, headless: true });const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
 await context.route('**/*', route => { const url = route.request().url();if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();report.externalRequests.push(url);return route.abort(); });
 const page = await context.newPage();page.on('pageerror', e => report.errors.push(String(e)));
 await page.goto(origin + urlPath, { waitUntil: 'networkidle', timeout: 90000 });
 await expect(page.getByRole('dialog')).toBeVisible();const selector = page.getByRole('combobox', { name: 'Conto di costo' });await expect(selector).toHaveText('30.01 · Materie prime');
 await page.screenshot({ path: path.join(output, 'desktop-iniziale.png'), fullPage: true });
 await selector.click();const search = page.getByPlaceholder('Cerca codice o descrizione…');await search.fill('30.02');await expect(search).toBeFocused();
 await expect(page.getByRole('option')).toHaveCount(1);await expect(page.getByRole('option')).toContainText('Lavori in subappalto');
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toBeVisible();await expect(search).toHaveCount(0);assert.equal(await page.evaluate(() => window.contoQa.calls.filter(c => c.name.endsWith('_salva')).length), 0);
 await selector.click();await page.getByRole('option', { name: /30.01/ }).click();assert.equal(await page.evaluate(() => window.contoQa.calls.filter(c => c.name.endsWith('_salva')).length), 0);
 await selector.click();await search.fill('subappalto');await expect(page.getByRole('option')).toHaveCount(1);
 await page.screenshot({ path: path.join(output, 'desktop-ricerca.png'), fullPage: true });
 await page.getByRole('option', { name: /Lavori in subappalto/ }).click();await expect(selector).toHaveText('30.02 · Lavori in subappalto');
 await expect(page.getByText('Conto di costo cambiato in «Lavori in subappalto»', { exact: true })).toBeVisible();
 assert.equal(await page.evaluate(() => window.contoQa.refreshes), 1);assert.equal(await page.evaluate(() => window.contoQa.changed), 1);
 const saved = await page.evaluate(() => window.contoQa.calls.find(c => c.name.endsWith('_salva')).args);assert.deepEqual(saved, { p_company: 'qa-company', p_fattura: 'qa-invoice', p_conto: 'b', p_atteso: null, p_version: '2026-12-05T08:00:00Z' });assert.equal(await page.evaluate(() => window.contoQa.current.categoria_storica), 'materiali');
 await page.screenshot({ path: path.join(output, 'desktop-salvato.png'), fullPage: true });
 await page.goto(origin + urlPath + '?readonly', { waitUntil: 'networkidle' });await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByText('30.01 · Materie prime')).toBeVisible();await expect(page.getByRole('combobox')).toHaveCount(0);
 await page.goto(origin + urlPath + '?conflict', { waitUntil: 'networkidle' });await page.getByRole('combobox', { name: 'Conto di costo' }).click();await page.getByRole('option', { name: /30.02/ }).click();await expect(page.getByText('Modifica concorrente')).toBeVisible();await expect(page.getByRole('combobox', { name: 'Conto di costo' })).toHaveText('30.01 · Materie prime');await expect(page.getByText(/Conto di costo cambiato in/)).toHaveCount(0);assert.equal(await page.evaluate(() => window.contoQa.refreshes), 0);assert.equal(await page.evaluate(() => window.contoQa.changed), 0);
 await page.goto(origin + urlPath + '?denied', { waitUntil: 'networkidle' });await expect(page.getByRole('alert')).toHaveText('Piano dei conti non caricato');await expect(page.getByRole('combobox')).toHaveCount(0);
 report.checks = ['actual desktop header/modal', 'search code and description', 'nested search focus', 'Escape closes only selector', 'no write on dismiss', 'unchanged effective account is a no-op', 'success authoritative label', 'exact CAS request', 'single financial refresh broadcast', 'historical category preserved', 'readonly', 'PT409 keeps authoritative account without success or broadcast', 'reader failure does not expose category editor'];
 assert.deepEqual(report.externalRequests, []);assert.deepEqual(report.errors, []);report.pass = true;
} catch (e) { const page = browser?.contexts()[0]?.pages()[0];if (page) { await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true });report.body = await page.locator('body').innerText(); }report.pass = false;report.failure = String(e.stack || e);process.exitCode = 1; }
finally { await browser?.close();server?.httpServer?.closeAllConnections();await server?.close();await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));await rm(temporary, { recursive: true, force: true }); }
console.log(JSON.stringify({ output, ...report }));
