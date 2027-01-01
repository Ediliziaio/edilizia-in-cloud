// Esecuzione singola in laboratorio. Pianificabile giornalmente senza invii esterni.
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { randomUUID } = require("node:crypto");
const [input, dir, oggi] = process.argv.slice(2);
assert(input && dir && /^20\d\d-\d\d-\d\d$/.test(oggi) && new Date(oggi).toISOString().slice(0, 10) === oggi);
const temp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "controllo-mese-"));
const file = path.join(temp, "mese.cjs");
buildSync({ entryPoints: ["src/lib/chiusura/mese.ts"], outfile: file, bundle: true, platform: "node" });
const { verifica, fascicolo } = require(file);
fs.unlinkSync(file);
fs.rmdirSync(temp);
const quadri = JSON.parse(fs.readFileSync(input, "utf8"));
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const q of quadri) {
  const dati = fascicolo.parse(q.dati);
  if (dati.periodo >= oggi.slice(0, 7)) continue;
  const r = verifica(q, dati);
  const eccezioni = {};
  for (const p of r.problemi) {
    const gruppo = p.responsabile + " / " + p.area;
    eccezioni[gruppo] = (eccezioni[gruppo] ?? 0) + 1;
  }
  const body = JSON.stringify(
    { periodo: dati.periodo, versione: q.versione, controlli: r.problemi.length, eccezioni },
    null,
    2,
  ) + "\n";
  const target = path.join(dir, dati.azienda + "-" + dati.periodo + ".json");
  if (fs.existsSync(target) && fs.readFileSync(target, "utf8") === body) continue;
  const staging = path.join(dir, randomUUID());
  fs.writeFileSync(staging, body, { mode: 0o600, flag: "wx" });
  fs.renameSync(staging, target);
  console.log(dati.periodo, r.problemi.length, "verifiche aperte");
}
