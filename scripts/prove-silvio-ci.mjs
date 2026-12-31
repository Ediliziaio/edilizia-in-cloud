#!/usr/bin/env node
/**
 * Le prove di Silvio, delle guide, del cursore e dell'assistenza che nessun altro lavoro di GitHub esegue.
 *
 * La CI elenca i file di prova uno per uno: chi ne scrive uno nuovo e non lo aggiunge crede di averlo,
 * e invece non gira mai. Il 31/12/2026 erano così 77 su 144, e uno era rosso da giorni. Qui l'elenco si
 * calcola: tutto ciò che per nome appartiene alla famiglia, meno ciò che ci.yml e package.json lanciano già.
 *
 *   node scripts/prove-silvio-ci.mjs            stampa l'elenco
 *   node scripts/prove-silvio-ci.mjs --esegui   lancia vitest (il resto degli argomenti passa a vitest)
 */
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const FAMIGLIA = /silvio|copilot|guid|cursore|assisten|support/i;
const PROVA = /src\/test\/[\w./*-]+\.test\.tsx?/g;

/** Le prove nominate da una configurazione. Una riga con `-t` ne lancia solo una parte: non conta. */
export function proveNominate(testo) {
  return testo.split("\n").filter((riga) => !/\s-t\s/.test(riga)).flatMap((riga) => riga.match(PROVA) ?? [])
    .map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`));
}

export function proveDaEseguire(tutte, configurazione) {
  const nominate = proveNominate(configurazione);
  return tutte.filter((f) => FAMIGLIA.test(basename(f)) && !nominate.some((n) => n.test(f))).sort();
}

export function elenco(radice = process.cwd()) {
  const tutte = readdirSync(join(radice, "src/test"), { recursive: true })
    .map((f) => `src/test/${String(f).replaceAll("\\", "/")}`).filter((f) => /\.test\.tsx?$/.test(f));
  const pacchetto = JSON.parse(readFileSync(join(radice, "package.json"), "utf8")).scripts ?? {};
  const ci = readFileSync(join(radice, ".github/workflows/ci.yml"), "utf8");
  // Di package.json contano solo gli script che la CI lancia davvero.
  const lanciati = Object.entries(pacchetto).filter(([nome]) =>
    new RegExp(`bun(?:x)? run ${nome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w:-])`).test(ci)).map(([, comando]) => comando);
  return proveDaEseguire(tutte, [ci, ...lanciati].join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = elenco();
  if (process.argv[2] !== "--esegui") {
    console.log(file.join("\n"));
  } else {
    if (!file.length) throw new Error("Nessuna prova trovata: la famiglia non può essere vuota");
    console.log(`Prove di Silvio non lanciate altrove: ${file.length} file`);
    const esito = spawnSync("node_modules/.bin/vitest", ["run", ...process.argv.slice(3), ...file], { stdio: "inherit" });
    if (esito.error) throw esito.error;
    process.exit(esito.status ?? 1);
  }
}
