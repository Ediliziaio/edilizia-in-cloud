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
 await modal.getByText('Controlla duplicati e coppie').click()
 await p.setInputFiles('input[accept*=zip]',[process.argv[2],process.argv[3]])
 await p.waitForFunction(()=>document.querySelectorAll('.estere-pannello article').length===249,null,{timeout:220000})
 console.log(name,'249',await modal.getByText('Testo OCR locale da controllare').count())
 await modal.getByText('PDF da controllare · 70',{exact:true}).click()
 const cards=modal.locator('article')
 if(await cards.count()!==70)throw Error('count')
 return {p,modal,name,cards}
}
(async()=>{try{
 const sessions=await Promise.all([open(chromium,0),open(webkit,1)])
 await Promise.all(sessions.map(async({p,modal,name,cards},j)=>{
 for(let i=j;i<2;i+=2){
 const row=cards.nth(i)
 await row.locator('select').filter({hasText:'Richiedi chiarimenti'}).selectOption({label:'Verificata per inserimento manuale'})
 await row.getByText('Controlla e registra PDF').click()
 const inputs=await row.locator('fieldset input[type=text]').evaluateAll(xs=>xs.map(el=>el.value.trim().length))
 if(inputs.length<7||inputs.some(n=>!n))throw Error('Anagrafica incompleta alla riga '+i)
 if(i===j){
   await row.getByText('Anteprima PDF',{exact:true}).click()
   await row.locator('canvas').waitFor({timeout:30000})
   await row.getByText('Chiudi anteprima',{exact:true}).click()
   console.log(name,'anteprima OK')
 }
 await row.getByRole('checkbox').check()

 await row.getByText('Registra solo la ricevuta').click({timeout:15000})
 await row.getByText('Apri ricevuta per la bozza').click({timeout:45000})
 const card=modal.locator('fieldset:visible').filter({hasText:'FBADS-'}).first()
 const label=await card.locator('.estere-id small').first().innerText()
 if(!label.startsWith('IE · N. FBADS-'))throw Error('Paese da verificare')
 const date=label.slice(-10).split('/').reverse().join('-')
 await card.locator('select').first().selectOption('servizi')
 await card.locator('select').last().selectOption('22')
 await card.locator('input[type=date]').first().fill(date)
 await card.locator('input[type=date]').last().fill(date)
 await card.locator('input[type=checkbox]').first().check()
 await modal.getByText(/^Prepara 1 bozz/).click({timeout:15000})
 await card.getByText('Totale fiscale').waitFor({timeout:30000})
 await card.screenshot({path:'../auditNuovo/'+name+'-servizio.png',mask:[card.locator('.estere-id')],maskColor:'#e2e8f0'})
 if(i%10<2)console.log(name,i)
 }
 console.log(name,'PDF registrato')
 }))
}finally{await Promise.all(all.map(b=>b.close()))}})().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
