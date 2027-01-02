#!/usr/bin/env node
import { integraSchermate } from "./integra-schermate.mjs";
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

const { guide } = leggi(join(cartella, "indice.json"));
const nomi = readdirSync(cartella).filter(f => /^blocco-\d+\.json$/.test(f)).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
const blocchi = nomi.map(nome => leggi(join(cartella, nome)));
const voci = guide.map(indice => ({ indice, dettaglio: blocchi[indice.blocco][indice.id] }));
integraSchermate(voci);
const messe = voci.filter(({ dettaglio: d }) => d.schermate?.some(Boolean) || d.immagini).length;
const testi = blocchi.map(b => JSON.stringify(b));
const versione = createHash("sha256").update(JSON.stringify(guide)).update(testi.join("")).digest("hex").slice(0, 12);
nomi.forEach((nome, n) => writeFileSync(join(cartella, nome), testi[n]));
writeFileSync(join(cartella, "indice.json"), JSON.stringify({ versione, guide }));
console.log(`${messe} guide con le schermate su ${guide.length}, versione ${versione}`);
