#!/usr/bin/env node
/**
 * Genera la distinta dei componenti software (SBOM) in formato CycloneDX 1.5 e
 * il censimento delle licenze, leggendo i `package.json` davvero installati in
 * `node_modules` — non il `package.json` del progetto, che elenca solo le
 * dipendenze dirette e non dice sotto quale licenza arrivano le transitive.
 *
 *   node scripts/genera-sbom.mjs                 → docs/sbom.json + riepilogo a schermo
 *   node scripts/genera-sbom.mjs --uscita <dir>  → scrive altrove
 *
 * Serve alla registrazione SIAE e alla perizia: la distinta va rigenerata alla
 * versione che si deposita, perché deve descrivere quel preciso albero.
 */
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { raccogliNonNpm } from "./sbom-non-npm.mjs";

const radice = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const iUscita = process.argv.indexOf("--uscita");
const cartellaUscita = iUscita > -1 ? resolve(process.argv[iUscita + 1]) : join(radice, "docs");

const progetto = JSON.parse(readFileSync(join(radice, "package.json"), "utf8"));
const produzione = new Set(Object.keys(progetto.dependencies || {}));
const sviluppo = new Set(Object.keys(progetto.devDependencies || {}));

/** Licenze che obbligano a qualcosa anche solo distribuendo il bundle. */
const DA_GUARDARE = /GPL|AGPL|LGPL|MPL|CDDL|EPL|SSPL|CC-BY-SA|OSL|CPAL|SEE LICENSE|no charge/i;

function licenzaDi(m) {
  if (typeof m.license === "string") return m.license;
  if (m.license?.type) return m.license.type;
  if (Array.isArray(m.licenses)) return m.licenses.map((l) => l.type || l).join(" OR ");
  return "NON DICHIARATA";
}

/**
 * I pacchetti che non dichiarano la licenza nel manifesto: letta a mano il
 * 07/12/2026 nel file di licenza che pubblicano, o accertato che non c'è.
 * Senza questa tabella l'SBOM del deposito uscirebbe con quattro «NON
 * DICHIARATA», e un perito che le trova se le segna.
 */
const LICENZE_LETTE = {
  "leaflet.heat@0.2.0": ["BSD-2-Clause", "file LICENSE del pacchetto"],
  "png-js@1.1.0": ["MIT", "file LICENSE del pacchetto"],
  "png-js@2.0.0": ["MIT", "file LICENSE del pacchetto"],
  // Nessuna licenza, da nessuna parte: né manifesto, né file, né README, e il
  // repository di origine non risponde più. Non viene distribuita — vedi
  // THIRD_PARTY_NOTICES.md.
  "buffers@0.1.1": ["NESSUNA LICENZA DICHIARATA", "verificato: manifesto, file, README, repository"],
};

const pacchetti = new Map();
function scorri(cartella, prefisso = "") {
  let voci;
  try {
    voci = readdirSync(cartella);
  } catch {
    return;
  }
  for (const voce of voci) {
    if (voce === ".bin" || voce === ".cache") continue;
    const percorso = join(cartella, voce);
    let st;
    try {
      st = statSync(percorso);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    if (voce.startsWith("@")) {
      scorri(percorso, `${voce}/`);
      continue;
    }
    const manifesto = join(percorso, "package.json");
    if (existsSync(manifesto)) {
      try {
        const m = JSON.parse(readFileSync(manifesto, "utf8"));
        const nome = prefisso + voce;
        const chiave = `${nome}@${m.version}`;
        if (!pacchetti.has(chiave)) {
          const letta = LICENZE_LETTE[chiave];
          pacchetti.set(chiave, {
            nome,
            versione: m.version || "0.0.0",
            licenza: letta ? letta[0] : licenzaDi(m),
            fonte: letta ? letta[1] : "",
            sito: m.homepage || (typeof m.repository === "string" ? m.repository : m.repository?.url) || "",
            ambito: produzione.has(nome) ? "produzione" : sviluppo.has(nome) ? "sviluppo" : "transitiva",
          });
        }
      } catch {
        /* manifesto illeggibile: lo si ignora, non si inventa */
      }
    }
    const annidato = join(percorso, "node_modules");
    if (existsSync(annidato)) scorri(annidato, "");
  }
}
scorri(join(radice, "node_modules"));

const elenco = [...pacchetti.values()].sort((a, b) => a.nome.localeCompare(b.nome));
for (const p of elenco) p.origine = "npm";

// Tutto ciò che npm non vede: moduli remoti Deno delle edge function, librerie
// native di Android e iOS, font, codice di terzi copiato nel repository.
const { componenti: nonNpm, problemi } = raccogliNonNpm(radice);
const perLicenza = {};
for (const p of elenco) perLicenza[p.licenza] = (perLicenza[p.licenza] || 0) + 1;
const daGuardare = elenco.filter((p) => DA_GUARDARE.test(p.licenza));

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: "application",
      name: progetto.name,
      version: progetto.version,
      description: "Gestionale cloud per imprese edili italiane",
    },
    properties: [{ name: "generato-da", value: "scripts/genera-sbom.mjs" }],
  },
  components: [...elenco, ...nonNpm].map((p) => ({
    type: "library",
    name: p.nome,
    version: p.versione,
    licenses: [{ license: { name: p.licenza } }],
    purl: `pkg:npm/${p.nome}@${p.versione}`,
    externalReferences: p.sito ? [{ type: "website", url: p.sito }] : undefined,
    properties: [
      { name: "ambito", value: p.ambito || "runtime" },
      { name: "origine", value: p.origine },
      ...(p.fonte ? [{ name: "licenza-letta-da", value: p.fonte }] : []),
    ],
  })),
};

mkdirSync(cartellaUscita, { recursive: true });
writeFileSync(join(cartellaUscita, "sbom.json"), `${JSON.stringify(sbom, null, 2)}\n`);

const distinti = (ambito) => new Set(elenco.filter((p) => p.ambito === ambito).map((p) => p.nome)).size;
const copie = (ambito) => elenco.filter((p) => p.ambito === ambito).length;
const righe = [
  // Un pacchetto installato in due versioni è due copie e un nome: vanno detti entrambi,
  // o il conteggio sembra più grande di quello dichiarato in package.json.
  `Copie installate: ${elenco.length} — pacchetti distinti: ${new Set(elenco.map((p) => p.nome)).size}`,
  `  produzione dirette: ${distinti("produzione")} (${copie("produzione")} copie)`,
  `  sviluppo dirette:   ${distinti("sviluppo")} (${copie("sviluppo")} copie)`,
  `  transitive:         ${distinti("transitiva")} (${copie("transitiva")} copie)`,
  "",
  "Licenze:",
  ...Object.entries(perLicenza)
    .sort((a, b) => b[1] - a[1])
    .map(([l, n]) => `  ${String(n).padStart(5)}  ${l}`),
  "",
  `Da guardare una per una (${daGuardare.length}):`,
  ...daGuardare.map((p) => `  ${p.nome}@${p.versione} — ${p.licenza} [${p.ambito}]`),
  "",
  `Componenti non npm: ${nonNpm.length}`,
  ...Object.entries(
    nonNpm.reduce((a, c) => ({ ...a, [c.origine]: (a[c.origine] || 0) + 1 }), {}),
  ).map(([o, n]) => `  ${String(n).padStart(5)}  ${o}`),
];
console.log(righe.join("\n"));
console.log(`\nScritto ${join(cartellaUscita, "sbom.json")}`);

// Un import remoto nuovo, o un font senza licenza accanto, fermano la distinta
// invece di finire nel deposito senza licenza.
if (problemi.length) {
  console.error(`\n${problemi.length} da sistemare prima del deposito:`);
  for (const p of problemi) console.error(`  - ${p}`);
  process.exit(1);
}
