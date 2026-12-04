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
 server=await createServer({configFile:false,root,envDir:temporary,cacheDir:path.join(temporary,'cache'),appType:'custom',logLevel:'error',optimizeDeps:{entries:['scripts/master-oda-browser-harness.tsx']},resolve:{alias:[
 {find:'@/integrations/supabase/client',replacement:id},{find:'@/lib/orders/refreshMaterialQueries',replacement:id},{find:'@/lib/campo/lingua/LinguaCampo',replacement:id},{find:'@',replacement:path.join(root,'src')}
 ]},plugins:[react(),{name:'master-oda-qa',resolveId:source=>source===id||source==='virtual:master-oda-boundary'?id:undefined,load:source=>source===id?stubs:undefined,configureServer(vite){vite.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!==urlPath)return next();vite.transformIndexHtml(urlPath,'<!doctype html><html lang="it"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>ODA desktop QA</title></head><body><div id="root"></div><script type="module" src="/scripts/master-oda-browser-harness.tsx"></script></body></html>').then(html=>{res.setHeader('content-type','text/html');res.end(html);}).catch(next);});}}],server:{host:'127.0.0.1',port:0,hmr:false}});
 await server.listen();const port=server.httpServer.address().port,origin=`http://127.0.0.1:${port}`;
 let executablePath=chromium.executablePath();try{await access(executablePath,constants.X_OK);}catch{executablePath='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';}
 browser=await chromium.launch({executablePath,headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin)||url.startsWith('data:'))return route.continue();report.externalRequests.push(url);return route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));
 await page.goto(origin+urlPath,{waitUntil:'networkidle'});await expect(page.getByRole('heading')).toBeVisible();
 await page.screenshot({path:path.join(output,'desktop-iniziale.png'),fullPage:true});
 await expect(page.getByText('122,00 €',{exact:true})).toBeVisible();
 await page.getByLabel('Sconto finale',{exact:true}).selectOption('percent');await page.getByLabel('Valore sconto').fill('10 + 5');
 await expect(page.getByText('104,31 €',{exact:true})).toBeVisible();assert.equal(await page.evaluate(()=>window.odaQa.calls.length),0);
 await page.screenshot({path:path.join(output,'desktop-sconto.png'),fullPage:true});
 await page.getByRole('button',{name:'Applica sconto'}).click();await expect(page.getByLabel('Sconto finale',{exact:true})).toBeDisabled();
 await page.evaluate(()=>window.odaQa.resolve({error:{code:'40001',message:'Ordine aggiornato: riaprilo'}}));
 await expect(page.getByLabel('Sconto finale',{exact:true})).toBeEnabled();await expect(page.getByLabel('Valore sconto')).toHaveValue('10 + 5');
 assert.equal(await page.evaluate(()=>window.odaQa.refreshes),0);await page.evaluate(()=>{window.odaQa.success=true;});
 await page.getByRole('button',{name:'Applica sconto'}).click();await expect.poll(()=>page.evaluate(()=>window.odaQa.refreshes)).toBe(1);
 assert.equal(await page.evaluate(()=>window.odaQa.calls[1].args.p_valore),14.5);
 const dimensions=await page.evaluate(()=>({body:document.body.scrollWidth,viewport:innerWidth}));assert.ok(dimensions.body<=dimensions.viewport);
 await page.goto(origin+urlPath+'?readonly',{waitUntil:'networkidle'});await expect(page.getByRole('button',{name:'Applica sconto'})).toHaveCount(0);
 report.checks=['live totals','no write before confirmation','busy control','stale-version draft preserved','success refresh','consecutive discounts','desktop no overflow','readonly'];
 assert.deepEqual(report.externalRequests,[]);assert.deepEqual(report.errors,[]);
 report.sourceSha256=createHash('sha256').update(await readFile(path.join(root,'src/components/orders/OdaScontoFinale.tsx'))).digest('hex');
 report.pass=true;
} catch(e){report.pass=false;report.failure=String(e.stack||e);process.exitCode=1;}
finally{await browser?.close();await server?.close();await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));await rm(temporary,{recursive:true,force:true});}
console.log(JSON.stringify({output,...report}));
