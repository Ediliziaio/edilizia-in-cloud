import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { entry, unisci, moduli, verifica, durate, stabile } from "../pubblica-moduli.mjs";

function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(),"eic-moduli-"));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const dirs = ["11111111","22222222"].map(hash=>{
    const dir=join(tmp,hash);
    mkdirSync(join(dir,"assets-cb3"),{recursive:true});
    writeFileSync(join(dir,"index.html"),'<script type="module" src="/assets-cb3/index-'+hash+'.js"></script>');
    writeFileSync(join(dir,"assets-cb3","index-"+hash+".js"),'import("./Login-'+hash+'.js")');
    writeFileSync(join(dir,"assets-cb3","Login-"+hash+".js"),hash);
    writeFileSync(join(dir,"sw.js"),hash);
    return dir;
  });
  return dirs;
}
test("ogni HTML vede i moduli vecchi e nuovi. Service worker, mappe e link restano separati",t=>{
  const [a,b]=fixture(t);
  writeFileSync(join(a,"assets-cb3/lingua-12345678.json"),"{}");
  symlinkSync("../index.html",join(a,"assets-cb3/link-12345678.js"));
  writeFileSync(join(a,"assets-cb3/entry-00000000.js.map"),"map");
  assert.throws(()=>unisci(a,b,3),/budget/);
  assert.equal(unisci(a,b),5);
  assert.equal(readFileSync(join(b,"assets-cb3/lingua-12345678.json"),"utf8"),"{}");
  assert.equal(unisci(a,b),0);
  assert.equal(moduli(a).size,2);
  assert.equal(readFileSync(join(a,"assets-cb3/Login-22222222.js"),"utf8"),"22222222");
  assert.equal(readFileSync(join(b,"assets-cb3/Login-11111111.js"),"utf8"),"11111111");
  assert.equal(readFileSync(join(a,"sw.js"),"utf8"),"11111111");
  assert.equal(readFileSync(join(b,"sw.js"),"utf8"),"22222222");
  assert.equal(existsSync(join(b,"assets-cb3/entry-00000000.js.map")),false);
  assert.equal(existsSync(join(b,"assets-cb3/link-12345678.js")),false);
});
test("collisione bloccata prima della copia",t=>{
  const [a,b]=fixture(t);
  writeFileSync(join(b,"assets-cb3/Login-11111111.js"),"diverso");
  assert.throws(()=>unisci(a,b),/stesso hash/);
  assert.equal(existsSync(join(a,"assets-cb3/index-22222222.js")),false);
});
test("la pagina 404 resta quella di ogni versione, e la prima volta la vecchia non ce l'ha",t=>{
  const [a,b]=fixture(t);
  const pagina=dir=>join(dir,"assets-cb3/404.html");
  writeFileSync(pagina(b),"nuova");
  assert.equal(unisci(a,b),4);
  assert.equal(existsSync(pagina(a)),false);
  writeFileSync(pagina(a),"vecchia");
  assert.equal(unisci(a,b),0);
  assert.equal(readFileSync(pagina(a),"utf8"),"vecchia");
  assert.equal(readFileSync(pagina(b),"utf8"),"nuova");
});
test("un file che manca ferma tutto solo se al suo posto resta in memoria una pagina",async()=>{
  const lunga="public, max-age=31536000, immutable";
  const online=(status,durata)=>durate("/assets-cb3/index-11111111.js",async url=>
    new Response("",url.includes("/manca-")?{status,headers:{"cache-control":durata}}:{headers:{"cache-control":lunga}}));
  assert.equal(await online(404,"no-store"),`File presente: 200 ${lunga}. File che manca: 404 no-store`);
  await online(200,"public, max-age=14400, must-revalidate"); // la versione di prima: quattro ore al massimo
  await assert.rejects(online(200,lunga),/resta in memoria/);
  await assert.rejects(online(200,"public, max-age=31536000"),/resta in memoria/);
});
test("HTML 200, modulo troncato e versione inattesa bloccano la pubblicazione",async t=>{
  const [a,b]=fixture(t);
  const html=readFileSync(join(a,"index.html"),"utf8");
  const check=(body,type)=>verifica(entry(html),moduli(a),async url=>{
    const path=new URL(url).pathname;
    return path.endsWith(".js") ? new Response(body??readFileSync(join(a,path)),{headers:{"content-type":type}}) : new Response(html);
  });
  await assert.rejects(check(html,"text/html"),/errato/);
  await assert.rejects(check("troncato","application/javascript"),/errato/);
  await assert.rejects(verifica(entry(readFileSync(join(b,"index.html"),"utf8")),moduli(a),async()=>new Response(html)),/inattesa/);
  await check(null,"application/javascript");
});
test("coi nomi stabili la versione è nel commento e si controllano online anche mappa e moduli nuovi",t=>{
  const [a]=fixture(t);
  const metti=(nome,testo)=>writeFileSync(join(a,"assets-cb3",nome),testo);
  metti("mappa-a1b2c3d4.js",'"x1:index-nuovo001,x2:Login-nuovo002,x3:LoginForm-nuovo003,x4:Altra-nuovo004,x5:companyRoutes-nuovo005.css".split(",")');
  for(const nome of ["index-nuovo001","Login-nuovo002","LoginForm-nuovo003","Altra-nuovo004"]) metti(nome+".js",nome);
  writeFileSync(join(a,"index.html"),`<!-- versione: <script type="module" crossorigin src="/assets-cb3/index-11111111.js"></script> -->
    <link rel="preload" as="script" crossorigin href="/assets-cb3/index-nuovo001.js">
    <script defer fetchpriority="high" src="/assets-cb3/mappa-a1b2c3d4.js"></script>`);
  assert.equal(entry(readFileSync(join(a,"index.html"),"utf8")),"/assets-cb3/index-11111111.js");
  const nomi=[...moduli(a).keys()];
  assert.equal(nomi[0],"/assets-cb3/index-11111111.js");
  assert.deepEqual(nomi.map(n=>n.slice(12)).sort(),["Login-11111111.js","Login-nuovo002.js","LoginForm-nuovo003.js","index-11111111.js","index-nuovo001.js","mappa-a1b2c3d4.js"]);
});
test("il periodo stabile riparte dopo ogni errore e ha un limite",async()=>{
  let n=0;
  const check=async()=>{if(++n===3)throw Error("guasto simulato")};
  await stabile(check,async()=>{});
  assert.equal(n,6);
  n=0;
  await assert.rejects(stabile(check,async()=>{},5),/consecutive/);
});
