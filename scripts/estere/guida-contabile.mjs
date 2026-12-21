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
 await p.setInputFiles('input[accept*=zip]',{name:'prova.pdf',mimeType:'application/pdf',buffer})
 await modal.getByText('Verifica e prepara bozza',{exact:true}).click()
 const form=modal.locator('article fieldset')
 for(const [k,v] of Object.entries({'Numero originale':'TEST-143','Data fattura':'2025-01-03','Imponibile originale in EUR':'1000','Fornitore':'Fornitore demo','ID fiscale':'1234567A','Paese':'IE','Via':'Example Road 1','CAP':'D04 TEST','Comune':'Dublin','Ricevuta il':'2025-01-04','Data integrazione':'2025-01-05'})){
   await form.getByLabel(k,{exact:true}).fill(v)
 }
 await form.locator('select').first().selectOption('servizi')
 await form.locator('select').last().selectOption('22')
 if(await form.getByLabel('Scadenza pagamento').inputValue()!=='2025-02-03')throw Error('scadenza PDF')
 await form.getByLabel('Registra anche').check()
 await form.getByLabel('Crea il fornitore').check()
 await form.getByLabel('Cantiere').selectOption('d3000000-0000-4000-a000-000000000022',{timeout:10000})
 await form.getByText('Controlla riepilogo').click()
 await form.getByText(/TD17/).waitFor()
 return modal
}
import {PDFDocument} from 'pdf-lib'
const pdf=await PDFDocument.create()
pdf.addPage().drawText('Fattura DEMO TEST-143 1000 EUR Due date: 2025-02-03',{x:40,y:730,size:12})
const buffer=Buffer.from(await pdf.save())
try{
 const sessions=await Promise.all([open(chromium,0),open(webkit,1)])
 await Promise.all(sessions.map(async modal=>{
   await modal.getByText('Crea bozza e contabilizza').click()
   await modal.getByText('Apri ricevuta per la bozza').waitFor({timeout:15000})
 }))
 console.log('2 conferme OK')
}finally{await Promise.all(all.map(b=>b.close()))}
