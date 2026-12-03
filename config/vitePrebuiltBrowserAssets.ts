import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { init, parse } from "es-module-lexer";
import MagicString from "magic-string";
import type { Plugin } from "vite";

const run = promisify(execFile);
const packages = new Map([
  ["pdfmake/build/pdfmake.min.js", "pdfmake-browser.js"],
  ["pdfmake/build/vfs_fonts.js", "pdfmake-fonts.js"],
  ["exceljs", "exceljs-browser.js"],
  ["exceljs/dist/exceljs.min.js", "exceljs-browser.js"],
  ["pdfjs-dist", "pdfjs-legacy.js"],
  ["pdfjs-dist/legacy/build/pdf.mjs", "pdfjs-legacy.js"],
]);

/** Asset locali con hash, stesse librerie/API: nessuna CDN e nessuna dipendenza esterna. */
export function vitePrebuiltBrowserAssets(root: string): Plugin[] {
  const references = new Map<string, string>();
  let temporary: string | undefined;
  let sourceMap = false;
  const result = (source: MagicString, id: string) => ({
    code: source.toString(),
    map: sourceMap ? source.generateMap({ hires: "boundary", source: id, includeContent: true }) : null,
  });
  return [{
    name: "prebuilt-browser-assets", apply: "build", enforce: "pre",
    configResolved(config) { sourceMap = Boolean(config.build.sourcemap); },
    async buildStart() {
      temporary = mkdtempSync(join(tmpdir(), "eic-browser-assets-"));
      try {
        const runtimeArgs = process.versions.bun ? ["--no-env-file"] : [];
        const { stdout } = await run(process.execPath, [...runtimeArgs, "--max-old-space-size=1536", resolve(root, "scripts/prebundle-browser-assets.mjs"), temporary], {
          cwd: root, maxBuffer: 1024 * 1024,
        });
        for (const name of new Set(["posPdf.worker.js", ...packages.values()])) {
          references.set(name, this.emitFile({ type: "asset", name, source: readFileSync(join(temporary, name)) }));
        }
        const profile = process.env.EIC_BUILD_PROFILE;
        if (profile) writeFileSync(resolve(root, `${profile}.prebuilt.json`), stdout.trim());
      } catch (error) {
        rmSync(temporary, { recursive: true, force: true });
        throw error;
      }
    },
    transform(code, id) {
      if (id.split("?")[0] !== resolve(root, "src/lib/sicurezza/disegnaPdfPos.ts")) return null;
      const pattern = /new\s+URL\(\s*["']\.\/posPdf\.worker\.ts["']\s*,\s*import\.meta\.url\s*\)/g;
      const matches = [...code.matchAll(pattern)];
      if (matches.length !== 1) throw new Error("Worker POS: riferimento originale non riconosciuto");
      const match = matches[0];
      const modified = new MagicString(code);
      modified.overwrite(match.index!, match.index! + match[0].length, `import.meta.ROLLUP_FILE_URL_${references.get("posPdf.worker.js")}`);
      return result(modified, id);
    },
    closeBundle() {
      if (temporary) rmSync(temporary, { recursive: true, force: true });
    },
  }, {
    name: "prebuilt-browser-package-imports", apply: "build", enforce: "post",
    async transform(code, id) {
      if (![...packages.keys()].some(name => code.includes(name))) return null;
      await init;
      const [imports] = parse(code, id);
      let modified: MagicString | undefined;
      for (const item of imports) {
        if (item.d < 0 || !item.n) continue;
        const name = packages.get(item.n);
        if (!name) continue;
        modified ??= new MagicString(code);
        modified.overwrite(item.ss, item.se, `import(/* @vite-ignore */ import.meta.ROLLUP_FILE_URL_${references.get(name)})`);
      }
      return modified ? result(modified, id) : null;
    },
  }];
}
