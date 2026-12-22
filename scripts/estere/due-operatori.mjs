import {chromium,webkit} from 'playwright'
const all=[],origin='http://127.0.0.1:48149';
// Usare solo con il server pilota locale su registro vuoto. Argomenti ZIP e JSON OCR.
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
 let perso=false
 await p.route('**/rest/v1/rpc/estere_con_allegati',async route=>{
 if(!perso&&route.request().postDataJSON().p_conferma){
 perso=true
 const response=await route.fetch({timeout:45000})
 console.log(name,'risposta simulata persa',response.status())
 return route.fulfill({status:504,json:{message:'simulazione'}})
 }
 return route.continue()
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
 await modal.getByText('Importa 19 ricevute').waitFor()
 console.log(name,'19 coppie pronte')
 return {p,modal,name}
}
(async()=>{
try{
 const sessions=await Promise.all([open(chromium,0),open(webkit,1)])
 const [x,y]=sessions.map(s=>s.modal)

 for(const m of [x,y])await m.getByText('Passa la revisione a un collega').click()
 const voce=m=>m.locator("article select:has(option[value=''])").filter({hasText:"Richiedi chiarimenti"}).first()
 console.log('aperto',await voce(x).count());sessions.forEach(s=>s.p.setDefaultTimeout(12000));await voce(x).selectOption({label:'Richiedi chiarimenti'})
 console.log('selezionato');await x.getByText('Condividi decisioni').click()
 console.log('clic'); await x.getByText('Revisione condivisa · 1',{exact:true}).waitFor()
 await y.getByText('Condividi decisioni').click()
 await y.getByText(/Un altro operatore/).waitFor()
 await y.getByText('Controlla revisione').click()
 await y.getByText('Applica revisione').click()
 if(await voce(y).inputValue()!=='Richiedi chiarimenti')throw Error('revisione')
 console.log('conflitto e passaggio OK')

 sessions.forEach(s=>s.p.setDefaultTimeout(120000))
 await Promise.all(sessions.map(async({p,modal,name})=>{
 await modal.locator('fieldset').filter({hasText:'Drutex'}).getByRole('checkbox').check()
 await modal.getByText('Importa 19 ricevute').click()
 await modal.getByText('Apri 19 ricevute per le bozze').click()
 await p.waitForFunction(()=>document.querySelectorAll('.estere-pannello > .estere-elenco fieldset').length===19)
 console.log(name,'19 ricevute')
 const cards=modal.locator('fieldset:visible')
 for(let i=0;i<19;i++){
 const card=cards.nth(i)
 await card.locator('select').first().selectOption(['servizi','spediti','italia'][i%3])
 await card.locator('select').last().selectOption('22')
 await card.locator('input[type=date]').first().fill('2025-02-01')
 await card.locator('input[type=date]').last().fill('2025-02-01')
 await card.locator('input[type=checkbox]').check()
 }
 await modal.getByText('Prepara 19 bozze',{exact:true}).waitFor()
 console.log(name,'19 bozze pronte')
 }))
 await Promise.all(sessions.map(async({p,modal,name})=>{
 await modal.getByText('Prepara 19 bozze',{exact:true}).click()
 await modal.getByText(/Apri documento · bozza/).nth(18).waitFor()
 console.log(name,'19 bozze OK')
 }))
}finally{await Promise.all(all.map(b=>b.close()))}
})().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
