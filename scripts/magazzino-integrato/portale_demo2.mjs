import { chromium } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const {name,password,actors,stock}=JSON.parse(readFileSync(0,"utf8"));
const origin="https://demo2.invalid";
const root=resolve("dist");
const browser=await chromium.launch();
const page=await browser.newPage({serviceWorkers:"block"});
const errors=new Set();
const report=msg=>{if(!errors.has(msg)&&errors.size<30){errors.add(msg);console.log(msg)}};
page.on("pageerror",err=>report(err.name+" "+err.message.slice(0,100)));
await page.routeWebSocket("**/*",ws=>ws.close());
await page.route("**/*",async route=>{
  const req=route.request(), url=new URL(req.url()), path=url.pathname;
  if(url.origin!==origin) return route.abort();
  if(path.startsWith("/functions/v1/")) return route.fulfill({status:503,json:{message:"Servizio assente nel laboratorio"}});
  const auth=path.startsWith("/auth/v1/");
  if(!auth&&!path.startsWith("/rest/v1/")){
    const file=resolve(root,"."+path);
    if(!file.startsWith(root+"/"))return route.abort();
    return route.fulfill({path:existsSync(file)&&extname(file)?file:resolve(root,"index.html")});
  }
  const endpoint=path.slice(8);
  const headers=Object.entries(req.headers()).filter(([k,v])=>v!=="Bearer demo2-local-only"&&["authorization","content-type","prefer","range","accept","x-azienda-scheda"].includes(k));
  const head=req.method()==="HEAD";
  const config=headers.map(([k,v])=>"header = "+JSON.stringify(k+": "+v)).join("\n")+"\n"
    +(req.postData()?"data-binary = "+JSON.stringify(req.postData())+"\n":"");
  const child=spawn("docker",["exec","-i",name,"curl","-sS","--max-time","15",...(head?["-I"]:["-X",req.method()]),
    "-w","\n%{http_code}","-K","-","http://127.0.0.1:"+(auth?9999:3000)+endpoint+url.search]);
  child.stdin.end(config);
  let raw="";
  child.stdout.setEncoding("utf8");
  for await (const chunk of child.stdout) raw+=chunk;
  const cut=raw.lastIndexOf("\n"),status=Number(raw.slice(cut+1)),body=raw.slice(0,cut);
  if(!status)return route.abort();

  if(head){
    const range=body.match(/^content-range: *([^\r\n]+)/im)?.[1];
    return route.fulfill({status,headers:range?{"content-range":range}:{}});
  }
  if(status>=400)report(status+" "+path+" "+(JSON.parse(body||'{}').code??""));
  if(auth||/warehouse_stock|prelievi_campo|campo_acquisti/.test(path))console.log("HTTP",path,status);
  return route.fulfill({status,body,contentType:"application/json"});
});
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
  await page.getByText(/Acquisti in attesa di verifica o rimborso \(1\)/).waitFor({state:"visible",timeout:25000});
  assert.equal(await page.getByText("Fornitore sintetico").count(),0);
  console.log("PASS conteggio protetto di una pratica, nessun dettaglio incompleto");
  console.log("PASS Chromium login dal portale, sessione dopo navigazione e articolo della copia visibile");
}finally{await browser.close()}
