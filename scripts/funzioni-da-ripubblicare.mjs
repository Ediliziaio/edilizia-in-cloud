#!/usr/bin/env node
/**
 * Quali edge function vanno ripubblicate, dato l'elenco dei file cambiati.
 *
 * Il CI ripubblicava solo le funzioni con un file proprio modificato, e
 * saltava `supabase/functions/_shared/`. Ma le librerie condivise finiscono
 * DENTRO il pacchetto di ogni funzione al momento della pubblicazione: se
 * cambia una libreria e non si tocca anche il file della funzione, in
 * produzione resta la versione vecchia. È costato mezza giornata il
 * 10/09/2026: la correzione al client IMAP era su `_shared/imapSmtpClient.ts`,
 * `email-poll-inbox` l'ha presa (aveva anche un file suo modificato) e
 * `email-send` no — la posta si riceveva ma non si riusciva a inviarla.
 *
 * Qui si risale la catena: libreria cambiata → librerie che la importano →
 * funzioni che importano l'una o l'altra.
 *
 * Uso:  node scripts/funzioni-da-ripubblicare.mjs file1 file2 …
 *       git diff --name-only BASE HEAD | node scripts/funzioni-da-ripubblicare.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

const RADICE = "supabase/functions";
const CODICE_COMUNE = "shared/";

/** Runtime modules, including compact vendored ESM, below a directory. */
function fileTs(cartella) {
  const trovati = [];
  const gira = (dir) => {
    let voci;
    try { voci = readdirSync(dir); } catch { return; }
    for (const v of voci) {
      const p = join(dir, v);
      if (statSync(p).isDirectory()) gira(p);
      else if (/\.(?:ts|mjs|js)$/.test(v)) trovati.push(p);
    }
  };
  gira(cartella);
  return trovati;
}

/**
 * I moduli condivisi importati da un file, per nome (`_shared/x`).
 *
 * Vanno seguiti due modi di scrivere lo stesso import: dalla cartella di una
 * funzione si scrive `../_shared/x`, ma fra librerie della stessa cartella si
 * scrive `./x` — ed è così che `emailProvider` tira dentro il client IMAP.
 */
function importati(percorso) {
  let testo = "";
  try { testo = readFileSync(percorso, "utf8"); } catch { return []; }
  const comune = percorso.startsWith(CODICE_COMUNE);
  // Dalla cartella shared/ i riferimenti relativi si leggono come se stesse due livelli più su.
  const cartella = comune ? join("../..", dirname(percorso)) : dirname(percorso).slice(RADICE.length + 1); // es. "_shared"
  const nomi = new Set();
  for (const m of testo.matchAll(/["']((?:\.{1,2}\/)+[A-Za-z0-9_./-]+?)(?:\.ts)?["']/g)) {
    const riferimento = m[1];
    const risolto = normalize(join(cartella, riferimento)).replace(/\\/g, "/");
    if (risolto.startsWith("_")) nomi.add(risolto);
    // `../../../shared/x` da una funzione: fuori da supabase/functions, si tiene dalla radice.
    else if (risolto.startsWith("../../shared/")) nomi.add(risolto.slice("../../".length));
  }
  return [...nomi];
}

export function funzioniDaRipubblicare(fileCambiati) {
  const puliti = fileCambiati.map((f) => f.trim());
  const dentroFunzioni = puliti.filter((f) => f.startsWith(`${RADICE}/`));

  const dirette = new Set();
  const librerieCambiate = new Set();
  for (const f of dentroFunzioni) {
    const parte = f.slice(RADICE.length + 1).split("/")[0];
    if (!parte) continue;
    if (parte.startsWith("_")) {
      const nome = f.slice(RADICE.length + 1).replace(/\.ts$/, "");
      librerieCambiate.add(nome);
    } else {
      dirette.add(parte);
    }
  }

  // Il codice di `shared/` entra nel pacchetto delle funzioni che lo importano, anche di rimbalzo.
  for (const f of puliti) {
    if (f.startsWith(CODICE_COMUNE) && f.endsWith(".ts")) librerieCambiate.add(f.replace(/\.ts$/, ""));
  }
  if (librerieCambiate.size === 0) return [...dirette].sort();

  // Una libreria che ne importa un'altra cambiata è cambiata anche lei.
  const libFile = fileTs(`${RADICE}/_shared`).concat(
    readdirSync(RADICE)
      .filter((d) => d.startsWith("_") && d !== "_shared")
      .flatMap((d) => fileTs(join(RADICE, d))),
  );
  const comuni = fileTs(CODICE_COMUNE);
  let cresce = true;
  while (cresce) {
    cresce = false;
    for (const p of [...libFile, ...comuni]) {
      const nome = (p.startsWith(CODICE_COMUNE) ? p : p.slice(RADICE.length + 1)).replace(/\.ts$/, "");
      if (librerieCambiate.has(nome)) continue;
      if (importati(p).some((dip) => librerieCambiate.has(dip))) {
        librerieCambiate.add(nome);
        cresce = true;
      }
    }
  }

  // Le funzioni che importano una qualunque delle librerie toccate.
  for (const cartella of readdirSync(RADICE)) {
    if (cartella.startsWith("_") || cartella.startsWith(".")) continue;
    let statistica;
    try { statistica = statSync(join(RADICE, cartella)); } catch { continue; }
    if (!statistica.isDirectory()) continue;
    const usa = fileTs(join(RADICE, cartella))
      .concat(["deno.json", "deno.jsonc", "import_map.json"].map(n => join(RADICE, cartella, n)))
      .some((f) => importati(f).some((dip) => librerieCambiate.has(dip)));
    if (usa) dirette.add(cartella);
  }
  return [...dirette].sort();
}

// Eseguito da riga di comando: argomenti o stdin, una funzione per riga.
// pathToFileURL e non `file://${argv[1]}`: con uno spazio nel percorso —
// "/Users/…/Edilizia in Cloud" — import.meta.url lo scrive %20 e il confronto
// falliva, quindi da riga di comando lo script non stampava nulla. Su CI il
// percorso non ha spazi e il baco non si vedeva.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const daArgomenti = process.argv.slice(2);
  const file = daArgomenti.length > 0
    ? daArgomenti
    : readFileSync(0, "utf8").split("\n").filter(Boolean);
  console.log(funzioniDaRipubblicare(file).join(" "));
}
