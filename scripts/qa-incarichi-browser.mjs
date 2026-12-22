import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import path from "node:path";

const { users, pg, socket } = JSON.parse(readFileSync(0, "utf8"));
assert.match(socket, /^\/tmp\/incarichi-[\w-]+$/);
const id = n => "10000000-0000-4000-a000-" + String(n).padStart(12, "0");
const execute = promisify(execFile);
async function sql(name, password, query) {
  assert(Object.hasOwn(users, name));
  const result = await execute(pg, ["-XwqAt", "-h", socket, "-p", "55897", "-d", "postgres", "-U", name,
    "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", query],
    { timeout: 9000, env: { LC_ALL:"C", PGPASSWORD:password, PGAPPNAME:name } });
  return result.stdout.trim();
}
const bundle = await build({
  entryPoints:["scripts/incarichi-browser.tsx"], bundle:true, write:false, jsx:"automatic",
  alias:{"@":path.resolve("src")}, define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"fixture",setup(b){
    b.onResolve({filter:/useAssignmentHourlyCost$|LinguaCampo$/}, x=>({path:x.path,namespace:"fixture"}));
    b.onResolve({filter:/supabase\/client/}, ()=>{ throw Error("Client esterno vietato"); });
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:
      'export const useT=()=> (s,p)=>s.replace(/{(\\w+)}/g,(_,k)=>p[k]), intlCampo=()=>"it-IT", useDipendentiDeiProfili=()=>({data:new Map()}), useCostiOrariPrevisione=()=>({allowed:true,data:new Map([["'+id(3)+'",25.35]])});'
    }));
  }}]
});
const origin="http://127.0.0.1:49199";
const browsers=[], errors=[];
async function open(engine) {
  const browser=await engine.launch({headless:true,timeout:12000});
  browsers.push(browser);
  const page=await browser.newPage({serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  page.on("pageerror", e=>{errors.push(e.message);console.error(e.message)});
  let actor;
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin){errors.push(url.origin);return route.abort()}
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<!DOCTYPE html><meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>'});
    if(url.pathname==="/app.js")return route.fulfill({contentType:"text/javascript",body:bundle.outputFiles[0].text});
    const reply=(status,json)=>route.fulfill({status,json});
    if(url.pathname==="/logout"){actor=null;return reply(200,{})}
    if(url.pathname==="/login"){
      actor=null;
      const {name,password}=req.postDataJSON();
      try{
        const uid=await sql(name,password,"select auth.uid()");
        assert.equal(uid,id(Number(name.slice(3))));
        actor=name;
      }catch{return reply(401,{})}
    }
    if(!actor)return reply(401,{});
    const run=q=>sql(actor,users[actor],q);
    if(["/login","/state"].includes(url.pathname)){
      const rows=await run("select json_build_object('fase',id,'dal',start_date,'al',end_date,'edit',has_permission_for_company(auth.uid(),'can_edit_orders',get_order_company_id(order_id))) from order_work_phases");
      return reply(200,{actor,...JSON.parse(rows)});
    }
    if(url.pathname!=="/save")return route.abort();
    const {order,plan}=req.postDataJSON();
    assert([id(1),id(21)].includes(order));
    const data=Buffer.from(JSON.stringify(plan)).toString("hex");
    try{
      await run("begin;select commessa_pianifica_incarichi('"+order+"',convert_from(decode('"+data+"','hex'),'UTF8')::jsonb);select pg_sleep(1);commit;");
      return reply(200,{ok:true});
    }catch(e){
      if(e.stderr.includes("PT409"))return reply(409,{code:"PT409",message:"Date cambiate"});
      if(e.stderr.includes("42501"))return reply(403,{code:"42501"});
      errors.push(e.stderr);return reply(500,{});
    }
  });
  await page.goto(origin); console.log(engine.name(), 'pronto');
  return page;
}
const call=(p,url,body={})=>p.evaluate(async ([url,body])=>{
  const r=await fetch(url,{method:"POST",body:JSON.stringify(body)});
  return [r.status,await r.json()];
},[url,body]);
async function login(p,name,password=users[name]){
  await p.getByLabel("Operatore").fill(name);
  await p.getByLabel("Password").fill(password);
  await p.getByText("Entra",{exact:true}).click();
  await p.getByText(password===users[name]?name:"Accesso negato",{exact:true}).waitFor();
}
async function prepare(p,day){
  await p.getByRole("checkbox",{name:"Operaio prova"}).click();
  await p.locator("summary").filter({hasText:/periodo|date|ore/i}).first().click();
  await p.getByLabel("Dal",{exact:true}).fill(day);
  await p.getByLabel("Al",{exact:true}).fill(day);
  await p.getByLabel("Ore al giorno per persona").fill("3,5");
  await p.getByText("Applica il periodo alle lavorazioni selezionate").click();
  await expect(p.locator("body")).toContainText("88,73");
}
const save=p=>p.getByRole("button",{name:"Salva assegnazione"}).click();
async function observeOverlap(){
  for(let i=0;i<60;i++){
    const blocked=await sql("lab9",users.lab9,`select count(*) from pg_stat_activity a
      join pg_stat_activity b on a.pid=any(pg_blocking_pids(b.pid))
      where a.usename in ('lab9','lab10') and b.usename in ('lab9','lab10') and a.usename<>b.usename`);
    if(blocked==="1")return;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  throw Error("Sessioni non sovrapposte");
}
async function race(pages, expected){
  const responses=pages.map(p=>p.waitForResponse(r=>r.url()===origin+"/save"));
  await Promise.all([...pages.map(save),observeOverlap()]);
  assert.deepEqual((await Promise.all(responses)).map(r=>r.status()).sort(),expected);
}
try {
  const a=await open(chromium), b=await open(webkit), pages=[a,b];
  console.log("Chromium e WebKit avviati");
  await login(a,"lab9","errata");
  assert.equal((await call(a,"/save"))[0],401);
  await Promise.all([login(a,"lab9"),login(b,"lab10")]);
  await Promise.all(pages.map(p=>prepare(p,"2026-12-16")));
  await race(pages,[200,200]);
  console.log("Conferme simultanee accettate");
  await Promise.all(pages.map(p=>p.reload()));
  await Promise.all([prepare(a,"2026-12-17"),prepare(b,"2026-12-18")]);
  await race(pages,[200,409]);
  await Promise.any(pages.map(p=>p.getByText("Date cambiate",{exact:true}).waitFor()));
  const state=(await call(a,"/state"))[1];
  assert(["2026-12-17","2026-12-18"].includes(state.dal));
  assert.equal((await call(b,"/state"))[1].dal,state.dal);
  console.log("Date divergenti, conflitto visualizzato e data condivisa",state.dal);
  const body={order:id(1),plan:{diretti:[{persona:id(3),fase:id(4),ore:3.5}]}};
  assert.equal((await call(a,"/save",{...body,order:id(21)}))[0],403);
  await Promise.all(pages.map(async p=>{
    await p.goto(origin+"/#voce");
    await p.reload();
    await p.getByRole("checkbox",{name:"Operaio prova"}).click();
  }));
  await race(pages,[200,200]);
  const count="select count(*) from order_work_subphase_chi";
  assert.equal(await sql("lab9",users.lab9,count),"1");
  assert.equal(await sql("lab12",users.lab12,count),"0");
  console.log("Una sola assegnazione alla sottofase, invisibile all'altra azienda");
  for(const name of ["lab11","lab12"]){
    await call(a,"/logout"); await a.reload();
    assert.equal((await call(a,"/state"))[0],401);
    await login(a,name);
    assert.equal((await call(a,"/state"))[1].fase,id(name==="lab11"?4:24));
    assert.equal(await a.getByText("Salva assegnazione").count(),0);
    assert.equal((await call(a,"/save",body))[0],403);
    assert.equal((await call(b,"/state"))[1].actor,"lab10");
  }
  for(const name of ["lab11","lab12"]){
    for(const table of ["order_employees","employees"]){
      await assert.rejects(sql(name,users[name],"select * from "+table),e=>e.stderr.includes("42501"));
    }
    assert.equal(await sql(name,users[name],"update order_work_phases set start_date='2026-12-30' returning id"),"");
  }
  assert.equal((await call(b,"/state"))[1].dal,state.dal);
  console.log("Nessuna lettura diretta dei costi o modifica delle date dai ruoli limitati");
  assert.deepEqual(errors,[]);
  console.log("Accessi negati, sola lettura, altra azienda e logout indipendenti verificati");
} finally { await Promise.all(browsers.map(b=>b.close())) }
