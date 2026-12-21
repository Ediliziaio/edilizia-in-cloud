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
 await p.waitForFunction(()=>window.uid,undefined,{timeout:300000})
 const uid=await p.evaluate(()=>window.uid)
 if(uid!=='d3000000-0000-4000-a000-00000000001'+j)throw Error('operator')
 console.log(name,'auth ok')
 const modal=p.locator('.estere-pannello')
 await modal.waitFor({timeout:300000})
 const row=modal.locator('fieldset').filter({hasText:'TEST-150'})
 await row.getByText('Fascicolo e pagamenti').click()
 const pane=row.locator('details').filter({hasText:'Simulazione locale'}).first()
 await pane.getByText(/Residuo demo/).waitFor({timeout:40000})
 return pane
}
try{
 const [a,b]=await Promise.all([open(chromium,0),open(webkit,1)])
 const config=async pane=>{
  await pane.getByText(/Conti aziendali/).click()
  for(const [i,codice] of ['13.04','FX.01','FX.02','FX.03','FX.04'].entries()){
   const sel=pane.locator('details').filter({hasText:'Salva conti'}).locator('select').nth(i)
   const id=await sel.locator('option').filter({hasText:codice+' ·'}).first().getAttribute('value',{timeout:10000})
   await sel.selectOption(id)
  }
 }
 await Promise.all([a,b].map(p=>p.getByText(/Conti aziendali/).waitFor({timeout:25000})))
 if(await a.getByText(/Da configurare/).count()){
  await Promise.all([config(a),config(b)])
  await a.getByText('Salva conti').click()
  await b.getByText(/Un altro operatore/).waitFor({timeout:25000})
  if(!await b.getByText('Salva conti').isDisabled())throw Error('Conflitto')
  await b.getByText('Ricarica piano').click()
  await b.getByText(/Configurati · v1/).waitFor()
  console.log('piano condiviso e conflitto protetto')
 }
 if(await a.getByText('Simula rientro SdI').count())await a.getByText('Simula rientro SdI').click()
 await b.getByText('Rientro simulato collegato').waitFor({timeout:25000})
 console.log('rientro visibile')
 if(await a.getByText('Abbina automaticamente i bonifici').count())await Promise.all([a,b].map(p=>p.getByText('Abbina automaticamente i bonifici').click()))
 for(const p of [a,b])await p.getByText(/Residuo demo 0,00/).waitFor({timeout:30000})
 console.log('saldo zero sui due browser')
 await a.page().waitForTimeout(33000)
 for(const pane of [a,b])if(!await pane.isVisible())throw Error("Fascicolo chiuso al refresh")
 await Promise.all([a,b].map(p=>p.getByText('Registra cambi demo in prima nota').click()))
 for(const p of [a,b])await p.getByText(/Scritture di prova 2/).waitFor({timeout:30000})
 console.log('due scritture sui due browser')
 for(const p of [a,b]){
 await p.getByText('Simula differenza cambio').click()
 for(const [i,s] of ['1000','900','450','515','5'].entries())await p.locator('input[inputmode=decimal]').nth(i).fill(s)
 await p.getByText(/Perdita 10,00/).waitFor({timeout:5000})
 }
 console.log('cambio verificato')
}finally{await Promise.all(all.map(x=>x.close()))}
