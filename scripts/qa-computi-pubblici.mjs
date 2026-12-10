/** Runs originals through the actual native upload UI, isolated from all external APIs. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react-swc";
import { chromium } from "@playwright/test";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const dataset=path.resolve(process.argv[2]||'/Users/andriciuc/outputs/computi-pubblici-20261201');
const output=path.resolve(process.argv[3]||path.join(dataset,'gestionale-prima'));
const temp=await mkdtemp(path.join(os.tmpdir(),'eic-public-computi-'));
const virtual='\0public-computo-qa', unopened='\0unopened-document-picker';
const stubs=`export const useAuth=()=>({effectiveCompany:null,user:null});export const supabase=new Proxy({}, {get(){throw Error('Backend is forbidden in this local public-document test')}});`;
const report={startedAt:new Date().toISOString(),isolation:{ai:false,backend:false,realSession:false,reader:'native leggiVociDaFile through ImportaVociDialog',materialContext:'native standard recipes, empty company catalogue and inventory; not company-specific procurement validation'},documents:[],externalRequests:[],errors:[],sourceHashes:{}};
let server,browser;
await mkdir(output,{recursive:true});
try{
 const baseline=await readFile(path.join(dataset,'riferimento-congelato.json'));
 report.referenceSha256=createHash('sha256').update(baseline).digest('hex');
 assert((await readFile(path.join(dataset,'riferimento-congelato.sha256'),'utf8')).startsWith(report.referenceSha256));
 const sources=JSON.parse(await readFile(path.join(dataset,'fonti.json'),'utf8'));
 if(process.env.COMPUTI_VARIANTI==='1'){
  const b=await readFile(path.join(dataset,'varianti-congelate.json'));
  report.stressReferenceSha256=createHash('sha256').update(b).digest('hex');
  assert.equal((await readFile(path.join(dataset,'varianti-congelate.sha256'),'utf8')).trim(),report.stressReferenceSha256);
  sources.push(...JSON.parse(b).cases);
 }
 for(const f of ['src/components/computo/ImportaVociDialog.tsx','src/lib/computo/leggiVoci.ts','src/lib/computo/leggiFileComputo.ts','src/lib/computo/pdfTabellare.ts','supabase/functions/_shared/computoPdfTabellare.ts','supabase/functions/_shared/computoPdfSottovoci.ts','supabase/functions/_shared/computoPdfContesto.ts','supabase/functions/_shared/computoStrutturato.ts','src/lib/distinta/generaDistinta.ts','scripts/computi-pubblici-harness.tsx']) report.sourceHashes[f]=createHash('sha256').update(await readFile(path.join(root,f))).digest('hex');
 server=await createServer({configFile:false,root,envDir:temp,cacheDir:path.join(output,'vite-cache'),appType:'custom',logLevel:'error',
 optimizeDeps:{entries:['scripts/computi-pubblici-harness.tsx']},resolve:{alias:[
 {find:/^@\/(?:contexts\/AuthContext|integrations\/supabase\/client)$/,replacement:virtual},
 {find:/^(?:\.\/DocumentiDelGestionale|@\/components\/computo\/DocumentiDelGestionale)$/,replacement:unopened},
 {find:'@',replacement:path.join(root,'src')}]},plugins:[react(),{name:'public-computi-local',resolveId:id=>[virtual,unopened].includes(id)?id:undefined,
 load:id=>id===virtual?stubs:id===unopened?'export const DocumentiDelGestionale=()=>null;':undefined,
 configureServer(vite){vite.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!=='/public-computi-qa')return next();
 vite.transformIndexHtml('/public-computi-qa','<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>Importazione computi pubblici · QA locale</title></head><body><div id="root"></div><script type="module" src="/scripts/computi-pubblici-harness.tsx"></script></body></html>').then(html=>{res.setHeader('Content-Type','text/html');res.end(html);}).catch(e=>{res.statusCode=500;res.end(String(e))});});}}],server:{host:'127.0.0.1',port:0,hmr:false}});
 await new Promise((ok,no)=>{server.httpServer.once('error',no);server.httpServer.listen(0,'127.0.0.1',ok)});
 const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
 browser=await chromium.launch({executablePath:path.join(os.homedir(),'Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell'),headless:true});
 for(const source of sources.filter(s=>s.status==='downloaded')){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'it-IT'}); const page=await context.newPage();
  page.on('pageerror',e=>report.errors.push({document:source.id,error:String(e)}));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('data:')||url.startsWith('blob:'))return route.continue();report.externalRequests.push(url);return route.abort()});
  assert.equal(createHash('sha256').update(await readFile(source.file)).digest('hex'),source.sha256);
  const row={id:source.id,sha256:source.sha256,pages:source.pages,derived:!!source.derived,expected:source.expected}; const start=performance.now();
  try{
   await page.goto(origin+'/public-computi-qa',{waitUntil:'networkidle',timeout:120000});
   if(!report.initialDom){report.initialDom=await page.getByRole('dialog').innerText();await page.screenshot({path:path.join(output,'inizio.png')})}
   await page.locator('input[type=file]').setInputFiles(source.file);
   await page.waitForFunction(()=>!!document.querySelector('[role=alert]')||[...document.querySelectorAll('button')].some(b=>/^Aggiungi \d+ voc/.test(b.textContent||'')),{},{timeout:180000});
   row.ui=await page.getByRole('dialog').innerText();
   if(await page.getByRole('table',{name:'Lavorazioni da importare'}).count()){
    // Measure the settled native layout, not a frame of the size transition from file picker to preview.
    await page.getByRole('dialog').evaluate(async el=>{
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     await Promise.all(el.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));
    });
    row.desktop=await page.getByRole('dialog').evaluate(el=>({width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}));
    assert(row.desktop.width>=808,'Desktop preview must have room for quantity, price and amount columns');
   }
   await page.screenshot({path:path.join(output,`${source.id}.png`)});
   if(source.id==='lucca-elettrici'){
    await page.setViewportSize({width:375,height:812});await page.screenshot({path:path.join(output,'lucca-mobile.png')});
    row.mobile=await page.getByRole('dialog').evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));
    assert(row.mobile.scrollWidth<=row.mobile.width+2,'Mobile dialog must not overflow horizontally');
    await page.setViewportSize({width:1440,height:1000});
   }
   const add=page.getByRole('button',{name:/^Aggiungi \d+ voc/});
   if(await add.count()&&await add.isEnabled()){
    await add.click();await page.waitForFunction(()=>!!window.__publicComputo,{},{timeout:30000});
    row.status='read';row.result=await page.evaluate(()=>window.__publicComputo);
    if(source.id==='susa-strade'&&process.env.COMPUTI_VERIFICA_SICUREZZA){
     const ref=JSON.parse(await readFile(process.env.COMPUTI_VERIFICA_SICUREZZA,'utf8'));
     assert.equal(row.result.esito.totaleDocumento,ref.expectedTotal);
     const safety=row.result.nativeRows.filter(v=>v.is_sicurezza);assert.equal(safety.length,ref.safetyRows);
     assert.equal(Math.round(safety.reduce((s,v)=>s+v.importo_computo,0)*100)/100,ref.safetySubtotal);
     for(const expected of ref.selectedRows){const v=safety.find(v=>v.codice_tariffa===expected.code);assert(v);assert.equal(v.quantita,expected.quantity);assert.equal(v.prezzo_unitario_computo,expected.price);assert.equal(v.importo_computo,expected.amount);}
     assert.equal(row.result.materiali.length,0,'Lump-sum roads and safety costs are not direct material purchases');
     assert(row.ui.includes(`${ref.excludedAnalysisPages} pagine di analisi prezzi`));row.safetyChecks='passed';
    }
   }else{row.status='needs-review-or-server';row.error=await page.getByRole('alert').allTextContents();}
  }catch(e){row.status='error';row.error=String(e);await page.screenshot({path:path.join(output,`${source.id}-failure.png`)}).catch(()=>{})}
  row.elapsedMs=Math.round(performance.now()-start);
  if(process.env.COMPUTI_DIAGNOSTICA==='1'){
   const base64=(await readFile(source.file)).toString('base64');
   const diagnostic=await page.evaluate(b=>window.__diagnosePublicPdf(b),base64);
   await writeFile(path.join(output,`${source.id}-diagnostica.json`),JSON.stringify(diagnostic,null,2));
  }
  report.documents.push(row);
  await writeFile(path.join(output,`${source.id}.json`),JSON.stringify(row,null,2));
  console.log(source.id,row.status,row.result?.voci?.length??0,row.elapsedMs+'ms',row.error??'');await context.close();
 }
 assert.deepEqual(report.externalRequests,[],'No external document upload or AI request permitted');
}catch(e){report.failure=String(e?.stack||e);console.error(report.failure);process.exitCode=1;}
finally{await browser?.close();await server?.close();await rm(temp,{recursive:true,force:true});report.finishedAt=new Date().toISOString();await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify({output,documents:report.documents.map(d=>({id:d.id,status:d.status,rows:d.result?.voci?.length})),externalRequests:report.externalRequests.length,errors:report.errors.length}));
