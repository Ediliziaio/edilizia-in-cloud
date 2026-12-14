import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";

const files = [
  "fatturazione/CollegaUscitaAFattura",
  "fatturazione/PagamentiSegnatiDaSistemare",
  "fatturazione/PagamentiSegnatiRegistra",
  "tesoreria/BankMovementDetail",
  "tesoreria/DistintaDaAllegato",
  "tesoreria/DistintaVerifiche",
  "tesoreria/MovimentoSuggerimenti",
  "tesoreria/RipartizioneMovimento",
];
function visit(file, check) {
  const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  function walk(node) {
    check(node);
    ts.forEachChild(node, walk);
  }
  walk(tree);
}

const keys = new Set();
for (const file of files) {
  visit("src/components/" + file + ".tsx", node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === "t" && node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
      keys.add(node.arguments[0].text);
    }
  });
}
assert.ok(keys.size > 0);
const vars = s => [...s.matchAll(/\{[\w]+\}/g)].map(m => m[0]).sort();
for (const lang of ["en", "es", "de", "fr", "sq", "ro", "arEG", "arMA"]) {
  const seen = new Set();
  visit("src/lib/campo/lingua/dizionari/" + lang + ".ts", node => {
    if (!ts.isPropertyAssignment(node) || !ts.isStringLiteralLike(node.name)) return;
    const k = node.name.text;
    if (!keys.has(k)) return;
    assert.ok(!seen.has(k), lang + " duplicato " + k);
    seen.add(k);
    assert.ok(ts.isStringLiteralLike(node.initializer) && node.initializer.text.trim(), lang + " vuoto " + k);
    assert.deepEqual(vars(node.initializer.text), vars(k), lang + " parametri " + k);
  });
  const missing = [...keys].filter(k => !seen.has(k));
  assert.deepEqual(missing, [], lang + " traduzioni mancanti " + JSON.stringify(missing));
}
console.log(keys.size, "chiavi controllate in otto dizionari");

const migrations = readdirSync("supabase/migrations");
for (const version of ["20291213201000", "20291213202000", "20291213203000"]) {
  assert.equal(migrations.filter(x => x.startsWith(version + "_") && x.endsWith(".sql")).length, 1, version);
}
