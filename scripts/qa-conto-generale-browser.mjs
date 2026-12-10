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
const stubs = `export const qa={calls:[],refreshes:0,changed:0,failNext:location.search.includes('conflict'),readDenied:location.search.includes('denied'),current:{contabilita_attiva:true,version:'v1',conto_generale_id:null,conto_effettivo:{id:'a',codice:'30.01',descrizione:'Materie prime'},categoria_storica:'materiali',modificabile:true,conti:[{id:'a',codice:'30.01',descrizione:'Materie prime'},{id:'b',codice:'30.02',descrizione:'Lavori in subappalto'}]}};
export const supabase={from:()=>{throw Error('Unexpected raw table access');},rpc:async(name,args)=>{qa.calls.push({name,args});if(name==='fattura_conto_generale_leggi')return qa.readDenied?{data:null,error:{message:'Accesso negato'}}:{data:qa.current,error:null};if(name==='fattura_conto_fornitore_anteprima')return{data:{token:args.p_storico?'history-v1':'one-v1',fornitore_id:'supplier',regola_conto:'a',escluse:2,righe:[{id:'first',numero:'SYN-1',data:'2026-01-03',conto:qa.current.conto_effettivo},...(args.p_storico?[{id:'second',numero:'SYN-2',data:'2026-01-04',conto:qa.current.conto_effettivo}]:[])]},error:null};if(name!=='fattura_conto_fornitore_salva')throw Error('Unexpected RPC');if(qa.failNext)return{data:null,error:{code:'PT409',message:'Modifica concorrente'}};qa.current={...qa.current,version:'v2',conto_generale_id:args.p_conto,conto_effettivo:qa.current.conti.find(c=>c.id===args.p_conto)};return{data:{aggiornate:1,regola_aggiornata:args.p_ambito!=='singola'},error:null};}};
export const useT=()=> (text,args)=>text.replace(/\\{([^}]+)\\}/g,(_,key)=>args?.[key]??'{'+key+'}');
export const intlCampo=()=> 'it-IT';export const CommercialPortalConcealment=({children})=>children;`;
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
 await expect(page.getByRole('dialog')).toBeVisible();const selector=page.getByRole('combobox',{name:'Conto di costo'});await expect(selector).toHaveText('30.01 · Materie prime');
 await page.screenshot({path:path.join(output,'desktop-iniziale.png'),fullPage:true});
 await selector.click();const search=page.getByPlaceholder('Cerca codice o descrizione…');await search.fill('30.02');await expect(search).toBeFocused();await expect(page.getByRole('option')).toHaveCount(1);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(1);
 await selector.click();await page.getByRole('option',{name:/30.02/}).click();await expect(page.locator('[role=dialog]')).toHaveCount(2);assert.equal(await page.evaluate(()=>window.contoQa.calls.filter(c=>c.name.endsWith('_salva')).length),0);
 await page.getByRole('radio',{name:/Questa fattura e le prossime/}).check();await page.screenshot({path:path.join(output,'desktop-conferma.png'),fullPage:true});await page.getByRole('button',{name:'Conferma conto'}).click();await expect(selector).toHaveText('30.02 · Lavori in subappalto');await expect(page.getByRole('dialog')).toHaveCount(1);
 assert.equal(await page.evaluate(()=>window.contoQa.refreshes),1);assert.equal(await page.evaluate(()=>window.contoQa.changed),1);assert.deepEqual(await page.evaluate(()=>window.contoQa.calls.find(c=>c.name.endsWith('_salva')).args),{p_company:'qa-company',p_fattura:'qa-invoice',p_conto:'b',p_ambito:'future',p_token:'one-v1'});
 await selector.click();await page.getByRole('option',{name:/30.01/}).click();await page.getByRole('radio',{name:/Rivedi anche/}).check();await expect(page.getByText('SYN-2',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'Conferma conto'})).toBeDisabled();await page.getByRole('checkbox').check();await expect(page.getByRole('button',{name:'Conferma conto'})).toBeEnabled();await page.screenshot({path:path.join(output,'desktop-storico.png'),fullPage:true});await page.getByRole('button',{name:'Annulla',exact:true}).click();assert.equal(await page.evaluate(()=>window.contoQa.calls.filter(c=>c.name.endsWith('_salva')).length),1);
 await page.goto(origin+urlPath+'?conflict',{waitUntil:'networkidle'});await page.getByRole('combobox').click();await page.getByRole('option',{name:/30.02/}).click();await page.getByRole('button',{name:'Conferma conto'}).click();await expect(page.getByRole('alert')).toHaveText('Modifica concorrente');assert.equal(await page.evaluate(()=>window.contoQa.changed),0);
 await page.goto(origin+urlPath+'?readonly',{waitUntil:'networkidle'});await expect(page.getByRole('combobox')).toHaveCount(0);await expect(page.getByText('30.01 · Materie prime')).toBeVisible();
 await page.goto(origin+urlPath+'?denied',{waitUntil:'networkidle'});await expect(page.getByRole('alert')).toHaveText('Piano dei conti non caricato');
 await page.goto(origin+urlPath+'?overview',{waitUntil:'networkidle'});await expect(page.getByText('Costi contabilizzati')).toBeVisible();await expect(page.getByText('10.050,00 €',{exact:true}).first()).toBeVisible();await expect(page.getByRole('link',{name:'30.01 · Materiali'})).toHaveAttribute('href','/?vista=mastrini&anno=2026&conto=cost');await page.screenshot({path:path.join(output,'desktop-riepilogo.png'),fullPage:true});
 await page.getByRole('searchbox').fill('nessun conto');await expect(page.getByText('Nessun conto movimentato nei filtri scelti.')).toBeVisible();await page.getByRole('searchbox').fill('');await page.getByRole('button',{name:'Cassa e banche',exact:true}).click();await expect(page.getByRole('link',{name:'06.01 · Banca'})).toBeVisible();await page.getByRole('button',{name:'Ricavi',exact:true}).click();await expect(page.getByRole('link',{name:'70.01 · Vendite'})).toBeVisible();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await page.goto(origin+urlPath+'?overview&partial',{waitUntil:'networkidle'});await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByText('Costi contabilizzati')).toHaveCount(0);await page.getByRole('button',{name:'Riprova caricamento'}).click();assert.equal(await page.evaluate(()=>window.contoQa.changed),1);
 report.checks=['actual desktop modal and search focus','Escape closes only selector','preview has no write','explicit single/future/history scope','supplier future token request','single financial refresh','historical list and second confirmation','cancel never propagates','CAS failure no false success','readonly and denied','1005 actual synthetic journals included','costs/revenues/cash distinct','account filter and period drilldown','no horizontal overflow','incomplete journals fail closed with retry'];
 assert.deepEqual(report.externalRequests, []);assert.deepEqual(report.errors, []);report.pass = true;
} catch (e) { const page = browser?.contexts()[0]?.pages()[0];if (page) { await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true });report.body = await page.locator('body').innerText(); }report.pass = false;report.failure = String(e.stack || e);process.exitCode = 1; }
finally { await browser?.close();server?.httpServer?.closeAllConnections();await server?.close();await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));await rm(temporary, { recursive: true, force: true }); }
console.log(JSON.stringify({ output, ...report }));
