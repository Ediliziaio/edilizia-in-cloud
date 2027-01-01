const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { buildSync } = require("esbuild");
const { execFileSync } = require("node:child_process");
const input = process.argv[2], quadri = JSON.parse(fs.readFileSync(input, "utf8"));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "due-mesi-"));
const file = path.join(temp, "verifica.cjs");
buildSync({ entryPoints: ["src/lib/chiusura/mese.ts"], outfile: file, bundle: true, platform: "node" });
const { verifica, fascicolo } = require(file);
fs.unlinkSync(file);
assert.deepEqual(quadri.map((q) => q.periodo), ["2025-12", "2026-01"]);
for (const [i, q] of quadri.entries()) {
  const f = fascicolo.parse(q.dati);
  assert.equal(q.versione, 1);
  assert.equal(q.libri.dare, q.libri.avere);
  assert.equal(q.banca.banca, [4000, 2500][i]);
  assert.equal(q.banca.differenza, 0);
  assert.equal(f.debiti[0].finale, (i + 1) * 11000);
  if (i) assert.equal(q.precedente.debiti[0].finale, f.debiti[0].iniziale);
  const r = verifica(q, f);
  assert.deepEqual(r.dopoChiusura, { F24: i ? 35000 : 0, Netti: 0 });
  assert.deepEqual(r.problemi, []);
  assert.deepEqual([r.sospeso, r.indiretti, r.totale, r.regolate], [0, 12000, 257500, 1]);
  assert.deepEqual(r.margini.map((m) => m.costo), [129211, 116289]);
  console.log(
    q.periodo,
    "saldo EUR",
    q.banca.banca,
    "TFR finale EUR",
    f.debiti[0].finale / 100,
    "costo EUR",
    r.totale / 100,
  );
}
const avvisi = path.join(temp, "avvisi");
const batch = (file, giorno) =>
  execFileSync(process.execPath, [path.join(__dirname, "riepilogo.cjs"), file, avvisi, giorno], {
    encoding: "utf8",
  });
assert.match(batch(input, "2026-01-15"), /^2025-12 0 verifiche aperte\n$/);
assert.match(batch(input, "2026-02-20"), /^2026-01 0 verifiche aperte\n$/);
assert.equal(batch(input, "2026-02-21"), "");
const gennaio = quadri[1];
gennaio.dati.ricevute[0].esito = "scartata";
gennaio.dati.debiti[0].iniziale++;
gennaio.dati.debiti[0].regolato++;
gennaio.dati.eventi[0].esito = "ritorno";
const modifica = path.join(temp, "modifica.json");
fs.writeFileSync(modifica, JSON.stringify([gennaio]), { mode: 0o600 });
assert.match(batch(modifica, "2026-02-22"), /2026-01 4 verifiche aperte/);
assert.equal(batch(modifica, "2026-02-23"), "");
const report = fs.readFileSync(path.join(avvisi, gennaio.azienda + "-2026-01.json"), "utf8");
assert.doesNotMatch(report, /11111111|SALDO|150000|LAB/);
assert.equal(fs.readdirSync(avvisi).length, 2);
for (const name of fs.readdirSync(avvisi)) fs.unlinkSync(path.join(avvisi, name));
fs.rmdirSync(avvisi);
fs.unlinkSync(modifica);
fs.rmdirSync(temp);
console.log("OK riapertura, scarto, ritorno, deduplica e rettifica del riepilogo");
