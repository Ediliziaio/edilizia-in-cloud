import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
const origin = 'http://127.0.0.1:8109';
const company = 'd2000000-0000-4000-a000-000000000002';
const id = n => `ea300000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const output = new URL('../output/search-engine/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(20000);
const errors = [], external = [], timings = [];
let checks = 0;
const check = (condition, label) => { assert.ok(condition, label); checks++; };
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', route => {
  if (!route.request().url().startsWith(origin) && !route.request().url().startsWith('data:')) {
    external.push(route.request().url()); return route.abort();
  }
  return route.continue();
});
const input = () => page.getByRole('textbox', { name: 'Cerca nelle fatture, nelle righe e nei riferimenti', exact: true });
const open = () => page.getByRole('button', { name: 'Cerca nelle ricevute', exact: true }).click();
const close = () => page.getByRole('button', { name: 'Chiudi', exact: true }).click();
const search = async text => {
  console.log('Search:', text);
  const started = performance.now();
  const pending = page.waitForResponse(r => r.url().endsWith('/__search-engine/rpc') && r.request().postDataJSON().name === 'search_invoice_documents' && r.request().postDataJSON().args.p_query.raw === text, { timeout: 60000 });
  await input().fill(text);
  const response = await pending;
  const data = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(data));
  if (data.results.length) await page.getByRole('list', { name: 'Risultati della ricerca', exact: true }).waitFor();
  else await page.getByText(/^Nessun risultato/).waitFor();
  timings.push({ query: text, elapsedMs: Math.round(performance.now()-started), results: data.results.length });
  return data;
};
const containsSynthetic = data => data.results.some(r => r.id === id(1));
const expand = async () => { const detail = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Date, residuo e ricerche salvate' }) }); if (!await detail.getAttribute('open')) await detail.locator('summary').click(); };
try {
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByRole('button', { name: 'Cerca nelle ricevute', exact: true }).waitFor({ timeout: 60000 });
  for (const [q, kind, target, label] of [['QA-OCR-7788','allegato',2,'OCR'],['QA-DDT-M8','ddt',7,'DDT'],['QA-ODA-20x20','ordine',5,'OdA']]) {
    console.log('Opening:', label);
    await open();
    const data = await search(q);
    check(containsSynthetic(data), `${label}: positive synthetic case is found`);
    const match = data.results.find(r=>r.id===id(1)).matches.find(m=>m.origin?.kind===kind);
    check(match?.origin.id===id(target) && match.origin.relation==='esplicita', `${label}: exact explicit provenance`);
    if(kind==='ddt') check(match.line===1, 'DDT line positions remain one-based');
    check(!data.results.find(r=>r.id===id(1)).matches.some(m=>/prezzo/.test(m.field)), `${label}: linked price is not presented as invoiced`);
    await page.getByRole('link', { name: /^Apri origine:/ }).first().click();
    await page.getByTestId('original-record-id').waitFor();
    check((await page.getByTestId('original-record-id').innerText()).includes(id(target)), `${label}: original record really opens locally`);
    if(kind==='allegato') check((await page.getByTestId('original-extracted-text').innerText()).includes(q), 'Original existing extracted text is read');
  }
  await open();
  const prefix = 'fattura:COLLAUDO-LOCALE-SEARCH-001';
  for (const [filter, expected] of [['residuo=75',true],['residuo>75',false],['pagamento:parziale',true],['pagamento:pagata',false],['ricezione:2026-12-01',true],['ricezione:2026-11-30',false],['emissione:2026-11-30',true],['scadenza:2026-12-20',true],['pagamento:2026-12-01',false]]) {
    const data = await search(`${prefix} ${filter}`);
    check(containsSynthetic(data)===expected, `Financial/calendar filter ${filter}`);
  }
  await search(prefix);
  await expand();
  await page.getByRole('combobox', { name: 'Quale data cercare', exact: true }).click();
  await page.getByRole('option', { name: 'Data ricezione', exact: true }).click();
  await page.getByLabel('Data iniziale', { exact:true }).fill('2026-12-01');
  const visual = page.waitForResponse(r => r.url().endsWith('/__search-engine/rpc') && r.request().postDataJSON().args?.p_query?.filters?.some(f=>f.field==='data_ricezione'&&f.operator==='<='));
  await page.getByLabel('Data finale', { exact:true }).fill('2026-12-01');
  check(containsSynthetic(await (await visual).json()), 'Visual date controls query the same Rome calendar');
  await page.getByRole('textbox', { name:'Nome della ricerca salvata',exact:true }).fill('Collaudo locale ricezione');
  await page.getByRole('button', { name:'Salva criteri',exact:true }).click();
  await page.getByRole('checkbox', {name:'Ricorda questi criteri su questo dispositivo',exact:true}).check();
  await page.waitForTimeout(100);
  let saved = await page.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('eic:invoice-search:')));
  check(saved.length===1 && !saved[0][1].includes('matches') && !saved[0][1].includes('raw_text') && !saved[0][1].includes('results'), 'Local preference stores only criteria, never results/text');
  await close();
  await page.reload({waitUntil:'domcontentloaded'});
  await open();
  check(await input().inputValue()===prefix, 'Remembered query restored after reload');
  await expand();
  check(await page.getByLabel('Data iniziale',{exact:true}).inputValue()==='2026-12-01', 'Remembered date restored');
  await page.getByRole('button',{name:'Cancella',exact:true}).click();
  check(await input().inputValue()==='' && await page.getByLabel('Data iniziale',{exact:true}).inputValue()==='', 'Clear resets visual and typed criteria');
  await page.getByRole('button',{name:'Collaudo locale ricezione',exact:true}).click();
  check(await input().inputValue()===prefix, 'Saved search reapplies its criteria');
  await page.getByRole('button',{name:'Elimina ricerca Collaudo locale ricezione',exact:true}).click();
  check(await page.getByRole('button',{name:'Collaudo locale ricezione',exact:true}).count()===0, 'Saved search can be deleted');
  await page.getByRole('checkbox',{name:'Ricorda questi criteri su questo dispositivo',exact:true}).uncheck();
  await page.getByLabel('Data iniziale',{exact:true}).fill('2026-12-02');
  await page.getByRole('alert').waitFor();
  check((await page.getByRole('alert').innerText()).length>0,'Reversed date range is rejected');
  await page.getByRole('button',{name:'Cancella',exact:true}).click();
  await search('QA-OCR-7788');
  for(const width of [1440,768,390]) {
    await page.setViewportSize({width,height:1000});
    await page.waitForTimeout(250); // Allow viewport resize and dialog transition to settle.
    const dim=await page.getByRole('dialog').evaluate(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth}));
    console.log('Layout:', width, dim);
    await page.screenshot({path:fileURLToPath(new URL(`extensions-${width}.png`,output)),fullPage:true});
    check(dim.width<=width&&dim.scroll<=dim.client+1,`Expanded filters fit ${width}px`);
    await page.screenshot({path:fileURLToPath(new URL(`extensions-${width}.png`,output)),fullPage:true});
  }
  await page.route('**/__search-engine/rpc', route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'42501',message:'Permission revoked in local test'})}));
  await input().fill('QA-DDT-M8');
  await page.getByRole('alert').waitFor();
  check(await page.getByRole('list',{name:'Risultati della ricerca',exact:true}).count()===0,'Permission failure removes old snippets');
  await page.unroute('**/__search-engine/rpc');
  await close();
  for(const path of ['/demo2.json','/dev/search-engine/DEMO2-ENRICHMENT.JSON','/dev/search-engine/demo2-financial.json','/.env.local']) {
    const response=await page.request.get(origin+path);
    check(response.status()===403,`Private snapshot is not served: ${path}`);
  }
  const badOrigin=await page.request.post(origin+'/__search-engine/rpc',{headers:{Origin:'https://example.invalid'},data:{name:'local_search_document',args:{p_company_id:company,p_source:'ricevute',p_id:id(1)}}});
  check(badOrigin.status()===403,'Other origins cannot read local data');
  const otherTenant=await page.request.post(origin+'/__search-engine/rpc',{headers:{Origin:origin},data:{name:'local_search_document',args:{p_company_id:'00000000-0000-4000-a000-000000000002',p_source:'ricevute',p_id:id(1)}}});
  check(otherTenant.status()===403,'Other tenants are rejected by local RPC');
  const unknown=await page.request.post(origin+'/__search-engine/rpc',{headers:{Origin:origin},data:{name:'local_search_document',args:{p_company_id:company,p_source:'arbitrary_table',p_id:id(1)}}});
  check(unknown.status()===400,'Document inspection accepts only fixed source tables');
  check(!errors.length,'No runtime errors'); check(!external.length,'No external requests/OCR calls');
  const report={checks,errors,external,timings,environment:'Local Demo Azienda 2 bounded snapshot plus explicitly synthetic OCR/DDT/OdA/finance cases; no online writes or OCR-quality assessment'};
  await writeFile(new URL('extensions-browser-report.json',output),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close(); }
