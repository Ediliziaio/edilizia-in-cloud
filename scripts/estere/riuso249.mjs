// Solo sul server demo isolato con autenticazione di due operatori fittizi.
// node scripts/estere/riuso249.mjs archivio.zip lettura.ocr.json
import {chromium,webkit} from 'playwright'
if(!process.argv[2]||!process.argv[3]) throw Error('Servono archivio ZIP e indice OCR locale')
const all=[],origin='http://127.0.0.1:48149';

async function open(engine,j){
 const b=await engine.launch();all.push(b)
 const p=await b.newPage({viewport:{width:1540,height:1000},locale:'it-IT',serviceWorkers:'block'})
 const name=engine.name()
 p.setDefaultTimeout(90000)
 let injected=false
 await p.route('**/*',r=>{
 const u=new URL(r.request().url())
 if(u.origin!==origin||u.pathname.startsWith('/functions/'))return r.abort()
 if(!injected && r.request().method()==='GET' && /rest\/v1\/(profiles|user_roles)$/.test(u.pathname)){
 injected=true
 return r.fulfill({status:503,json:{code:'PGRST002'}})
 }
 return r.continue()
 })
 p.on('pageerror',e=>console.log(name,e.message.slice(0,110)))
 p.on('response',async r=>{
 const path=new URL(r.url()).pathname
 if(path.includes('estere_')||r.status()>399)console.log(name,path.split('/').pop(),r.status(),r.status()>399?await r.json().then(x=>x.code).catch(()=>''):'')
 })
 await p.goto(origin+(j?'/?secondo':'/'),{waitUntil:'domcontentloaded',timeout:180000})
 await p.waitForFunction(()=>window.uid,undefined,{timeout:150000})
 const uid=await p.evaluate(()=>window.uid)
 if(uid!=='d3000000-0000-4000-a000-00000000001'+j)throw Error('operator')
 console.log(name,'auth ok')
 const modal=p.locator('.estere-pannello')
 await modal.waitFor({timeout:150000})
 await modal.getByText('Controlla duplicati e coppie').click()
 await p.setInputFiles('input[accept*=zip]',[process.argv[2],process.argv[3]])
 await p.waitForFunction(()=>document.querySelectorAll('.estere-pannello article').length===249,null,{timeout:220000})
 console.log(name,await modal.locator('nav').innerText());console.log(name,'249',await modal.getByText('Testo OCR locale da controllare').count())
 if(!/^\d{10}$/.test(await modal.getByLabel('Partita IVA polacca').inputValue()))throw Error('Anagrafica PL non riconosciuta')
 await modal.getByText('Verifica nel registro locale').click()

 await modal.getByText('Apri 19 ricevute per le bozze').waitFor({timeout:150000})
 if(!injected||await modal.getByText(/^Importa \d+ ricevute$/).count())throw Error('check')
 await modal.getByText('Apri 19 ricevute per le bozze').click()
 const links=modal.getByText(/Apri documento · bozza/)
 await links.nth(18).waitFor()
 const ids=await links.evaluateAll(xs=>xs.map(x=>x.getAttribute('href')).sort())
 if(ids.length!==19||ids.includes(null)||new Set(ids).size!==19)throw Error('duplicati')
 console.log(name,'recupero 503 e 19 riusi OK')
 return ids
}
;(async()=>{try{
 const [a,b]=await Promise.all([open(chromium,0),open(webkit,1)])
 if(JSON.stringify(a)!==JSON.stringify(b))throw Error('divergenza')
 console.log('stesse bozze')
}finally{await Promise.all(all.map(b=>b.close()))}})().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
