import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
const { mkdirSync } = await import("node:fs");
mkdirSync("work/local-build-dist/ce24", { recursive: true });
const b = process.env.CE_FIREFOX_WS
  ? await firefox.connect(process.env.CE_FIREFOX_WS, {timeout: 30000})
  : await (process.env.CE_FIREFOX ? firefox : chromium).launch({ timeout: 30000 });
try {
  const p = await b.newPage({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(12000);
  const origine = "http://127.0.0.1:49198";
  await p.route("**/*", async r => {
    const req = r.request();
    if (new URL(req.url()).origin !== origine) return r.abort();
    if (!process.env.CE_FIREFOX_WS) return r.continue();
    // Firefox è senza rete. Solo il processo del test può raggiungere la demo locale.
    const headers = await req.allHeaders();
    for (const k of ["host","content-length","connection","accept-encoding"]) delete headers[k];
    const res = await fetch(req.url(), {method:req.method(),headers,body:req.postDataBuffer(),redirect:"manual"});
    const out = Object.fromEntries(res.headers);
    for (const k of ["connection","keep-alive","transfer-encoding","content-length"]) delete out[k];
    await r.fulfill({status:res.status, headers:out,body:Buffer.from(await res.arrayBuffer())});
  });
  const errors = new Set();
  p.on("response", (r) => {
    if (r.status() >= 400)
      errors.add(r.status() + " " + new URL(r.url()).pathname);
  });
  p.on("response", async r => {
    if (r.status() >= 400 && new URL(r.url()).pathname.includes("/rest/"))
      console.log("REST", new URL(r.url()).pathname, (await r.text()).slice(0,220));
  });
  const eccezioni = [];
  p.on("pageerror", (e) => eccezioni.push(e.message.slice(0, 120)));
  const inizio = new URL((await fetch(origine, {redirect:"manual"})).headers.get("location") || "/", origine);
  assert.equal(inizio.origin, origine);
  if (process.env.CE_MISTO) {
    inizio.pathname = "/azienda/ordini/d2330000-0000-4000-a000-000000000033";
    inizio.search = "?tab=finanza&vista_economia=margini";
    inizio.hash = "section-conto-economico";
  }
  await p.goto(inizio.href, {
    waitUntil: "domcontentloaded",
    timeout: 18000,
  });
  await p
    .getByRole("button", { name: "Subappalti e ditte", exact: true })
    .waitFor({ timeout: 90000 })
    .catch(() => {});
  console.log(
    p.url().split("?")[0],
    (await p.locator("body").innerText()).slice(-590),
    [...errors].slice(0, 10),
  );
  const conto = p.locator("#section-conto-economico");
  if (await conto.count())
    await conto.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await p.waitForTimeout(2100);
  const voce = name => conto.getByRole("button", {name, exact:true});
  if (process.env.CE_MISTO) {
    await (await import("./verifica-misto.mjs")).verifica({ p, b, conto, voce });
    assert.deepEqual(eccezioni, []);
    assert.deepEqual([...errors].filter(e => e.includes("/rest/")), []);
  } else {
  const toggle = voce("Subappalti e ditte");
  const rows = conto.locator("tr[data-contratto]");
  assert.equal(await rows.count(), 0);
  assert.equal(await conto.getByText("Confronta i subappalti").count(), 0);
  await conto.evaluate((el) => el.scrollIntoView({block: "start"}));
  await p.waitForTimeout(500);
  const numeri = await conto.innerText();
  for (const importo of ["85.000,00", "50.000,00", "35.000,00", "41,2%"])
    assert.ok(numeri.includes(importo), importo);
  assert.ok(!numeri.includes("100.000,00"));
  assert.ok(numeri.includes("7/7"), numeri.slice(0,320));
  await p.screenshot({ path: "work/local-build-dist/ce24/ce24-vista.png" });
  const totali = async () => Promise.all(["Costi diretti","Margine diretto"].map(name =>
    voce(name).locator("xpath=ancestor::tr[1]").innerText()));
  const prima = await totali();
  const grafico = conto.getByRole("group", { name: "Dal ricavo al risultato" });
  assert.equal(await grafico.getByRole("button").count(),3);
  assert.ok((await grafico.innerText()).includes("35.000,00"));
  await p.getByRole("button",{name:"Scarica conto economico",exact:true}).click();
  const iframe = p.frameLocator('iframe[title="Conto economico della commessa"]');
  const doc = iframe.locator("body");
  await doc.getByText(/50\.000/).first().waitFor({timeout:30000});
  const stampa = await doc.innerText();
  for(const n of ["85.000","50.000","35.000","31.000","Quota di struttura non disponibile"]) assert.ok(stampa.includes(n),n+" assente "+stampa.slice(0,700));
  if (b.browserType().name()==="chromium") {
    const anteprima = await b.newPage({serviceWorkers:"block"});
    await anteprima.route("**/*",r=>r.abort());
    await anteprima.setContent(await doc.evaluate(el=>el.ownerDocument.documentElement.outerHTML));
    const pdf = await anteprima.pdf({format:"A4",printBackground:true,path:"work/local-build-dist/ce24/conto-demo.pdf"});
    assert.equal(pdf.subarray(0,4).toString(),"%PDF");
    await anteprima.close();
  }
  await p.keyboard.press("Escape");
  await p.locator('iframe[title="Conto economico della commessa"]').waitFor({state:"detached"});
  await voce("Scenari").click();
  const scenari = p.getByRole("dialog",{name:"Scenari a fine lavori"});
  await scenari.getByLabel("Stima da sostituire").selectOption("materiali");
  await scenari.getByLabel("Quantità residua").fill("100");
  await scenari.getByLabel(/Costo unitario/).fill("5,00");
  assert.ok((await scenari.innerText()).includes("34.500,00"));
  assert.ok((await scenari.innerText()).includes("34.475,00"));
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-scenari.png"});
  await p.keyboard.press("Escape");
  await scenari.waitFor({state:"detached"});
  assert.deepEqual(await totali(), prima);
  const scaricato = p.waitForEvent("download",{timeout:30000});
  await voce("Excel").click();
  const download = await scaricato;
  assert.equal(download.suggestedFilename(),"previsione-fine-lavori.xlsx");
  const {default: excel} = await import("exceljs");
  const libro = new excel.Workbook();
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  await libro.xlsx.load(Buffer.concat(chunks));
  const foglio = libro.worksheets[0];
  const righeExcel = foglio.getSheetValues().filter(Boolean);
  for(const [label, valore] of [["Ricavi",85000],["Costi diretti",50000],["Margine diretto",35000]]) {
    assert.equal(righeExcel.find(r=>r[1]===label)?.[5],valore);
  }
  await voce("Ricavi").click();
  const flussi = await voce("Ricavi").locator("xpath=ancestor::tr[1]/following-sibling::tr[1]").innerText();
  assert.match(flussi,/Da incassare 85.000,00.*da pagare 0,00.*saldo -50.000,00/);
  await voce("Ricavi").click();
  await voce("Costi diretti").click();
  await voce("Costi per fase").click();
  await conto.getByRole("columnheader",{name:"Totale fase"}).waitFor({timeout:30000});
  const fasi = await conto.getByRole("columnheader",{name:"Totale fase"}).locator("xpath=ancestor::table[1]").locator("tbody tr").evaluateAll(rows=>rows.map(r=>Number(r.cells[6].innerText.replace(/[^0-9,-]/g,"").replace(",","."))));
  assert.equal(fasi.reduce((s,n)=>s+Math.round(n*100),0),5000000);
  await voce("Costi diretti").click();
  await voce("Materiali e articoli").click();
  await conto.getByText(/Articoli collegati · scarichi/).waitFor({timeout:30000});
  await voce("Materiali e articoli").click();
  assert.deepEqual(await totali(),prima);
  await toggle.click();
  await rows.nth(5).waitFor({timeout:60000});
  assert.equal(await rows.count(),6);
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.equal(await toggle.locator("xpath=ancestor::tr[1]/following-sibling::tr[1][@data-contratto]").count(), 1);
  assert.deepEqual(await totali(), prima);
  await conto.evaluate(e => e.scrollIntoView({block:"start"}));
  await p.waitForTimeout(600);
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-sub.png"});
  const edges = r => r.locator("td").evaluateAll(cells => cells.map(c => c.getBoundingClientRect().right));
  const parent = toggle.locator("xpath=ancestor::tr[1]");
  assert.deepEqual(await edges(rows.first()), await edges(parent));
  await voce("Fine lavori").click();
  assert.equal(await rows.count(),6);
  assert.deepEqual(await totali(), prima);
  await voce("Ad oggi").click();
  await voce("Vedi fatture e costi di questa voce").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("table").waitFor({timeout:45000}).catch(async (err) => {
    console.log("Dettaglio", (await dialog.allInnerTexts()).join(" ").slice(0,480), [...errors]);
    throw err;
  });
  assert.equal(await dialog.locator("tbody tr").count(), 12);
  assert.equal(await dialog.getByText("Squadra", {exact:true}).count(), 12);
  assert.equal((await dialog.innerText()).match(/50\.000,00/g)?.length, 2);
  assert.equal(await dialog.getByRole("button", {name: /CE22-/}).count(), 12);
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce25-documenti.png"});
  for(const vista of ["Fornitore","Fase","Mese documento"]) {
    await dialog.getByRole("button",{name:vista,exact:true}).click();
    const gruppi = dialog.getByRole("table",{name:"Ripartizione documenti"}).locator("tbody tr");
    await gruppi.first().waitFor();
    const somme = await gruppi.evaluateAll(rows=>rows.map(r=>[Number(r.cells[1].innerText),
      Number(r.cells[2].innerText.replace(/[^0-9,-]/g,"").replace(",","."))]));
    assert.equal(somme.reduce((s,[n])=>s+n,0),12);
    assert.equal(somme.reduce((s,[,v])=>s+Math.round(v*100),0),5000000);
  }
  await dialog.getByRole("button",{name:"Documenti",exact:true}).click();
  await p.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await voce("Offerte e pagamenti").click();
  await dialog.locator(".ce-scroll tbody tr").first().waitFor();
  assert.equal(await dialog.locator(".ce-scroll tbody tr").count(), 6);
  await p.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  {
    for (const [nome, importo] of Object.entries({
      Posa: "18.000", Cartongesso: "3.100", Elettrico: "8.200",
      Idraulico: "9.500", Demolizioni: "4.200", Finiture: "7.000",
    })) {
      const row = rows.filter({ hasText: nome });
      const valori = await row.locator("td").allInnerTexts();
      assert.equal(valori.length,5);
      assert.ok(valori[1].includes(importo) && valori[2].startsWith("0,00") && valori[3].includes(importo));
      assert.ok(valori[0].includes(({Posa:"16.500", Cartongesso:"3.200", Elettrico:"8.300",
        Idraulico:"9.000", Demolizioni:"4.000", Finiture:"6.800"})[nome]));
      await row.getByRole("button").click();
      const popup = p.locator(".ce-drawer");
      const scheda = name => popup.getByRole("tab", {name,exact:true});
      const rilievi = popup.getByRole("table", {name:/Rilievi di/});
      await rilievi.waitFor({ timeout: 60000 });
      const rect = await popup.boundingBox();
      assert.ok(rect && rect.width > 1100 && Math.abs(rect.x + rect.width / 2 - 720) < 3);
      assert.equal(await rilievi.locator("tbody tr").count(),2);
      const larghezza = await rilievi.boundingBox();
      assert.ok(larghezza.width > rect.width * 0.8);
      const lavoro = popup.getByRole("button",{name:/2 rilievi/});
      const altezza = async () => (await lavoro.locator("xpath=ancestor::tr[1]").boundingBox()).height;
      const primaApertura = await altezza();
      assert.ok(primaApertura < 90);
      if (nome === "Posa") {
        assert.match(await popup.innerText(), /20 m² × 18,00\s*€ = 360,00/);
        assert.match(await rilievi.innerText(), /320 m²/);
        assert.match(await rilievi.innerText(), /300 m²/);
        assert.match(await rilievi.innerText(), /20 m²/);
        await popup.getByRole("button",{name:"Espandi finestra"}).click();
        await popup.getByRole("button",{name:"Riduci finestra"}).waitFor();
        await p.waitForFunction(w => document.querySelector(".ce-drawer").getBoundingClientRect().width > w + 90, rect.width);
        console.log("Espanso", await popup.boundingBox());
        await popup.getByRole("button",{name:"Riduci finestra"}).click();
        await p.waitForFunction(w => document.querySelector(".ce-drawer").getBoundingClientRect().width <= w, rect.width);
      }
      await p.screenshot({animations:"disabled",path: "work/local-build-dist/ce24/ce24-" + nome.toLowerCase() + ".png"});
      await lavoro.click();
      assert.equal(await rilievi.count(),0);
      assert.ok(Math.abs((await altezza())-primaApertura)<3);
      await lavoro.click();
      await scheda("SAL e fatture").click();
      const sal = popup.getByRole("table",{name:"Stati di avanzamento"});
      const fatture = popup.getByRole("table",{name:"Documenti fiscali"});
      await sal.waitFor();
      assert.equal(await sal.locator("tbody tr").count(),2);
      assert.equal(await fatture.locator("tbody tr").filter({hasText:"CE22-" + nome}).count(),2);
      if (nome === "Posa") await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-doc.png"});
      await scheda("Contratto").click();
      await popup.getByRole("table", {name:"Lavori extra contrattuali"}).waitFor();
      assert.equal(await popup.getByRole("table", {name:"Storico delle revisioni"}).count(),1);
      if (nome === "Posa") await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-base.png"});
      await popup.getByRole("button",{name:"Margine e storico aziendale"}).click();
      const previsto = popup.getByText(/Margine previsto sull.affidamento/);
      await previsto.waitFor({timeout:30000});
      assert.ok((await previsto.innerText()).includes(({Posa:"13.000,00",Cartongesso:"2.400,00",Elettrico:"5.300,00",
        Idraulico:"6.500,00",Demolizioni:"2.800,00",Finiture:"5.000,00"})[nome]));
      if (nome === "Posa") {
        await popup.getByLabel("Storico aziendale").selectOption({index:1});
        const storico = popup.getByText(/Mediana ditte/);
        await storico.waitFor({timeout:30000});
        assert.match(await storico.innerText(),/16,00.*15,00.*17,00/);
        await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-storico.png"});
      }
      await scheda("Lavorazioni").click();
      await rilievi.waitFor();
      console.log("OK", nome, importo);
      await p.keyboard.press("Escape");
      await popup.waitFor({state: "detached"});
    }
  }
  await toggle.click();
  assert.equal(await rows.count(),0);
  assert.deepEqual(await totali(),prima);
  for (const [name,text] of [["Margine diretto","Scostamenti previsti"],["Ricavi","Contratto iniziale"],["Quota struttura","Nessun costo di struttura disponibile"],["Materiali e articoli","Nessun costo ad oggi"],["Manodopera interna (operai)","Nessun costo ad oggi"],["Costi diretti","Somma dei costi di commessa"]]) {
    const btn = voce(name);
    await btn.click();
    const dettaglio = await btn.locator("xpath=ancestor::tr[1]/following-sibling::tr[1]").innerText();
    assert.ok(dettaglio.toLowerCase().includes(text.toLowerCase()),name+" "+dettaglio.slice(0,200));
    await btn.click();
  }
  await p.setViewportSize({width:390,height:844});
  await toggle.click();
  await rows.nth(5).waitFor({timeout:30000});
  await rows.nth(2).evaluate(e => e.scrollIntoView({block:"center"}));
  await p.waitForTimeout(600);
  const materiali = conto.getByRole("button", {name: "Materiali e articoli", exact:true});
  assert.ok((await materiali.boundingBox()).width > 95);
  assert.ok(!((await p.locator("body").innerText()).includes("mancano ancora 0,00")));
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-mobile.png"});
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  assert.deepEqual(await edges(rows.first()), await edges(parent));
  await voce("Fine lavori").click();
  assert.equal(await rows.first().locator("td:visible").count(),2);
  assert.ok((await rows.first().locator("td:visible").last().innerText()).includes("1.500,00"));
  await rows.filter({hasText:"Posa"}).getByRole("button").click();
  const mobile = p.locator(".ce-drawer");
  await mobile.getByRole("table",{name:/Rilievi di/}).waitFor({timeout:30000});
  const chiudi = mobile.getByRole("button",{name:"Chiudi",exact:true});
  const y = (await chiudi.boundingBox()).y;
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-telefono.png"});
  const corpo = mobile.getByRole("tabpanel", {name:"Lavorazioni"});
  assert.ok(await corpo.evaluate(el=>el.scrollWidth <= el.clientWidth+1));
  await corpo.evaluate(el=>{el.scrollTop = el.scrollHeight});
  assert.equal((await chiudi.boundingBox()).y,y);
  await p.screenshot({animations:"disabled",path:"work/local-build-dist/ce24/ce24-rilievi.png"});
  await mobile.getByRole("tab",{name:"SAL e fatture"}).click();
  assert.ok(await mobile.getByRole("tabpanel",{name:"SAL e fatture"}).evaluate(el=>el.scrollWidth <= el.clientWidth+1));
  await chiudi.click();
  await mobile.waitFor({state:"detached"});
  await toggle.click();
  assert.equal(await rows.count(),0);
  assert.deepEqual([...errors].filter(e => e.includes("/rest/") || e.includes("/auth/")), []);
  assert.deepEqual(eccezioni, []);
  console.log("OK · sei margini, quadrature, storico, Excel e mobile");
  }
} finally {
  await b.close();
}
