/**
 * Porta i modi di dire nell'indice già pubblicato, senza rileggere le guide né i video.
 * Serve quando cambiano solo i sinonimi: titoli, passi, blocchi e filmati restano quelli.
 *   node scripts/guide/aggiorna-modi-di-dire.mjs            aggiorna public/guide/indice.json
 *   node scripts/guide/aggiorna-modi-di-dire.mjs --prima=<file>   toglie prima quelli di una versione precedente di modi-di-dire.json
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const leggi = f => JSON.parse(readFileSync(f, "utf8"));
const file = new URL("../../public/guide/indice.json", import.meta.url);
const modi = leggi(new URL("./modi-di-dire.json", import.meta.url));
const doppioni = leggi(new URL("./doppioni.json", import.meta.url));
const da = process.argv.find(a => a.startsWith("--prima="))?.slice(8);
const prima = da ? leggi(da) : {};
const indice = leggi(file);
const di = id => [id, ...Object.keys(doppioni).filter(v => doppioni[v] === id)];
let nuove = 0;
for (const g of indice.guide) {
  const vecchie = new Set(di(g.id).flatMap(i => prima[i] ?? []));
  const ora = di(g.id).flatMap(i => modi[i] ?? []);
  const tenute = (g.domande ?? []).filter(d => !vecchie.has(d) || ora.includes(d));
  const domande = [...new Set([...tenute, ...ora])];
  nuove += domande.length - tenute.length;
  g.domande = domande;
}
const versione = createHash("sha256").update(indice.versione).update(JSON.stringify(indice.guide)).digest("hex").slice(0, 12);
writeFileSync(file, JSON.stringify({ ...indice, versione }));
console.log(`${nuove} modi di dire nuovi nell'indice, versione ${versione}`);
