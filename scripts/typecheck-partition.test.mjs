import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import test from "node:test";
test("Verifica tutti i file con gli stessi tipi globali e le stesse diagnosi di tsc", () => {
  const cwd = mkdtempSync(join(tmpdir(), "eic-ts-"));
  try {
    const put = (n, s) => writeFileSync(join(cwd, n), s);
    put(
      "tsconfig.app.json",
      JSON.stringify({
        compilerOptions: {
          skipLibCheck: true,
          module: "esnext",
          target: "es2020",
          strict: true,
          types: [],
        },
        include: ["*.ts"],
      }),
    );
    put("global.d.ts", "declare const fromGlobal: number;");
    put("a.ts", "export const a:string=fromGlobal");
    put("b.ts", 'import {a} from "./a"; export const b:number=a;');
    put("c.ts", 'const c: number = "test";');
    put("d.ts", "let bad = ;");
    for (const syntax of [true, false]) {
      if (!syntax) put("d.ts", "let ok=1");
      const parts = [0, 1].map((i) =>
        JSON.parse(
          execFileSync(
            process.execPath,
            [resolve("scripts/typecheck-partition.mjs"), String(i)],
            { cwd, encoding: "utf8" },
          ),
        ),
      );
      assert.equal(parts[0].firma, parts[1].firma);
      assert.equal(parts[0].verificati + parts[1].verificati, parts[0].totale);
      const errors = parts
        .flatMap((p) => p.testo.trim().split("\n"))
        .filter(Boolean);
      let reference;
      try {
        execFileSync(
          process.execPath,
          [
            resolve("node_modules/typescript/lib/tsc.js"),
            "-p",
            "tsconfig.app.json",
            "--noEmit",
            "--pretty",
            "false",
          ],
          { cwd, encoding: "utf8" },
        );
      } catch (e) {
        reference = e.stdout.trim().split("\n");
      }
      if (!syntax) assert.deepEqual(errors.sort(), reference.sort());
      else for (const e of reference) assert(errors.includes(e));
      assert.equal(errors.length, syntax ? 4 : 3);
    }
  } finally {
    rmSync(cwd, { recursive: true });
  }
});
