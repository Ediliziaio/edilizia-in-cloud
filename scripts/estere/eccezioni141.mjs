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
 const expected=process.argv[4]?211:141
 await modal.getByText('Eccezioni · '+expected,{exact:true}).click()
 const cards=modal.locator('article')
 await cards.nth(140).waitFor()
 if(await cards.getByText('Rivedi originale e dati').count()!==expected)throw Error('accessi guida')
 for(const ext of [/\.jpg/i,/\.xml/i]){
  await cards.filter({hasText:ext}).first().getByText('Rivedi originale e dati').click()
  const current=modal.locator('article.estere-focus')
  if(ext.test('a.jpg'))await current.locator('img').evaluate(img=>img.decode())
  else await current.locator('pre').first().waitFor()
  await modal.getByText('← Torna al lotto').click()
 }
 const review=cards.filter({hasText:'Acconto da verificare.'}).first()
 await review.getByText('Rivedi originale e dati').click()
 const pane=modal.locator('article.estere-focus')
 await pane.locator('canvas').first().waitFor({timeout:60000})
 const bounds=await pane.locator(':scope > div').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().x))
 if(!(bounds[1]>bounds[0])||await pane.locator('.dati-letti dd').count()!==4)throw Error('vista affiancata')
 p.once('dialog',d=>d.accept())
 await modal.getByText('Successivo →').click()
 await modal.getByText('← Torna al lotto').click()
 console.log(name,'guida affiancata OK')
 const chf=cards.filter({has:modal.page().locator('strong').filter({hasText:'Verificare cambio'})})
 console.log(name,await chf.count(),'CHF');if(await chf.count()!==9)throw Error('CHF')
 let corretto=false
 for(let i=0;i<9;i++){
   const c=chf.nth(i)
   await c.getByText('Calcola cambio e saldo',{exact:true}).click()
   if(!(await c.locator('output').innerText()).includes(' EUR'))throw Error('conversione')
   if((await c.locator('output').innerText()).includes('15,97')){
     await c.getByLabel(/Rettifiche/).fill('10')
     await c.getByLabel(/Note di credito/).fill('5')
     if(!(await c.locator('output').innerText()).includes('20,97'))throw Error('rettifica')
     corretto=true
   }
   await c.getByText('Aggiungi simulazione al lotto').click()
 }
 if(!corretto)throw Error('rettifica assente')
 console.log(name,'9 saldi con rettifica OK')
 const anticipi=cards.filter({hasText:'Acconto da verificare.'})
 console.log(name,'anticipi',await anticipi.count())
 if(await anticipi.count()!==19||await anticipi.getByText(/Usa il saldo indicato/).count())throw Error('controllo anticipi')
 const saldi=cards.filter({hasText:'Saldo riportato nel documento'})
 console.log(name,'saldi EUR',await saldi.count())
 const r=saldi.first()
 await r.getByText('Calcola cambio e saldo',{exact:true}).click()
 await r.getByText(/Usa il saldo indicato/).click()
 if(!await r.getByLabel('Acconti nella stessa valuta').isDisabled())throw Error('doppio anticipo')
 if(!(await r.locator('output').innerText()).includes('Saldo conforme'))throw Error('netto')
 await r.getByLabel(/Rettifiche/).fill('10')
 if(!(await r.locator('output').innerText()).includes('Differenza 10,00'))throw Error('scarto')
 console.log(name,'netto e differenza OK')
 const save=async locator=>{
   const [download]=await Promise.all([p.waitForEvent('download',{timeout:90000}),locator.click()])
   const stream=await download.createReadStream()
   const parts=[]
   for await(const part of stream)parts.push(part)
   return Buffer.concat(parts)
 }
 console.log(name,'parti',await modal.getByText(/Estrai tutte le/).count());const zip=await save(modal.getByText(/Estrai tutte le .* fatture in ZIP/))
 const {unzipSync}=await import('fflate')
 const {PDFDocument}=await import('pdf-lib')
 const pdf=Object.values(unzipSync(zip))
 if(pdf.length<2)throw Error('separazione')
 let pages=0
 for(const file of pdf)pages+=(await PDFDocument.load(file)).getPageCount()
 console.log(name,'PDF',pdf.length,'pagine',pages)
 console.log(name,'CSV',await modal.getByText(/Esporta selezione CSV/).allTextContents());const csv=(await save(modal.getByText('Esporta selezione CSV ('+expected+')'))).toString()
 const hashes=Array.from(csv.matchAll(/;"([a-f0-9]{64})";/g),m=>m[1]).sort()
 if(hashes.length!==expected||!csv.includes('20,97 CHF'))throw Error('esportazione')
 if(process.argv[4]){
  const fs=await import('node:fs')
  const known=fs.readFileSync(process.argv[4],'utf8').trim().split('\n').map(l=>l.split('|')[0])
  if(new Set(known).size!==70||known.some(h=>!hashes.includes(h)))throw Error('registrate')
  fs.writeFileSync(process.argv[4]+'.'+name,hashes.filter(h=>!known.includes(h)).join('\n'))
 }
 console.log(name,expected,'esportati')
 return hashes
}
;(async()=>{try{
 const [a,b]=await Promise.all([open(chromium,0),open(webkit,1)])
 if(JSON.stringify(a)!==JSON.stringify(b))throw Error('divergenza')
 console.log('stesse impronte nei due browser')
}finally{await Promise.all(all.map(b=>b.close()))}})().catch(e=>{console.error(e.message.slice(0,170));process.exitCode=1})
