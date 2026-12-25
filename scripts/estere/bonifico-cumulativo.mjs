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
 await modal.getByText(/Bonifici parziali e cumulativi/).click()
 return modal.locator('details').filter({hasText:'Scegli bonifico'}).first()
}
try{
 const [a,b]=await Promise.all([open(chromium,0),open(webkit,1)])
 for(const [p,other,cumulativo] of [[a,b,false],[b,a,true]]){
 const sel=p.getByLabel('Bonifico da ripartire')
 const option=sel.locator('option').filter({hasText:cumulativo?'F-700; F-300':'· F-300 ·'})
 const id=await option.getAttribute('value',{timeout:30000})
 await sel.selectOption(id)
 await p.getByText('Anteprima riparto').click()
 await p.getByText(cumulativo?/^F-300 · 200,00/:/^F-300 · 100,00/).waitFor({timeout:15000})
 if(cumulativo)await p.getByText(/^F-700 · 700,00/).waitFor()
 await p.getByText('Conferma riparto').click()
 await p.getByText('Bonifico riconciliato').waitFor({timeout:25000})
 await other.locator('option[value="'+id+'"]').waitFor({state:'detached',timeout:30000})
 console.log(cumulativo?'200 + 700 confermati':'100 confermati')
 }
} finally {await Promise.all(all.map(b=>b.close()))}
