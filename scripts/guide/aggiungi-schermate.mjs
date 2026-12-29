#!/usr/bin/env node
/**
 * Mette le schermate di schermate.json nell'archivio già pubblicato, senza ricostruirlo: utile quando le fonti
 * hanno guide nuove ancora da pubblicare. costruisci-archivio.mjs fa la stessa cosa da sé.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const qui = dirname(fileURLToPath(import.meta.url)), cartella = join(qui, "../../public/guide");
const leggi = f => JSON.parse(readFileSync(f, "utf8"));
const schermate = leggi(join(qui, "schermate.json"));
const { guide } = leggi(join(cartella, "indice.json"));
const nomi = readdirSync(cartella).filter(f => /^blocco-\d+\.json$/.test(f)).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
let messe = 0;
const testi = nomi.map(nome => {
  const blocco = leggi(join(cartella, nome));
  for (const [id, d] of Object.entries(blocco)) {
    const s = schermate[id];
    delete d.schermate;
    if (s && d.video === s.video && s.passi.length === d.passi.length) { d.schermate = s.passi; messe++; }
  }
  return JSON.stringify(blocco);
});
const versione = createHash("sha256").update(JSON.stringify(guide)).update(testi.join("")).digest("hex").slice(0, 12);
nomi.forEach((nome, n) => writeFileSync(join(cartella, nome), testi[n]));
writeFileSync(join(cartella, "indice.json"), JSON.stringify({ versione, guide }));
console.log(`${messe} guide con le schermate su ${Object.keys(schermate).length}, versione ${versione}`);
