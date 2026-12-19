/** Actual desktop superadmin components; all service boundaries simulated. */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { chromium, webkit, firefox, expect } from '@playwright/test';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.argv[2] || path.join(root,'.tmp/admin-local-browser'));
const temporary = await mkdtemp(path.join(tmpdir(),'eic-admin-local-'));
const id='\0admin-round2-boundary', urlPath='/admin-round2-qa';
const stubs = `
export const qa={moneyFailure:!location.search.includes('healthy'),briefingFailure:location.search.includes('briefing-error'),emptyMoney:location.search.includes('empty-money'),shrink:false,calls:[],writes:0};
const permissions=new Proxy({allowed_company_ids:null},{get:(target,key)=>key in target?target[key]:key==='bulk_actions'?false:true});
export const useSuperAdminPermissions=()=>({permissions,isLoading:false});
export const useAuth=()=>({user:{id:'qa-admin'},profile:null,role:'super_admin',company:null,isLoading:false,signOut:()=>{throw Error('Not allowed')},impersonateCompany:()=>{throw Error('Not allowed')}});
export const getCachedTokens=()=>{throw Error('No credentials allowed')};export const safeRedirect=()=>{throw Error('No redirect allowed')};export const getSubdomainUrl=(path)=>path;
export const useIsMobile=()=>false;export const useT=()=> (text,args)=>text.replace(/\\{([^}]+)\\}/g,(_,key)=>args?.[key]??'{'+key+'}');
export const intlCampo=()=> 'it-IT';export const CommercialPortalConcealment=({children})=>children;
export const useAdminSidebarBadges=()=>({data:{}});export const getBadgeForNavItem=()=>undefined;
export const AdminNotificationCenter=()=>null;export const QuickLoginPopover=()=>null;export const AdminFirstRunTour=()=>null;export const SilvioFAB=()=>null;export const AdminBottomNav=()=>null;export const AdminMobileSettingsNav=()=>null;
export const ErrorBoundary=({children})=>children;
export const useHealthScores=()=>({data:[],isLoading:false,isError:false});export const useCompanyGroups=()=>({data:[],isLoading:false});export const useConfirm=()=>async()=>{throw Error('No mutation allowed')};
const company={id:'synthetic-company',name:'Impresa sintetica',status:'active',sector:'altro',created_at:'invalid-date',trial_ends_at:null,subscription_plans:null};
const money={mrr_incassato:125,aziende_paganti:1,a_listino_non_fatturato:0,aziende_comped:0,insoluti_n:0,insoluti_totale:0,tool_a_costo_mese:5,calcolato_il:'invalid-date'};
const values={admin_home_soldi:money,admin_home_aziende:[{id:'synthetic-company',nome:'Impresa sintetica',stato:'active',piano:null,stripe:null,creata_il:'2026-01-01',ultimo_accesso:'invalid-date',utenti_totali:2,utenti_attivi_7g:1,ordini_30g:3,preventivi_30g:2,salute:null,insoluto:false,mrr_listino:125,mrr_incassato:125}],admin_home_outreach:{whatsapp:{campagne_in_corso:1,in_coda:0,inviati_oggi:2,risposte_oggi:1,risposte_totali:4,numeri_connessi:1,numeri_totali:1},email:{sequenze_attive:1,in_coda:0,inviati_oggi:2,inviati_7g:5,risposte_7g:1,caselle_attive:1,caselle_in_errore:0,caselle_totali:1},calcolato_il:'2026-01-01'},admin_briefing_operativo:{giorno:'2026-01-01',voci:[],tutto_a_posto:true,calcolato_il:'2026-01-01'}};
function rpc(name){qa.calls.push(name);const failure=(name==='admin_home_soldi'&&qa.moneyFailure)||(name==='admin_briefing_operativo'&&qa.briefingFailure);const result={data:name==='admin_home_soldi'&&qa.emptyMoney?null:values[name]??[],error:failure?{code:'42501',message:'Synthetic read error'}:null};const request={abortSignal:()=>request,then:resolve=>Promise.resolve(result).then(resolve)};return request;}
function from(table){let start=0,producer=false;const request={select:()=>request,eq:(key,value)=>{if(key==='is_producer'&&value)producer=true;return request;},in:()=>request,is:()=>request,not:()=>request,or:()=>request,ilike:()=>request,order:()=>request,limit:()=>request,range:(value)=>{start=value;if(value>=50)qa.shrink=true;return request;},gte:()=>request,lte:()=>request,abortSignal:()=>request,then:resolve=>{qa.calls.push('table:'+table);return Promise.resolve({data:table==='companies'&&!producer?(start>=50?[]:[company]):[],count:table==='companies'?(qa.shrink?1:51):0,error:null}).then(resolve);},insert:()=>{qa.writes++;throw Error('Write forbidden')},update:()=>{qa.writes++;throw Error('Write forbidden')},delete:()=>{qa.writes++;throw Error('Write forbidden')}};return request;}
export const supabase={rpc,from};`;
const modules=['@/contexts/AuthContext','@/hooks/useSuperAdminPermissions','@/hooks/useAdminSidebarBadges','@/hooks/use-mobile','@/hooks/superadmin/useCompanyGroups','@/hooks/useHealthScores','@/components/ui/confirm-dialog','@/integrations/supabase/client','@/utils/safeRedirect','@/utils/subdomainNav','@/lib/campo/lingua/LinguaCampo','@/lib/commercial/visibility','@/components/admin/header/AdminNotificationCenter','@/components/admin/QuickLoginPopover','@/components/admin/AdminFirstRunTour','@/components/admin/AdminBottomNav','@/components/admin/AdminMobileSettingsNav','@/components/silvio/SilvioFAB','@/components/error/ErrorBoundary'];
const engine=process.env.ADMIN_QA_BROWSER || 'chromium';
const browserType={chromium,webkit,firefox}[engine];
if(!browserType)throw Error('Unsupported browser engine');
let server,browser;const report={engine,synthetic:true,productionWrites:false,externalRequests:[],errors:[],checks:[]};
try{
 await mkdir(output,{recursive:true});
 server=await createServer({configFile:false,root,envDir:temporary,cacheDir:path.join(temporary,'cache'),appType:'custom',logLevel:'error',optimizeDeps:{entries:['scripts/admin-round2-browser-harness.tsx']},resolve:{alias:[...modules.map(find=>({find,replacement:id})),{find:'@',replacement:path.join(root,'src')}]},plugins:[react(),{name:'admin-round2-qa',resolveId:source=>source===id||source==='virtual:admin-round2-boundary'?id:undefined,load:source=>source===id?stubs:undefined,configureServer(vite){vite.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!==urlPath)return next();vite.transformIndexHtml(urlPath,'<!doctype html><html lang="it"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Superadmin QA locale</title></head><body><div id="root"></div><script type="module" src="/scripts/admin-round2-browser-harness.tsx"></script></body></html>').then(html=>{res.setHeader('content-type','text/html');res.end(html);}).catch(next);});}}],server:{host:'127.0.0.1',port:0,hmr:false}});
 await server.listen();const port=server.httpServer.address().port,origin='http://127.0.0.1:'+port;
 let executablePath=browserType.executablePath();try{await access(executablePath,constants.X_OK);}catch(error){if(engine!=='chromium')throw error;executablePath='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';}
 browser=await browserType.launch({executablePath,headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('data:'))return route.continue();report.externalRequests.push(new URL(url).origin+new URL(url).pathname);return route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));
 await context.addInitScript(()=>localStorage.setItem('companies_saved_views','null'));
 await page.goto(origin+urlPath,{waitUntil:'networkidle',timeout:90000});await expect(page.getByRole('alert',{name:'Riepilogo economico non disponibile'})).toBeVisible();await expect(page.locator('main').getByText('Chi usa il prodotto',{exact:true})).toBeVisible();await expect(page.getByText('Campagne in uscita',{exact:true})).toBeVisible();await page.screenshot({path:path.join(output,'dashboard-parziale.png'),fullPage:true});
 const others=await page.evaluate(()=>window.adminQa.calls.filter(n=>n!=='admin_home_soldi').length);await page.evaluate(()=>{window.adminQa.moneyFailure=false});await page.getByRole('button',{name:'Riprova riepilogo economico'}).click();await expect(page.getByText('Ricavi ricorrenti mensili',{exact:true})).toBeVisible();assert.equal(await page.evaluate(()=>window.adminQa.calls.filter(n=>n!=='admin_home_soldi').length),others);report.checks.push('partial dashboard error, valid sibling panels, targeted retry');
 const projection = page.getByText('Proiezione annua dei canoni Stripe', { exact: true });
 await projection.click();
 await expect(page.getByText('Costi dei servizi esclusi dalla proiezione', { exact: true })).toBeVisible();
 await page.screenshot({path:path.join(output,'proiezione.png'),fullPage:true});
 await projection.click();
 await expect(page.getByText('Costi dei servizi esclusi dalla proiezione', { exact: true })).toBeHidden();
 report.checks.push('annual projection expands and collapses');
 await expect(page.getByText('Data non disponibile',{exact:true}).first()).toBeVisible();await page.screenshot({path:path.join(output,'dashboard-ripristinata.png'),fullPage:true});report.checks.push('invalid source dates do not crash the page');
 await page.getByRole('link',{name:'Aziende',exact:true}).click();await page.getByRole('link',{name:'Tutte le aziende',exact:true}).click();await expect(page.getByRole('heading',{name:/^Clienti\b/})).toBeVisible();await expect(page.locator('tbody').getByText('Impresa sintetica',{exact:true}).first()).toBeVisible();report.checks.push('actual companies list tolerates null saved preferences');
 await page.locator('button').filter({has:page.locator('svg.lucide-chevron-right')}).last().click();await expect(page.getByText('Pagina non più disponibile',{exact:true})).toBeVisible();await page.screenshot({path:path.join(output,'aziende-pagina-rimossa.png'),fullPage:true});await page.getByRole('button',{name:'Vai alla pagina 1'}).click();await expect(page.locator('tbody').getByText('Impresa sintetica',{exact:true}).first()).toBeVisible();report.checks.push('real paginated query recovers after total shrinks');
 await page.goto(origin+urlPath+'?healthy&briefing-error',{waitUntil:'networkidle'});await expect(page.getByRole('alert',{name:'Riepilogo operativo non disponibile'})).toBeVisible();await page.evaluate(()=>{window.adminQa.briefingFailure=false});await page.getByRole('button',{name:'Riprova riepilogo operativo'}).click();await expect(page.getByText('Nessuna criticità rilevata dai controlli operativi.',{exact:true})).toBeVisible();report.checks.push('briefing read failure remains visible and can recover');
 await page.goto(origin+urlPath+'?healthy&empty-money',{waitUntil:'networkidle'});await expect(page.getByRole('alert',{name:'Riepilogo economico non disponibile'})).toBeVisible();await expect(page.getByText('Ricavi ricorrenti mensili',{exact:true})).toHaveCount(0);report.checks.push('null payload is a read error, never zero totals or perpetual loading');
 await page.goto(origin+urlPath+'?tabs',{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:'Sezioni di collaudo'})).toBeVisible();
 await page.getByRole('button',{name:'Prima del pannello'}).click();await page.keyboard.press('Tab');await expect(page.getByRole('tab',{name:'Prima sezione'})).toBeFocused();await page.keyboard.press('ArrowRight');await expect(page.getByRole('tab',{name:'Ultima sezione'})).toBeFocused();await page.keyboard.press('Home');await expect(page.getByRole('tab',{name:'Prima sezione'})).toBeFocused();await page.screenshot({path:path.join(output,'navigazione-tastiera.png'),fullPage:true});report.checks.push('missing active tab remains reachable by Tab; arrows skip disabled sections');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));await page.setViewportSize({width:1920,height:1080});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));report.checks.push('desktop 1440 and 1920 layouts without horizontal overflow');assert.equal(await page.evaluate(()=>window.adminQa.writes),0);
 assert.deepEqual(report.externalRequests,[]);assert.deepEqual(report.errors,[]);report.pass=true;
}catch(e){const page=browser?.contexts()[0]?.pages()[0];if(page){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});report.body=await page.locator('body').innerText();}report.pass=false;report.failure=String(e.stack||e);process.exitCode=1;}
finally{await browser?.close();server?.httpServer?.closeAllConnections();await server?.close();await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));await rm(temporary,{recursive:true,force:true});}
console.log(JSON.stringify({output,...report}));
process.exit(process.exitCode || 0);
