/** Isolated real-browser UI QA: synthetic hooks, actual dialog and pure material engine. No .env/account/provider calls. */
import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "vite";
import react from "@vitejs/plugin-react-swc";
import { chromium, expect } from "@playwright/test";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.argv[2] || path.join(root, ".tmp/computo-browser"));
const temporary = await mkdtemp(path.join(os.tmpdir(), "eic-computo-qa-"));
const virtualId = "\0computo-materiali-qa-stubs", lazyId = '\0computo-full-editor-not-tested', fixturePath = "/computo-materiali-qa";
const stubs = `
export const fixtureState = { ai: [], writes: [], reads: [], forbidden: [] };
const deny = n => { fixtureState.forbidden.push(n); throw Error('Forbidden synthetic QA operation: '+n); };
const rows = [
 {id:'v1',ordine:0,numero_ordine:'1',codice_prezzario:'QA.01',descrizione_breve:'Fornitura di battiscopa in gres porcellanato h 8 cm',unita_misura:'m',quantita:40,super_categoria:'Pavimenti'},
 {id:'v2',ordine:1,numero_ordine:'2',descrizione_breve:'Pavimento in gres porcellanato 60x60',unita_misura:'mq',quantita:45,super_categoria:'Pavimenti'},
 {id:'v3',ordine:2,numero_ordine:'3',descrizione_breve:'Spese generali e imprevisti',unita_misura:'a corpo',quantita:1,a_corpo:true,super_categoria:'Varie'},
 {id:'v4',ordine:3,numero_ordine:'4',descrizione_breve:'Demolizione di tramezzi',unita_misura:'mq',quantita:10,super_categoria:'Demolizioni'}
];
export const useAuth = () => ({effectiveCompany:{id:'azienda-qa'},user:{id:'utente-qa'}});
export const usePermissions = () => ({canEditOrders:true,canViewOrderAmounts:true,canEditSettingsPricing:true});
export const computoLetto = c => !!c && ['review','completed'].includes(c.extraction_status);
export const computoInLettura = () => false;
export const useComputiCommessa = () => ({data:[{id:'computo-qa',titolo:'Computo sintetico QA',file_name:'computo-qa.xlsx',file_type:'xlsx',stato:'verificato',extraction_status:'review',provenienze_importazione:[{ordine:0,documento_ref:'Doc QA',posizione_ref:'Riga 7',provenienza_documentale:{file:'computo-qa.xlsx',foglio:'Opere',cella:'D7',versione:'1'}}]}],isLoading:false});
export const useVociComputo = () => ({data:rows,isLoading:false});
export const useRiprovaLetturaComputo = () => ({isPending:false,mutate:()=>deny('riprova')});
export const useSalvaComputoImportato = () => ({isPending:false,mutate:()=>deny('salvaComputo')});
export const useMezziPerNolo = () => ({data:[],isLoading:false});
let archived = {raw:null,updated_at:null};
fixtureState.readArchive = () => structuredClone(archived);
fixtureState.setArchive = value => { archived = structuredClone(value); };
export const archivioRisorseComputo = () => ({leggi:async()=>archived,scrivi:async(raw,updatedAt)=>{if(archived.updated_at!==updatedAt)return false;archived={raw,updated_at:String(Number(archived.updated_at||0)+1)};return true;}});
export const usePianoAcquistiComputo = () => ({data:undefined,isError:false,isLoading:false,refetch:()=>deny('piano')});
const tables = {order_work_phases:[{id:'fase-qa',name:'Pavimenti',position:0}],article_templates:[{id:'a1',name:'Adesivo cementizio C2TE sacco 25 kg',unit_of_measure:'sacco',prezzo_acquisto_netto:9.5,attivo:true}],suppliers:[]};
export const supabase = {
 from: name => {
   const chain = {};
   for(const method of ['select','eq','neq','not','in','limit','order','gt','or']) chain[method] = (...args) => { fixtureState.reads.push([name,method,args]); return chain; };
   for(const method of ['insert','update','delete','upsert']) chain[method] = () => deny(name+'.'+method);
   chain.then = ok => Promise.resolve({data:tables[name]||[],error:null,count:name==='order_work_phase_voci'?1:undefined}).then(ok);
   return chain;
 },
 functions:{invoke:(name,options)=>{fixtureState.ai.push({name,options});return Promise.resolve({data:{proposte:[]},error:null});}},
 rpc:(name,args)=>{if(name==='materiali_proposti_elenco') return Promise.resolve({data:[],error:null}); if(name==='materiali_proponi'){fixtureState.writes.push({name,args});return Promise.resolve({data:{proposti:args.p_righe.length,gia_decisi:0,gia_articoli:0},error:null});}return deny('rpc.'+name);}
};
`;
const report = {startedAt:new Date().toISOString(),isolation:{host:'127.0.0.1',envFiles:false,realSession:false,backend:'synthetic only',fullComputoEditor:'unopened lazy view replaced; not tested'},sourceHashes:{},browser:null,results:[],externalRequests:[],errors:[]};
let server, browser, currentPage, failed = false;
const pendingRequests = new Set();
async function executable(file) {
  try { await access(file, constants.X_OK); return true; } catch { return false; }
}

async function cachedExecutables(browserType) {
  const require = createRequire(import.meta.url);
  const cacheRoots = new Set([
    path.join(os.homedir(), "Library/Caches/ms-playwright"),
    path.join(os.homedir(), ".cache/ms-playwright"),
  ]);
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== "0") {
    cacheRoots.add(path.resolve(process.env.PLAYWRIGHT_BROWSERS_PATH));
  }
  // Also inspect the installed and bundled runtimes' hermetic browser caches.
  for (const packageName of ["playwright-core", path.join(os.homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/package.json")]) {
    try {
      const packageFile = require.resolve(packageName === "playwright-core" ? "playwright-core/package.json" : packageName);
      cacheRoots.add(path.join(path.dirname(packageFile), ".local-browsers"));
    } catch { /* Optional runtime is absent. Never install it. */ }
  }
  const expected = browserType.executablePath();
  const expectedRevision = expected.match(/(?:chromium|webkit)-(\d+)/)?.[1];
  const candidates = await executable(expected) ? [expected] : [];
  const checkedCaches = [];
  for (const cache of cacheRoots) {
    let entries;
    try { entries = await readdir(cache); } catch { checkedCaches.push({ cache, present: false }); continue; }
    const names = entries.filter(name => browserType === chromium ? /^chromium(?:_headless_shell)?-\d+$/.test(name) : /^webkit-\d+$/.test(name));
    checkedCaches.push({ cache, present: true, browserDirectories: names });
    for (const name of names.sort().reverse()) {
      const suffixes = browserType.name() === "webkit" ? ["pw_run.sh"] : name.startsWith("chromium_headless_shell")
        ? ["chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell", "chrome-headless-shell-linux64/chrome-headless-shell"]
        : ["chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing", "chrome-linux64/chrome"];
      for (const suffix of suffixes) {
        const candidate = path.join(cache, name, suffix);
        if (await executable(candidate) && !candidates.includes(candidate)) candidates.push(candidate);
      }
    }
  }
  // Prefer the installed Playwright revision; allow an older cached binary as a documented fallback.
  candidates.sort((a, b) => Number(b.includes(`-${expectedRevision}/`)) - Number(a.includes(`-${expectedRevision}/`)));
  report.browserDiscovery ??= {}; report.browserDiscovery[browserType.name()] = { expected, expectedRevision, checkedCaches, candidates };
  return candidates;
}

try {
 await mkdir(output,{recursive:true});
 for (const f of ['src/components/orders/materiali/GeneraMaterialiDialog.tsx','src/components/orders/materiali/MaterialiProposti.tsx','src/lib/distinta/rettificheFabbisogno.ts','src/lib/distinta/generaDistinta.ts','src/lib/distinta/collegaArticoli.ts']) report.sourceHashes[f]=createHash('sha256').update(await readFile(path.join(root,f))).digest('hex');
 server=await createServer({configFile:false,root,envDir:temporary,cacheDir:path.join(output,'vite-cache'),appType:'custom',logLevel:'error',optimizeDeps:{entries:['scripts/computo-materiali-browser-harness.tsx']},resolve:{alias:[
  {find:/^@\/(?:contexts\/AuthContext|hooks\/(?:usePermissions|useComputoCommessa|useMezziPerNolo|usePianoAcquistiComputo|usePianoRisorseComputo)|integrations\/supabase\/client)$/,replacement:virtualId},
  {find:/^@\/components\/computo\/commessa\/OrderComputoTab$/,replacement:lazyId},
  {find:'computo-materiali-qa-stubs',replacement:virtualId},{find:'@',replacement:path.join(root,'src')}
 ]},plugins:[react(),{name:'isolated-computo-qa',resolveId:id=>[virtualId,lazyId].includes(id)?id:undefined,load:id=>id===virtualId?stubs:id===lazyId?'export default function UnopenedFullEditor(){ return null; }':undefined,configureServer(vite){vite.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!==fixturePath)return next();vite.transformIndexHtml(fixturePath,'<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>Computo QA locale</title></head><body><div id="root"></div><script type="module" src="/scripts/computo-materiali-browser-harness.tsx"></script></body></html>').then(html=>{res.setHeader('Content-Type','text/html');res.end(html);}).catch(e=>{res.statusCode=500;res.end(String(e));});});}}],server:{host:'127.0.0.1',port:0,hmr:false}});
 await new Promise((resolve,reject)=>{server.httpServer.once('error',reject);server.httpServer.listen(0,'127.0.0.1',resolve);});
 const address=server.httpServer.address();assert(address&&typeof address!=='string');const origin=`http://127.0.0.1:${address.port}`;
 for(const executablePath of await cachedExecutables(chromium)) {try{browser=await chromium.launch({executablePath,headless:true});report.browser=executablePath;break;}catch(e){report.errors.push({launch:executablePath,error:String(e)});}}
 assert(browser,'A cached Chromium browser is required; no installation attempted.');
 for(const viewport of [{width:1280,height:800},{width:375,height:812}]){
  const context=await browser.newContext({viewport,locale:'it-IT'});const page=await context.newPage();currentPage=page;
  page.on('request',r=>pendingRequests.add(r.url()));page.on('requestfinished',r=>pendingRequests.delete(r.url()));page.on('requestfailed',r=>pendingRequests.delete(r.url()));
  page.on('pageerror',e=>report.errors.push(String(e)));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('data:'))return route.continue();report.externalRequests.push(url);return route.abort();});
  console.log('Opening synthetic fixture',viewport);
  await page.goto(origin+fixturePath,{waitUntil:'networkidle',timeout:120000});
  // Inspect the untouched DOM and screenshot before interacting.
  const initial=await page.getByRole('dialog').innerText();await writeFile(path.join(output,`${viewport.width}-initial.txt`),initial);
  await page.screenshot({path:path.join(output,`${viewport.width}-initial.png`)});
  await expect(page.getByRole('tab',{name:/Controllo/})).toHaveAttribute('aria-selected','true');
  assert.equal((await page.evaluate(()=>window.__computoQA.ai)).length,0);
  await page.getByRole('tab',{name:/Materiali/}).click();
  const row=page.locator('[data-materiale="Battiscopa in gres porcellanato h 8 cm"]');await expect(row).toBeVisible();
  await row.getByText('Origine e calcolo',{exact:true}).click();await expect(row).toContainText('Cella D7');
  await row.getByText('Rettifica il fabbisogno',{exact:true}).click();
  const group=row.getByRole('group',{name:/Rettifica di/});await group.getByLabel(/Quantità tecnica netta/).fill('50');await group.getByLabel(/Sfrido/).fill('10');
  await group.getByLabel('Motivazione della rettifica',{exact:true}).fill('Rilievo sintetico');await group.getByLabel('Fonte tecnica della rettifica',{exact:true}).fill('Misura QA');
  await expect(group).toContainText('Dopo: 50 nette, 55 lorde');await group.getByRole('button',{name:'Applica la rettifica',exact:true}).click();
  await expect(row.getByRole('checkbox')).not.toBeChecked();await row.getByRole('checkbox').click();
  const dimensions=await page.getByRole('dialog').evaluate(el=>({width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}));
  await page.screenshot({path:path.join(output,`${viewport.width}-materials.png`)});
  await writeFile(path.join(output,`${viewport.width}-overflow.json`),JSON.stringify(await page.getByRole('dialog').evaluate(el=>[...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>innerWidth+2||n.getBoundingClientRect().left < -2).slice(0,20).map(n=>({tag:n.tagName,cls:n.className,text:n.textContent.slice(0,100),rect:n.getBoundingClientRect().toJSON()}))),null,2));
  assert(dimensions.scrollWidth<=dimensions.clientWidth+2,'Dialog must not overflow horizontally');
  const footer=page.getByRole('button',{name:/Salva le proposte/});const box=await footer.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=viewport.height+1,'Save button remains visible');
  await page.screenshot({path:path.join(output,`${viewport.width}-materials.png`)});
  await footer.click();await expect.poll(async()=> (await page.evaluate(()=>window.__computoQA.writes)).length).toBe(1);
  const state=await page.evaluate(()=>window.__computoQA);assert.equal(state.ai.length,0);assert.deepEqual(state.forbidden,[]);assert(state.writes[0].args.p_righe.every(r=>r.quantita_calcolata>0));assert(state.writes[0].args.p_righe.some(r=>r.quantita_calcolata===55));
  await page.evaluate(async () => {
    const state=window.__computoQA.readArchive(); const plan=state.raw._rettifiche_fabbisogno_v1;
    plan.revisione++; const key=Object.keys(plan.correzioni)[0];
    plan.correzioni[key]={...plan.correzioni[key],quantita_netta:70,motivazione:'Rilievo da altro dispositivo',utente:'altro-utente-qa'};
    state.updated_at='remote-v2';window.__computoQA.setArchive(state);
    await window.__computoQAClient.invalidateQueries({queryKey:['rettifiche-fabbisogno']});
  });
  const conflict=page.getByRole('region',{name:'Rettifiche diverse tra dispositivo e computo'});
  await expect(conflict).toBeVisible();await expect(footer).toBeDisabled();await conflict.scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(output,`${viewport.width}-conflict.png`)});
  await conflict.getByRole('button',{name:'Usa rettifica salvata',exact:true}).click();
  await expect(conflict).toHaveCount(0);await expect(footer).toBeEnabled();await expect(row.getByRole('checkbox')).not.toBeChecked();
  report.results.push({viewport,status:'passed',checks:['semantic exception default','no automatic AI','source cell','correction calculation','selection reset','positive proposals only','footer visible','no horizontal overflow','remote/local conflict blocks save','explicit saved choice resets selection'],dimensions,aiCalls:state.ai.length,proposalSaves:state.writes.length});
  await context.close();
 }
 assert.deepEqual(report.externalRequests,[]);assert.deepEqual(report.errors,[]);
} catch(e){failed=true;report.pendingRequests=[...pendingRequests];if(currentPage){await currentPage.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});await writeFile(path.join(output,'failure.html'),await currentPage.content().catch(()=>''));}report.failure=String(e?.stack||e);console.error(report.failure);} finally{await browser?.close();await server?.close();report.finishedAt=new Date().toISOString();await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));await rm(temporary,{recursive:true,force:true});}
console.log(JSON.stringify({output,results:report.results,externalRequests:report.externalRequests.length,failed}));
if(failed)process.exitCode=1;
