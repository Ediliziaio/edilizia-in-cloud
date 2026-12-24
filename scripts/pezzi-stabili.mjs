/**
 * Dopo una messa online si riscaricano solo i file di codice cambiati davvero.
 *
 *   node scripts/pezzi-stabili.mjs [dist]      (dopo il prerender, vedi `build` in package.json)
 *
 * Il problema, misurato il 24/12/2026: ogni pezzo compilato ha scritti dentro i nomi, con
 * impronta, dei pezzi che importa. Cambia una riga e cambia nome quel file, poi chi lo
 * importa, poi chi importa quello: 2.100 file su 3.302 fra due versioni quasi uguali, di cui
 * solo 19 con un contenuto diverso. Chi apriva una commessa dopo un aggiornamento riscaricava
 * quasi tutto, e i dati partivano dopo 5-6 secondi invece che dopo 1.
 *
 * Qui, per ogni pezzo:
 * 1. i nomi dei pezzi importati diventano chiavi fisse (`~k3x9ab`), ricavate da chi è il pezzo
 *    e non da cosa contiene (vedi `config/vitePezziStabili.ts`);
 * 2. l'impronta si calcola sul contenuto che resta, cioè solo il suo;
 * 3. `mappa-<impronta>.js` dice al browser quale file c'è dietro ogni chiave (import map).
 * La mappa cambia a ogni versione, i pezzi solo quando cambiano loro.
 *
 * Chi la usa: solo `dist/index.html`, cioè l'app. Le pagine pubbliche preparate dal prerender
 * e i browser che non conoscono le mappe (prima di Safari 16.4, Chrome 96, Firefox 108) usano
 * i file di prima, che restano tutti al loro posto.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { init, parse } from "es-module-lexer";

const CARTELLA = "assets-cb3";
const ELENCO = "pezzi-stabili.json";
const CIFRE = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Le prime cifre dell'impronta di un testo, in base 36 (nomi dei file) o 62 (chiavi). */
function impronta(testo, base, lunghezza) {
  let numero = BigInt(`0x${createHash("sha256").update(testo).digest("hex")}`);
  let cifre = "";
  while (cifre.length < lunghezza) {
    cifre += CIFRE[Number(numero % BigInt(base))];
    numero /= BigInt(base);
  }
  return cifre;
}

/** Una chiave fissa per ogni pezzo. Due pezzi uguali d'identità o di chiave si distinguono sempre allo stesso modo. */
export function chiavi(pezzi) {
  const perChi = new Map();
  for (const [file, chi] of Object.entries(pezzi)) {
    if (!perChi.has(chi)) perChi.set(chi, []);
    perChi.get(chi).push(file);
  }
  const identita = new Map();
  for (const [chi, file] of perChi) {
    // Capita di rado: l'ordine è quello dei nomi senza impronta, che non cambia da una versione all'altra.
    file.sort((a, b) => nudo(a).localeCompare(nudo(b)) || a.localeCompare(b));
    file.forEach((f, i) => identita.set(f, i ? `${chi}#${i}` : chi));
  }
  const conta = new Map();
  for (const chi of identita.values()) {
    const k = impronta(chi, 62, 6);
    conta.set(k, (conta.get(k) ?? 0) + 1);
  }
  return new Map([...identita].map(([file, chi]) => {
    const k = impronta(chi, 62, 6);
    return [file, `~${conta.get(k) > 1 ? impronta(chi, 62, 12) : k}`];
  }));
}

/** `Nome-IMPRONTA.js` → `Nome`. */
const nudo = (file) => file.replace(/-[\w-]{8}\.(?:js|css)$/, "");

/** Il testo di un pezzo con le chiavi al posto dei nomi con impronta. */
export function conChiavi(testo, chiave, file = "") {
  const cambi = [];
  const [importati] = parse(testo, file);
  for (const i of importati) {
    // d === -1: import statico; d >= 0: import() con un nome scritto per esteso.
    const nome = i.n?.startsWith("./") ? i.n.slice(2) : null;
    if (!nome || !chiave.has(nome)) continue;
    // Negli import() la posizione comprende le virgolette.
    cambi.push(i.d === -1 ? [i.s, i.e, chiave.get(nome)] : [i.s, i.e, `"${chiave.get(nome)}"`]);
  }
  // L'elenco dei file che Vite anticipa quando si apre una pagina, sempre in testa al pezzo.
  const elenco = /^\s*const __vite__mapDeps=.*?\.f=\[(.*?)\]\)\)\)=>/s.exec(testo);
  if (elenco) {
    const inizio = elenco.index + elenco[0].indexOf("[", elenco[0].indexOf(".f=")) + 1;
    for (const v of elenco[1].matchAll(/"([^"]+)"/g)) {
      const nome = v[1].startsWith(`${CARTELLA}/`) ? v[1].slice(CARTELLA.length + 1) : null;
      if (nome && chiave.has(nome)) cambi.push([inizio + v.index, inizio + v.index + v[0].length, `"${chiave.get(nome)}"`]);
    }
  }
  cambi.sort((a, b) => a[0] - b[0]);
  let nuovo = "";
  let fine = 0;
  for (const [da, a, valore] of cambi) {
    nuovo += testo.slice(fine, da) + valore;
    fine = a;
  }
  nuovo += testo.slice(fine);
  // Un nome rimasto porterebbe a galla la catena di prima, o due copie dello stesso modulo.
  for (const v of nuovo.matchAll(/-[\w-]{8}\.(?:js|css)/g)) {
    const nome = nuovo.slice(Math.max(0, v.index - 200), v.index + v[0].length).match(/[\w.+-]+$/)[0];
    if (chiave.has(nome)) throw new Error(`${file}: il nome ${nome} è citato in un modo non previsto`);
  }
  return nuovo;
}

/**
 * Lo script che dichiara la mappa e fa partire l'app. Classico e non modulo: la mappa vale solo
 * se arriva prima di ogni modulo.
 */
export function scriptMappa(voci, avvio, avvioDiPrima) {
  const elenco = voci.map(([chiave, file]) => `${chiave.slice(1)}:${file.replace(/\.js$/, "")}`).join(",");
  return `(function(){
var d=document,b="/${CARTELLA}/",n={},finito=false;
function avvia(f,ok,ko){var s=d.createElement("script");s.type="module";s.crossOrigin="";s.src=b+f;if(ok){s.onload=ok;s.onerror=ko}d.head.appendChild(s)}
function comePrima(){if(!finito){finito=true;avvia(${JSON.stringify(avvioDiPrima)})}}
var S=window.HTMLScriptElement;
if(!S||!S.supports||!S.supports("importmap"))return comePrima();
${JSON.stringify(elenco)}.split(",").forEach(function(v){var i=v.indexOf(":"),f=v.slice(i+1);n["~"+v.slice(0,i)]=b+f+(/\\.css$/.test(f)?"":".js")});
/* Se un'estensione ha già caricato un modulo, alcuni browser ignorano la mappa e si fermano alla prima chiave,
   senza eseguire niente: si parte coi file di prima. Il messaggio cambia da un browser all'altro, la chiave no.
   Dove l'errore arriva allo script e non alla finestra (o se manca un file) lo stesso lo fa «onerror». */
addEventListener("error",function(e){var k=/~\\w{6,12}/.exec(e.message||"");if(k&&n[k[0]])comePrima()},true);
var m=d.createElement("script");m.type="importmap";m.textContent=JSON.stringify({imports:n});d.head.appendChild(m);
window.__EIC_PEZZI__=n;
avvia(${JSON.stringify(avvio)},function(){finito=true},comePrima);
})();
`;
}

/** La pagina dell'app: stessi file anticipati, ma coi nomi nuovi, e la mappa al posto del modulo iniziale. */
export function paginaApp(html, mappa, daAnticipare, nuovi) {
  const avvio = html.match(new RegExp(`<script\\b[^>]*type="module"[^>]*\\bsrc="/${CARTELLA}/(index-[\\w-]+\\.js)"[^>]*></script>`));
  if (!avvio) throw new Error("index.html: modulo iniziale non trovato");
  // `modulepreload` farebbe partire un modulo prima della mappa; `preload` scarica e basta.
  const anticipa = (file) => `<link rel="preload" as="script" crossorigin href="/${CARTELLA}/${file}">`;
  const gia = new Set();
  let pagina = html.replace(new RegExp(`\\s*<link\\b[^>]*rel="modulepreload"[^>]*href="/${CARTELLA}/([\\w.+-]+\\.js)"[^>]*>`, "g"), (_, file) => {
    gia.add(file);
    return "";
  });
  const elenco = [...new Set([avvio[1], ...gia, ...daAnticipare])].map((file) => anticipa(nuovi.get(file) ?? file));
  // La riga commentata è il cartellino della versione: lo leggono la pubblicazione (pubblica-moduli.mjs),
  // `deployNuovo.ts` e le schede aperte da prima di questo cambio, che cercano un modulo «index-…».
  pagina = pagina.replace(avvio[0], () => [
    `<!-- versione: ${avvio[0]} -->`,
    ...elenco,
    `<script defer fetchpriority="high" src="/${CARTELLA}/${mappa}"></script>`,
  ].join("\n    "));
  if (/rel="modulepreload"|<script\b[^>]*type="module"/.test(pagina.replace(/<!--[\s\S]*?-->/g, ""))) {
    throw new Error("index.html: resta un altro modulo, la mappa verrebbe ignorata");
  }
  return pagina;
}

export async function pezziStabili(dist) {
  await init;
  const cartella = join(dist, CARTELLA);
  const elenco = join(dist, ELENCO);
  if (!existsSync(elenco)) throw new Error(`manca ${ELENCO}: la compilazione non è passata da config/vitePezziStabili.ts`);
  const { agganciato, pezzi } = JSON.parse(readFileSync(elenco, "utf8"));
  if (!agganciato) throw new Error("la funzione di Vite che anticipa i file è cambiata: aggiornare config/vitePezziStabili.ts");

  const presenti = Object.fromEntries(Object.entries(pezzi).filter(([f]) => existsSync(join(cartella, f))));
  const chiave = chiavi(presenti);
  const nuovi = new Map();
  let scritti = 0;
  for (const file of chiave.keys()) {
    if (file.endsWith(".css")) {
      nuovi.set(file, file); // I fogli di stile non citano nessuno.
      continue;
    }
    const testo = readFileSync(join(cartella, file), "utf8");
    const nuovo = conChiavi(testo, chiave, file);
    if (nuovo === testo) {
      nuovi.set(file, file); // Non importa altri pezzi: il suo nome dipende già solo da lui.
      continue;
    }
    const nome = `${nudo(file)}-${impronta(nuovo, 36, 8)}.js`;
    if (existsSync(join(cartella, nome)) && readFileSync(join(cartella, nome), "utf8") !== nuovo) {
      throw new Error(`${nome}: stesso nome, contenuto diverso`);
    }
    writeFileSync(join(cartella, nome), nuovo);
    nuovi.set(file, nome);
    scritti++;
  }

  const html = readFileSync(join(dist, "index.html"), "utf8");
  const avvio = html.match(new RegExp(`src="/${CARTELLA}/(index-[\\w-]+\\.js)"`))?.[1];
  if (!avvio || !nuovi.has(avvio)) throw new Error("index.html: modulo iniziale non trovato fra i pezzi");
  const voci = [...chiave].map(([file, k]) => [k, nuovi.get(file)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const script = scriptMappa(voci, nuovi.get(avvio), avvio);
  const mappa = `mappa-${impronta(script, 36, 8)}.js`;
  writeFileSync(join(cartella, mappa), script);

  // I pezzi che il modulo iniziale importa direttamente servono a ogni pagina: si anticipano tutti.
  const [importati] = parse(readFileSync(join(cartella, avvio), "utf8"));
  const diretti = importati.filter((i) => i.d === -1 && nuovi.has(i.n?.slice(2))).map((i) => i.n.slice(2));
  writeFileSync(join(dist, "index.html"), paginaApp(html, mappa, diretti, nuovi));
  rmSync(elenco);
  return { pezzi: nuovi.size, scritti, mappa, byteMappa: Buffer.byteLength(script), avvio: nuovi.get(avvio) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dist = resolve(process.argv[2] ?? "dist");
  try {
    const r = await pezziStabili(dist);
    console.log(`Pezzi stabili: ${r.pezzi} pezzi, ${r.scritti} riscritti, ${r.mappa} (${Math.round(r.byteMappa / 1024)} KB).`);
  } catch (errore) {
    console.error(`Pezzi stabili: ${errore instanceof Error ? errore.message : errore}`);
    process.exit(1);
  }
}
