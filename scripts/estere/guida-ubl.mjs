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
 await modal.getByText('Controlla duplicati e coppie').click()
 await p.setInputFiles('input[accept*=zip]',[{name:'demo.pdf',mimeType:'application/pdf',buffer},{name:'demo.xml',mimeType:'application/xml',buffer:Buffer.from(xml)}])
 await modal.locator('article').first().waitFor({timeout:300000})
 await modal.getByText('Verifica e prepara bozza',{exact:true}).click({timeout:30000})
 const form=modal.locator('article fieldset')
 await form.getByLabel(/Ho confrontato il PDF/).check({timeout:5000})
 if(await form.getByLabel('Fornitore',{exact:true}).inputValue()!=='Beispiel GmbH')throw Error('fornitore')
 await form.getByLabel('Ricevuta il').fill('2025-01-04')
 await form.getByLabel('Data integrazione').fill('2025-01-05')
 await form.locator('select').first().selectOption('servizi')
 await form.locator('select').last().selectOption('22')
 if(await form.getByLabel('Scadenza pagamento').inputValue()!=='2025-02-03')throw Error('scadenza PDF')
 await form.getByLabel('Registra anche').check()
 await form.getByLabel('Crea il fornitore').check()
 await form.getByLabel('Cantiere').selectOption('d3000000-0000-4000-a000-000000000022',{timeout:30000})
 await form.getByText('Controlla riepilogo').click()
 await form.getByText(/TD17/).waitFor()
 await form.scrollIntoViewIfNeeded()
 if(process.env.DEMO_SCREEN)await p.screenshot({path:process.env.DEMO_SCREEN+'/'+name+'-ubl.png'})
 return modal
}
import {PDFDocument} from 'pdf-lib'
const pdf=await PDFDocument.create()
const xml=`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:a="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:b="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<b:ID>TEST-150</b:ID><b:IssueDate>2025-01-03</b:IssueDate><b:DueDate>2025-02-03</b:DueDate><b:DocumentCurrencyCode>EUR</b:DocumentCurrencyCode>
<a:AccountingCustomerParty><a:Party><a:PartyLegalEntity><b:RegistrationName>Demo Azienda 2</b:RegistrationName></a:PartyLegalEntity></a:Party></a:AccountingCustomerParty>
<a:AccountingSupplierParty><a:Party><a:PartyLegalEntity><b:RegistrationName>Beispiel GmbH</b:RegistrationName></a:PartyLegalEntity><a:PartyTaxScheme><b:CompanyID>DE123456789</b:CompanyID></a:PartyTaxScheme><a:PostalAddress><b:StreetName>Teststrasse 12</b:StreetName><b:CityName>Berlin</b:CityName><b:PostalZone>10115</b:PostalZone><a:Country><b:IdentificationCode>DE</b:IdentificationCode></a:Country></a:PostalAddress></a:Party></a:AccountingSupplierParty>
<a:TaxTotal><b:TaxAmount currencyID="EUR">0.00</b:TaxAmount></a:TaxTotal><a:LegalMonetaryTotal><b:TaxExclusiveAmount currencyID="EUR">1000.00</b:TaxExclusiveAmount><b:TaxInclusiveAmount currencyID="EUR">1000.00</b:TaxInclusiveAmount><b:PayableAmount currencyID="EUR">1000.00</b:PayableAmount></a:LegalMonetaryTotal></Invoice>`
const page=pdf.addPage()
page.drawText('BEISPIEL GmbH',{x:40,y:760,size:26})
page.drawText('INVOICE   /   DEMO',{x:40,y:700,size:18})
page.drawText('Teststrasse 12, 10115 Berlin, DE\nSupplier VAT ID: DE123456789\n\nBill to: Demo Azienda 2\n\nInvoice number: TEST-150\nInvoice date: 2025-01-03\nDue date: 2025-02-03\n\nConsulting services              EUR 1000.00\nVAT                                      EUR 0.00\n\nInvoice total: EUR 1000.00',{x:40,y:655,size:15,lineHeight:25})
const buffer=Buffer.from(await pdf.save())
try{
 const sessions=await Promise.all([open(chromium,0),open(webkit,1)])
 await Promise.all(sessions.map(async (modal,i)=>{
   await modal.getByText('Crea bozza e contabilizza').click()
   const links=modal.getByText('Apri ricevuta per la bozza')
   await links.nth(1).waitFor({timeout:30000})
   if(await links.count()!==2)throw Error('collegamenti originali')
   await links.nth(i).click()
   await modal.locator('.estere-id').getByText(/TEST-150/).waitFor({timeout:30000})
   await modal.getByText(/Apri documento · bozza/).waitFor({timeout:30000})
 }))
 const href=await Promise.all(sessions.map(m=>m.getByText(/Apri documento · bozza/).getAttribute('href')))
 if(!href[0]||href[0]!==href[1])throw Error('Documenti diversi')
 console.log('2 conferme OK, stessa bozza dai due allegati')
}finally{await Promise.all(all.map(b=>b.close()))}
