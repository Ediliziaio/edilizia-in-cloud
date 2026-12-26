import ts from "typescript";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { derivedAfterSnapshot } from "./derived-after-snapshot.mjs";

const source = "src/hooks/usePermissions.ts";
function mapper(text) {
  const tree = ts.createSourceFile(source, text, ts.ScriptTarget.Latest, true);
  const names = ["mapDbRowToPermissions", "senzaScritture", "readActionMetadata"];
  const code = tree.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text))
    .map(n => n.getText(tree).replace(/^export /, "")).join("\n");
  const js = ts.transpileModule(code, {compilerOptions: {target:ts.ScriptTarget.ES2022}}).outputText;
  return vm.runInNewContext(js + "\nmapDbRowToPermissions", {}, {timeout: 1000});
}
const current = mapper(readFileSync(source, "utf8"));
const read = file => JSON.parse(readFileSync(file, "utf8"));
const [file, ref] = process.argv.slice(2);
const totals = {rows:0, unchanged:0, lost:0, gained:0, unknown:0};
const changes = [];
function check(row, expected, sample) {
  totals.rows++;
  const actual = JSON.parse(JSON.stringify(current(row)));
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  if (!keys.size) throw Error("Baseline vuota");
  for (const key of keys) {
    const before = expected[key], after = actual[key];
    const kind = !(key in expected && key in actual) ? "unknown" :
      isDeepStrictEqual(before, after) ? "unchanged" :
      before === true && after === false ? "lost" :
      before === false && after === true ? "gained" : "unknown";
    totals[kind]++;
    // Nessuna deroga implicita per il rilascio senza override.
    if(kind !== "unchanged") changes.push({sample, key, kind, source:"legacy-mapper"});
  }
}
if (file) {
  if (!/^[a-f0-9]{10,40}$/.test(ref ?? "")) throw Error("Specificare il commit precedente");
  const previous = mapper(execFileSync("git", ["show", ref + ":" + source], {encoding:"utf8"}));
  const {keys,rows} = read(file);
  const seen = new Set();
  for (const {u,c,flags,roles,...fields} of rows) {
    if (!u || !c || seen.has(u+c) || flags.length !== keys.length || /[^01-]/.test(flags)) throw Error("Campione non valido");
    seen.add(u+c);
    const row = {...fields, ...Object.fromEntries(keys.map((k,i)=>[k,flags[i]==="-"?null:flags[i]==="1"]))};
    check(row, JSON.parse(JSON.stringify(previous(row))), [u,c]);
  }
} else {
  for (const suffix of ["","-20261205"]) {
    const fixture = read("src/test/fixtures/authorization-current-snapshots"+suffix+".json");
    if (fixture.cases.reduce((n,r)=>n+r.accounts,0) !== fixture.provenance.permissionRows) throw Error("Campione incompleto");
    for (const row of fixture.cases) check(row.permissions,{...derivedAfterSnapshot(row.permissions),...row.expected},[suffix,row.sample]);
  }
}
console.log(JSON.stringify({totals,changes}));
if (!totals.rows || changes.length) process.exitCode = 1;
