import {chromium,webkit} from 'playwright'
const all=[],origin='http://127.0.0.1:48149';
// Solo demo isolata. Conferme simulate esclusivamente per verificare la procedura.
async function open(engine,j){
 const b=await engine.launch();all.push(b)
 const p=await b.newPage({viewport:{width:1540,height:1000},locale:'it-IT'})
 const name=engine.name()
 p.setDefaultTimeout(90000)
 await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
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
 const cards=modal.locator('fieldset').filter({hasText:'FBADS-'})
 await cards.nth(29).waitFor()
 async function next(n){
   await modal.getByText('Pagina successiva',{exact:true}).click()
   await modal.getByText('Pagina '+n+' ·',{exact:false}).waitFor()
   await cards.first().waitFor()
 }
 async function prepara(n){
   if(await cards.count()!==n)throw Error('Conteggio inatteso')
   for(let i=0;i<n;i++){
     const card=cards.nth(i)
     if(await card.getByText(/Apri documento · bozza/).count())continue
     const id=await card.locator('.estere-id small').first().innerText()
     if(!id.startsWith('IE · N. FBADS-'))throw Error('Fuori demo')
     const date=id.slice(-10).split('/').reverse().join('-')
     await card.locator('select').first().selectOption('servizi')
     await card.locator('select').last().selectOption('22')
     await card.locator('input[type=date]').first().fill(date)
     await card.locator('input[type=date]').last().fill(date)
     await card.locator('input[type=checkbox]').first().check()
   }
   const done=cards.getByText(/Apri documento · bozza/)
   const count=n-await done.count()
   if(count)await modal.getByText('Prepara '+count+(count===1?' bozza':' bozze'),{exact:true}).click()
   await done.nth(n-1).waitFor({timeout:180000})
   console.log(name,n,'bozze confermate')
 }
 if(j)await next(2)
 await prepara(30)
 if(j){await next(3);await prepara(10)}
}
;(async()=>{try{await Promise.all([open(chromium,0),open(webkit,1)])}
finally{await Promise.all(all.map(b=>b.close()))}})().catch(e=>{console.error(e.message.slice(0,200));process.exitCode=1})
