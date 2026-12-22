import {writeFileSync} from 'node:fs';
import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({plugins:[{name:'test',resolveId(id){if(id==='/fixture.tsx')return id},load(id){if(id==='/fixture.tsx')return `import {createRoot} from 'react-dom/client';import {ControlloEstere} from '/src/components/fatturazione/ControlloEstere.tsx';createRoot(document.querySelector('#root')).render(<ControlloEstere chiave="demo-test" cercaNumeri={async ns=>({[ns[0]]:1})} verifica={async({pdf,xml},piva,scrivi)=>{
 if(!scrivi)window.dati.push([xml.data,Number(xml.importo),Number(pdf.importo),Number(xml.netto),Number(xml.iva)]);
 return {stato:scrivi?'Importata':'Nuova',id:scrivi?xml.hash:undefined}
 }}/>);`}}],configFile:false,resolve:{alias:{"@":process.cwd()+"/src"}},esbuild:{jsx:"automatic"},envFile:false,server:{host:'127.0.0.1',port:18539,strictPort:true},optimizeDeps:{noDiscovery:true,include:['react','react/jsx-dev-runtime','react/jsx-runtime','react-dom/client','pdfjs-dist','pdf-lib','fflate']}});
await server.listen();
let browser;
try{
browser=await chromium.launch();
const page=await browser.newPage();
const origin='http://127.0.0.1:18539';
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
 if(u.pathname==='/test')return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
 return route.continue();
});
page.on('console',m=>{if(m.text().startsWith('Analisi file ')) console.log(m.text())});
await page.goto(origin+'/test');
await page.evaluate(async()=>{window.dati=[];await import('/fixture.tsx')});
await page.setInputFiles('input[type=file]',[process.argv[2],process.env.OCR_FILE].filter(Boolean));
await page.waitForFunction(()=>document.querySelectorAll('article').length===249,null,{timeout:150000});
await page.getByText(/presente nel registro/).first().waitFor();
console.log(await page.getByRole('navigation',{name:'Gruppi del lotto'}).innerText());
await page.getByText('Da esaminare · 211',{exact:true}).click();
if(await page.locator('article').count()!==211)throw Error('riesame');
const [csv]=await Promise.all([page.waitForEvent('download'),page.getByText('Esporta selezione CSV (211)').click()]);
const report=await (await import('node:fs/promises')).readFile(await csv.path());
if(report.toString().split('\r\n').length!==212)throw Error('conteggio CSV');
if(process.env.REPORT_211)writeFileSync(process.env.REPORT_211,report,{mode:0o600,flag:'wx'});
await page.locator('article select').filter({has:page.locator('option[value=""]')}).first().selectOption({label:'Richiedi chiarimenti'});
if(await page.locator('article').count()!==210)throw Error('decisione');
await page.getByText('Salva lotto nel browser',{exact:false}).click();
await page.getByText(/Lotto salvato/).waitFor();
await page.reload();
await page.evaluate(async()=>{window.dati=[];await import('/fixture.tsx')});
await page.getByText('Riprendi lotto',{exact:true}).click();
await page.waitForFunction(()=>document.querySelectorAll('article').length===249);
if(process.env.OCR_FILE&&await page.getByText('Testo OCR locale da controllare').count()!==6)throw Error('OCR');
await page.getByText('Da esaminare · 210',{exact:true}).waitFor();
console.log('Ripresa OK');
for(const [label,n] of Object.entries({'Coppia PDF/XML':38,'Coppia da verificare':2,'Numero ripetuto':32,'Pagamento fallito':6,'Copia identica':3,'XML senza PDF':2,'PDF multiplo':1,'Possibile proforma':20,'Numero assente':2,'Verificare cambio':9})){
 await page.selectOption('select[aria-label="Esito confronto"]',label);
 const count=await page.locator('article').count();
 console.log(label,count);
 if(count!==n)throw Error(label);
}
await page.selectOption('select[aria-label="Esito confronto"]','Coppia PDF/XML');
await page.locator('article').getByText(/^Vedi #/).first().click();
if(await page.locator('article').count()!==1)throw Error('collegamento');
if(!/^\d{10}$/.test(await page.getByLabel('Partita IVA polacca').inputValue()))throw Error('Anagrafica PL non riconosciuta');
await page.getByText('Verifica nel registro locale').click();
await page.getByRole('checkbox').check();
await page.getByText('Importa 19 ricevute').click();
await page.getByText('Apri 19 ricevute per le bozze').waitFor();
const dati=await page.evaluate(()=>window.dati);
if(dati.length!==19||dati.some(([d,a,b,c,i])=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||a!==b||a!==c||i!==0))throw Error('dati');
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(dati),{mode:0o600,flag:'wx'});
console.log('249 OK');
}finally{await browser?.close();await server.close()}
