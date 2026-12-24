import { readFileSync, readdirSync, copyFileSync, constants } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

const origin = "https://app.ediliziaincloud.com";
const prefix = "/assets-cb3/";

export function entry(html) {
  const match = html.match(/<script\b[^>]*\bsrc=["'](\/assets-cb3\/index-[\w-]+\.js)["']/);
  if (!match) throw Error("Modulo iniziale assente");
  return match[1];
}

// Entrambe le pubblicazioni contengono la stessa unione degli asset.
// HTML, service worker, regole e file senza hash restano della rispettiva build. Anche la pagina
// per i file che mancano (public/assets-cb3/404.html): va insieme alla durata scritta nelle regole.
export function unisci(old, next, budget = 20000) {
  function files(dir) {
    const names = [];
    for (const f of readdirSync(join(dir,prefix), {withFileTypes:true})) {
      if (!f.isFile() || f.name.endsWith(".map") || f.name === "404.html") continue;
      if (!/^[\w.+-]+-[\w-]{8,}\.(?:m?js|json|css|wasm|woff2?|ttf|svg|png|jpe?g|webp|avif)$/i.test(f.name)) {
        throw Error("Asset da verificare prima di pubblicare: "+f.name);
      }
      names.push(f.name);
    }
    return names;
  }
  const a = new Set(files(old)), b = new Set(files(next));
  const pending = [];
  for (const [src,dest,from,to] of [[old,next,a,b],[next,old,b,a]]) {
    const missing = [...from].filter(name => !to.has(name));
    const total = readdirSync(dest,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).length;
    if (total + missing.length > budget) throw Error("Superato il budget dei file di Pages");
    for (const name of missing) pending.push([join(src,prefix,name),join(dest,prefix,name)]);
  }
  for (const name of a) {
    if (b.has(name) && !readFileSync(join(old,prefix,name)).equals(readFileSync(join(next,prefix,name)))) {
      throw Error("Contenuto diverso con lo stesso hash: "+name);
    }
  }
  for (const [src,dest] of pending) copyFileSync(src,dest,constants.COPYFILE_EXCL);
  return pending.length;
}

export function moduli(dir) {
  const html = readFileSync(join(dir,"index.html"),"utf8");
  const main = entry(html);
  const paths = new Set([main]);
  for (const m of html.matchAll(/(?:src|href)=["'](\/assets-cb3\/[\w.-]+\.(?:js|css))["']/g)) paths.add(m[1]);
  const js = readFileSync(join(dir,main),"utf8");
  for (const m of js.matchAll(/(?:^|["'/])((?:adminRoutes|companyRoutes|Login|LoginForm|search)-[\w-]{8,}\.js)/g)) paths.add(prefix+m[1]);
  // L'app carica gli stessi moduli coi nomi stabili: dove sono lo dice la mappa (scripts/pezzi-stabili.mjs).
  const mappa = [...paths].find(path=>path.startsWith(prefix+"mappa-"));
  if (mappa) for (const m of readFileSync(join(dir,mappa),"utf8").matchAll(/:((?:adminRoutes|companyRoutes|Login|LoginForm|search)-[\w-]{8,})(?=[,"])/g)) paths.add(prefix+m[1]+".js");
  return new Map([...paths].map(path=>[path,readFileSync(join(dir,path))]));
}

async function get(path, fetcher) {
  const res = await fetcher(origin+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if (res.status !== 200) throw Error(path+" HTTP "+res.status);
  return res;
}

export async function verifica(expected, assets, fetcher=fetch) {
  for (const path of ["/admin","/azienda","/"]) {
    if (entry(await (await get(path,fetcher)).text()) !== expected) throw Error("Versione inattesa su "+path);
  }
  const modules = [...assets];
  for(let i=0;i<modules.length;i+=4) {
    await Promise.all(modules.slice(i,i+4).map(async ([path,data])=>{
      const response = await get(path,fetcher);
      const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      const types = path.endsWith(".css") ? ["text/css"] : ["text/javascript","application/javascript"];
      if (!types.includes(type) || !data.equals(Buffer.from(await response.arrayBuffer()))) {
        throw Error("Formato o contenuto errato per "+path);
      }
    }));
  }
}

// Le durate come arrivano a chi usa l'app, per un file che c'è e per uno che manca. Si ferma solo se
// al posto di quello che manca arriva una pagina che i browser terrebbero a lungo: resterebbe lì
// anche dopo aver corretto.
export async function durate(presente, fetcher=fetch) {
  const chiedi = async path => {
    const res = await fetcher(origin+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
    return res.status+" "+res.headers.get("cache-control");
  };
  const manca = await chiedi(`${prefix}manca-${Date.now().toString(36)}.js`);
  if (/^2.*(?:immutable|max-age=\d{6})/.test(manca)) throw Error("Un file che manca resta in memoria come se ci fosse: "+manca);
  return `File presente: ${await chiedi(presente)}. File che manca: ${manca}`;
}

export async function stabile(check, pause=wait, attempts=14) {
  let ok=0;
  for(let i=0;i<attempts;i++) {
    if(i) await pause(15000);
    try { await check(); ok++; }
    catch(error) { ok=0; console.warn(error.message); }
    if(ok===3) return;
  }
  throw Error("Tre verifiche consecutive non riuscite");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , phase, old, next] = process.argv;
  const before = moduli(old), after = moduli(next);
  const current = before.keys().next().value, target = after.keys().next().value;
  const both = new Map([...before,...after]);
  console.log(phase,current,target,both.size);
  if (phase==="prepare") {
    await verifica(current,before);
    console.log("File copiati",unisci(old,next));
    // Verifica anche le copie intermedie prima di inviarle.
    for(const dir of [old,next]) for(const [path,data] of both) {
      if(!data.equals(readFileSync(join(dir,path)))) throw Error("Copia mancante "+path);
    }
  } else if(phase==="bridge" || phase==="live") {
    if(phase==="bridge") await wait(30000);
    let esito;
    await stabile(async()=>{
      await verifica(phase==="bridge"?current:target,both);
      esito = await durate(target);
    });
    console.log(esito);
  } else throw Error("Fase sconosciuta");
}
