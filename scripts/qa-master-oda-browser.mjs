/** Actual desktop component; synthetic boundary only, no .env or remote backend. */
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react-swc';
import {chromium,expect} from '@playwright/test';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.resolve(process.argv[2]||path.join(root,'.tmp/master-oda-browser'));
const temporary=await mkdtemp(path.join(tmpdir(),'eic-master-oda-'));
const id='\0master-oda-boundary',urlPath='/master-oda-qa';
const stubs=`export const qa={calls:[],resolve:null,success:false,refreshes:0};
 export const supabase={rpc:(name,args)=>{qa.calls.push({name,args});return qa.success?Promise.resolve({error:null}):new Promise(resolve=>{qa.resolve=resolve;});}};
 export const refreshMaterialQueries=()=>{qa.refreshes++;};
 export const useT=()=>text=>text;export const intlCampo=()=> 'it-IT';`;
let server,browser;const report={synthetic:true,productionWrites:false,externalRequests:[],errors:[],checks:[]};
try{
 await mkdir(output,{recursive:true});
 server=await createServer({configFile:false,root,envDir:temporary,cacheDir:path.join(temporary,'cache'),appType:'custom',logLevel:'error',optimizeDeps:{entries:['scripts/master-oda-browser-harness.tsx'],exclude:['pdfjs-dist']},resolve:{alias:[{find:/^pdfjs-dist$/,replacement:'pdfjs-dist/legacy/build/pdf.mjs'},{find:/^pdfjs-dist\/build\/pdf\.worker\.min\.mjs/,replacement:'pdfjs-dist/legacy/build/pdf.worker.min.mjs'},
 {find:'@/integrations/supabase/client',replacement:id},{find:'@/lib/orders/refreshMaterialQueries',replacement:id},{find:'@/lib/campo/lingua/LinguaCampo',replacement:id},{find:'@',replacement:path.join(root,'src')}
 ]},plugins:[react(),{name:'master-oda-qa',resolveId:source=>source===id||source==='virtual:master-oda-boundary'?id:undefined,load:source=>source===id?stubs:undefined,configureServer(vite){vite.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!==urlPath)return next();vite.transformIndexHtml(urlPath,'<!doctype html><html lang="it"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>ODA desktop QA</title></head><body><div id="root"></div><script type="module" src="/scripts/master-oda-browser-harness.tsx"></script></body></html>').then(html=>{res.setHeader('content-type','text/html');res.end(html);}).catch(next);});}}],server:{host:'127.0.0.1',port:0,hmr:false}});
 await server.listen();const port=server.httpServer.address().port,origin=`http://127.0.0.1:${port}`;
 let executablePath=chromium.executablePath();try{await access(executablePath,constants.X_OK);}catch{executablePath='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';}
 browser=await chromium.launch({executablePath,headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin)||url.startsWith('data:'))return route.continue();report.externalRequests.push(url);return route.abort();});
 const page=await context.newPage();page.on('console',m=>{if(m.type()==='error')console.log('BROWSER',m.text());});page.on('pageerror',e=>report.errors.push(String(e)));
 await page.goto(origin+urlPath,{waitUntil:'networkidle',timeout:90000});await expect(page.getByRole('heading')).toBeVisible();
 await page.screenshot({path:path.join(output,'desktop-iniziale.png'),fullPage:true});
 // Senza sconti il totale non si ripete: è già in fondo alla tabella dell'ordine. Compare appena si sceglie uno sconto.
 await expect(page.getByText('122,00 €',{exact:true})).toHaveCount(0);
 await page.getByLabel('Sconto finale',{exact:true}).selectOption('percent');await expect(page.getByText('122,00 €',{exact:true})).toBeVisible();
 await page.getByLabel('Valore sconto').fill('10 + 5');
 await expect(page.getByText('104,31 €',{exact:true})).toBeVisible();assert.equal(await page.evaluate(()=>window.odaQa.calls.length),0);
 await page.screenshot({path:path.join(output,'desktop-sconto.png'),fullPage:true});
 await page.getByRole('button',{name:'Applica sconto'}).click();await expect(page.getByLabel('Sconto finale',{exact:true})).toBeDisabled();
 await page.evaluate(()=>window.odaQa.resolve({error:{code:'40001',message:'Ordine aggiornato: riaprilo'}}));
 await expect(page.getByLabel('Sconto finale',{exact:true})).toBeEnabled();await expect(page.getByLabel('Valore sconto')).toHaveValue('10 + 5');
 assert.equal(await page.evaluate(()=>window.odaQa.refreshes),0);await page.evaluate(()=>{window.odaQa.success=true;});
 await page.getByRole('button',{name:'Applica sconto'}).click();await expect.poll(()=>page.evaluate(()=>window.odaQa.refreshes)).toBe(1);
 assert.equal(await page.evaluate(()=>window.odaQa.calls[1].args.p_valore),14.5);
 const dimensions=await page.evaluate(()=>({body:document.body.scrollWidth,viewport:innerWidth}));assert.ok(dimensions.body<=dimensions.viewport);
 await page.goto(origin+urlPath+'?readonly',{waitUntil:'networkidle',timeout:90000});await expect(page.getByRole('button',{name:'Applica sconto'})).toHaveCount(0);
 await page.goto(origin+urlPath+'?preview',{waitUntil:'networkidle',timeout:90000});
 await expect(page.getByRole('img',{name:'Anteprima del documento originale'})).toBeVisible();
 await expect(page.getByRole('status')).toHaveCount(0);
 const ink=()=>page.locator('canvas').evaluate(canvas=>{const d=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<100&&d[i+1]<100&&d[i+2]<100&&d[i+3]>200)n++;return n;});
 assert.ok(await ink()>100,'PDF text must actually render');
 const firstPage=await page.locator('canvas').evaluate(c=>c.toDataURL());
 await expect(page.getByRole('button',{name:'Pagina precedente'})).toBeDisabled();
 await page.getByRole('button',{name:'Pagina successiva'}).click();await expect(page.getByText('Pagina 2 di 2')).toBeVisible();await expect.poll(()=>page.locator('canvas').evaluate(c=>c.toDataURL())).not.toBe(firstPage);await expect(page.getByRole('status')).toHaveCount(0);await expect.poll(ink).toBeGreaterThan(100);
 await expect(page.getByRole('button',{name:'Pagina successiva'})).toBeDisabled();
 await page.getByRole('button',{name:'Pagina precedente'}).click();await expect(page.getByText('Pagina 1 di 2')).toBeVisible();await expect(page.getByRole('status')).toHaveCount(0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await expect(page.getByRole('status')).toHaveCount(0);
 await page.screenshot({path:path.join(output,'desktop-originale-pdf.png'),fullPage:true});
 assert.equal(page.frames().length,1);
 await page.setViewportSize({width:390,height:844});await expect(page.getByRole('status')).toHaveCount(0);await expect.poll(ink).toBeGreaterThan(100);
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'narrow preview must fit');
 await page.screenshot({path:path.join(output,'anteprima-stretta.png'),fullPage:true});
 report.checks=['live totals','no write before confirmation','busy control','stale-version draft preserved','success refresh','consecutive discounts','desktop no overflow','readonly','local PDF rendered pixels','multipage navigation bounds','PDF no iframe or external requests','narrow PDF preview'];
 assert.deepEqual(report.externalRequests,[]);assert.deepEqual(report.errors,[]);
 report.previewSha256=createHash('sha256').update(await readFile(path.join(root,'src/components/orders/AnteprimaLocaleOda.tsx'))).digest('hex');
 report.sourceSha256=createHash('sha256').update(await readFile(path.join(root,'src/components/orders/OdaScontoFinale.tsx'))).digest('hex');
 report.pass=true;
} catch(e){const page=browser?.contexts()[0]?.pages()[0];if(page){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});report.body=await page.locator('body').innerText();}report.pass=false;report.failure=String(e.stack||e);process.exitCode=1;}
finally{await browser?.close();server?.httpServer?.closeAllConnections();await server?.close();await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));await rm(temporary,{recursive:true,force:true});}
console.log(JSON.stringify({output,...report}));
