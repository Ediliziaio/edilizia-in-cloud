import {chromium,webkit} from 'playwright'
const all=[],origin='http://127.0.0.1:48149';
// Solo demo isolata. Conferme simulate esclusivamente per verificare la procedura.
async function open(engine,j){
 const b=await engine.launch();all.push(b)
 const p=await b.newPage({viewport:{width:1540,height:1000},locale:'it-IT'})
 const name=engine.name()
 const tasks=p.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/tasks_personali_e_aree'),{timeout:180000}).then(r=>r.status(),()=>0)
 p.setDefaultTimeout(90000)
 await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 p.on('pageerror',e=>console.log(name,e.message.slice(0,110)))
 p.on('response',async r=>{
 const path=new URL(r.url()).pathname
 if(path.includes('estere_')||r.status()>399)console.log(name,path.split('/').pop(),r.status(),r.status()>399?await r.json().then(x=>x.message).catch(()=>''):'')
 })
 await p.goto(origin+(j?'/?secondo':'/'),{waitUntil:'domcontentloaded',timeout:180000})
 await p.waitForFunction(()=>window.uid,undefined,{timeout:150000})
 const uid=await p.evaluate(()=>window.uid)
 if(uid!=='d3000000-0000-4000-a000-00000000001'+j)throw Error('operator')
 console.log(name,'auth ok')
 p.on('response',async r=>{if(r.url().includes('tasks_personali_e_aree'))console.log(name,'tasks',r.status(),r.status()>399?(await r.json()).message:'')})
 const modal=p.locator('.estere-pannello')
 await modal.waitFor({timeout:150000})
 await modal.getByText('Controlla duplicati e coppie').click()

 if(await tasks!==200)throw Error('Permessi attività non verificati')
 const batch=docs.filter((_,k)=>k%2===j)
 await p.setInputFiles('input[accept*=zip]',batch.map(x=>({name:'demo-'+x.i+'.pdf',mimeType:'application/pdf',buffer:Buffer.from(zip[index.find(y=>y.i===x.i).name])})))
 for(const x of batch){
 if(done.includes(x.n))continue
 const row=modal.locator('article').filter({hasText:'demo-'+x.i+'.pdf'})
 await row.getByText('Rivedi originale e dati').click({timeout:180000})
 const form=modal.locator('article fieldset')
 if(!await form.count()){console.log(name,'bloccato',x.i);await modal.getByText('← Torna al lotto').click();continue}
 for(const [k,v] of Object.entries({'Numero originale':x.n,'Data fattura':x.d,'Imponibile originale in EUR':x.v,'Fornitore':'Fornitore demo','ID fiscale':'1234567A','Paese':x.country||'RO','Via':'Example Road 1','CAP':'000000','Comune':'Demo','Ricevuta il':x.d,'Data integrazione':x.d})){
   await form.getByLabel(k,{exact:true}).fill(v)
 }
 await form.locator('select').first().selectOption(x.op)
 await form.locator('select').last().selectOption('22')
 await form.getByText('Controlla riepilogo').click()
 await form.getByText(x.op==='servizi'?/TD17/:/TD18/).waitFor()

 await form.getByText('Conferma originale e crea bozza').click()
 await row.getByText('Apri ricevuta per la bozza').waitFor({timeout:150000})
 console.log(name,x.i,'OK')
 }
}
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
const zip=unzipSync(fs.readFileSync(process.argv[2]))
const index=JSON.parse(fs.readFileSync(process.argv[3]))
const done=process.argv[5]?fs.readFileSync(process.argv[5],'utf8').split('\n'):[]
const docs=JSON.parse(fs.readFileSync(process.argv[4]))
for(const x of docs){
 const entry=index.find(y=>y.i===x.i)
 if(!entry||createHash('sha256').update(zip[entry.name]).digest('hex')!==entry.sha)throw Error('Originale inatteso')
}
try{await Promise.all([open(chromium,0),open(webkit,1)])}
finally{await Promise.all(all.map(b=>b.close()))}
