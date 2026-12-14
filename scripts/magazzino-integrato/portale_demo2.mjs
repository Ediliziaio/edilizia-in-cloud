import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { reteLocale, origin } from "./rete_demo2.mjs";
import assert from "node:assert/strict";
const {name,password,actors,stock,dettaglio}=JSON.parse(readFileSync(0,"utf8"));
const browser=await chromium.launch();
const page=await browser.newPage({serviceWorkers:"block"});
const errors=new Set();
const report=msg=>{if(!errors.has(msg)&&errors.size<30){errors.add(msg);console.log(msg)}};
page.on("pageerror",err=>report(err.name+" "+err.message.slice(0,100)));
await reteLocale(page,name,report);
try{
  await page.goto(origin+"/login",{waitUntil:"domcontentloaded"});


  await page.locator('input[type=email]').first().fill(actors[0]+"@local.invalid",{timeout:20000});
  await page.locator('input[type=password]').first().fill(password,{timeout:4000});
  await page.locator('input[type=password]').first().press("Enter");
  await page.waitForURL("**/azienda/**",{timeout:30000});

  await page.goto(origin+"/azienda/magazzino",{waitUntil:"domcontentloaded"});
  const article=page.getByText(/^QA-[0-9a-f]{8}-[0-9a-f]{4}$/).first();
  await article.waitFor({state:"visible",timeout:45000});
  assert(stock.includes((await article.innerText()).trim()));
  assert.equal(new URL(page.url()).pathname,"/azienda/magazzino");
  if(dettaglio){
    await page.getByText("Fornitore sintetico",{exact:true}).waitFor({state:"visible",timeout:25000});
    assert.equal(await page.getByText(/Ricarica i dettagli prima di procedere/).count(),0);
    console.log("PASS dettaglio della pratica sintetica in Chromium con proiezione dipendenti locale");
  }else{
    await page.getByText(/Acquisti in attesa di verifica o rimborso \(1\)/).waitFor({state:"visible",timeout:25000});
    assert.equal(await page.getByText("Fornitore sintetico").count(),0);
    console.log("PASS conteggio protetto di una pratica, nessun dettaglio incompleto");
  }
  console.log("PASS Chromium login dal portale, sessione dopo navigazione e articolo della copia visibile");
}finally{await browser.close()}
