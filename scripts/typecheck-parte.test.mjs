import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";

test("il controllo in due parti conserva errori, import e tipi globali", () => {
  const cwd = mkdtempSync(join(tmpdir(), "eic-types-"));
  const file = (path, s) => writeFileSync(join(cwd, path), s);
  const run = (script, ...args) => execFileSync(process.execPath, [resolve(script), ...args],
    { cwd, encoding: "utf8", stdio: "pipe" });
  try {
    mkdirSync(join(cwd, "src/test"), { recursive: true });
    file("tsconfig.app.json", JSON.stringify({ include: ["src"], compilerOptions: { types: [], skipLibCheck: true } }));
    file("src/global.d.ts", "declare const voce: string;");
    file("src/a.ts", "export const a: number = voce;");
    file("src/test/b.ts", 'import {a} from "../a"; const b: string = a;');
    const parte = nome => JSON.parse(run("scripts/typecheck-parte.mjs", nome));
    const app = parte("app"), prove = parte("test");
    assert.equal(app.elenco, prove.elenco);
    assert.equal(app.verificati + prove.verificati, app.totale);
    assert.match(app.output, /a\.ts.*TS2322/);
    assert.match(prove.output, /b\.ts.*TS2322/);
    let output;
    try { run("node_modules/typescript/lib/tsc.js", "-p", "tsconfig.app.json", "--noEmit", "--pretty", "false"); }
    catch (e) { output = e.stdout; }
    assert.equal(app.output + prove.output, output);
    file("src/test/b.ts", "const b = ;");
    assert.match(parte("app").output, /b\.ts.*TS1109/);
    file("tsconfig.app.json", "{");
    assert.throws(() => parte("app"));
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});
