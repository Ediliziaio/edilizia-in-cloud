import { describe, expect, it } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source = fs.readFileSync("scripts/typecheck-ratchet.mjs", "utf8");
const ast = ts.createSourceFile("ratchet.js", source, ts.ScriptTarget.Latest, true);
const fn = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === "eseguiTsc")!;
const diagnostic = "src/example.ts(1,2): error TS2322: Type mismatch\n";
function run(failure?: Record<string, unknown>) {
  const execute = vm.runInNewContext(`${fn.getText(ast)}; eseguiTsc`, {
    process: { env: {}, execPath: "/node" }, RADICE: "/fixture", COMPILATORE: "/fixture/tsc.js", execFileSync: () => { if (failure) throw failure; return ""; },
  });
  return execute();
}
describe("typecheck ratchet compiler failures", () => {
  it("invalidates a real local semantic cache after a dependency changes and matches a fresh check", () => {
    const root = fs.mkdtempSync(join(tmpdir(), "eic-typecheck-cache-"));
    const cache = join(root, "check.tsbuildinfo");
    try {
      fs.writeFileSync(join(root, "tsconfig.app.json"), JSON.stringify({
        compilerOptions: { noEmit: true, strict: true, skipLibCheck: true, types: [],
          target: "ES2022", module: "ESNext", moduleResolution: "bundler" },
        files: ["dependency.ts", "consumer.ts"],
      }));
      const dependency = join(root, "dependency.ts");
      fs.writeFileSync(dependency, "export const value = 1;\n");
      fs.writeFileSync(join(root, "consumer.ts"), 'import { value } from "./dependency"; const checked: number = value;\n');
      const check = (ci = false) => vm.runInNewContext(`${fn.getText(ast)}; eseguiTsc()`, {
        process: { env: { TYPECHECK_INCREMENTAL_CACHE: cache, ...(ci ? { CI: "true" } : {}) }, execPath: process.execPath },
        RADICE: root, COMPILATORE: createRequire(import.meta.url).resolve("typescript/lib/tsc.js"), execFileSync,
      });
      expect(check()).toBe("");
      expect(fs.existsSync(cache)).toBe(true);
      fs.writeFileSync(dependency, 'export const value = "changed";\n');
      const cachedDiagnostics = check();
      expect(cachedDiagnostics).toContain("error TS2322");
      expect(check(true)).toBe(cachedDiagnostics);
      fs.writeFileSync(dependency, "export const value = 2;\n");
      expect(check()).toBe("");
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }, 30000);
  it("accepts a completed clean compiler", () => expect(run()).toBe(""));
  it.each([1, 2])("compares completed compiler diagnostics, exit %s", status => {
    expect(run({ status, stdout: diagnostic, stderr: "", signal: null })).toBe(diagnostic);
  });
  it.each([
    { status: 143, stdout: "", stderr: "Terminated" },
    { status: 137, stdout: diagnostic, stderr: "Killed" },
    { status: null, signal: "SIGKILL", stdout: diagnostic },
    { status: 1, stdout: "", stderr: "npm error unavailable" },
    { status: 1, stdout: "error TS5058: Config does not exist" },
    { status: 2, stdout: diagnostic + "error TS5023: Unknown compiler option" },
    { status: 2, code: "ENOBUFS", stdout: diagnostic },
    { code: "ENOENT" },
  ])("never treats an incomplete/invalid run as zero errors: %j", failure => {
    expect(() => run(failure)).toThrow(/Controllo TypeScript non completato/);
  });
});
