import { chromium } from "playwright";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const root = resolve("extensions/silvio");
const zip = "public/downloads/EIC-Silvio-Chrome-0.5.0.zip";
const manifest = JSON.parse(readFileSync(root+"/manifest.json","utf8"));
assert.deepEqual(manifest.permissions,["activeTab","scripting"]);
assert.equal(manifest.host_permissions,undefined);
for (const name of ["manifest.json","popup.html","popup.css","popup.js"])
  assert.deepEqual(execFileSync("unzip",["-p",zip,name]),readFileSync(root+"/"+name));

const ctx = await chromium.launchPersistentContext("",{channel:"chromium",executablePath:process.env.CHROME_TEST_BIN,headless:true,
  args:["--disable-extensions-except="+root,"--load-extension="+root]});
try {
  const page = await ctx.newPage();
  const external = [];
  await ctx.route(/^https?:/, route => { external.push(route.request().url()); return route.abort(); });
  await page.goto("chrome://extensions/");
  const id = await page.locator("extensions-item").filter({hasText:"Silvio · Edilizia in Cloud"}).getAttribute("id",{timeout:20000});
  assert.ok(id);
  await page.goto("chrome-extension://"+id+"/popup.html");
  assert.equal(await page.locator("a").count(),3);
  assert.equal(await page.locator("input").count(),0);
  await page.locator("#passi").click();
  await page.getByText("Apri una scheda di Edilizia in Cloud e riprova.").waitFor({timeout:5000});
  assert.deepEqual(external,[]);
  console.log("Pacchetto verificato, popup caricato e scheda estranea rifiutata");
} finally { await ctx.close(); }
