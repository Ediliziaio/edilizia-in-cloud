// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createElement, type ElementType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build, type Plugin } from "vite";
import { installedDirectBindings, optimizeNamedImports, viteNamedImports } from "../../../config/viteNamedImports";

const root = process.cwd();
const targets = installedDirectBindings(root);
const artifacts = resolve(root, "work/preventivi-completamento-20261201/build-memory");
mkdirSync(artifacts, { recursive: true });
const temporary = mkdtempSync(resolve(artifacts, "named-import-test-"));
afterAll(() => rmSync(temporary, { recursive: true, force: true }));

describe("import diretti senza espandere i barrel delle icone e delle lingue", () => {
  it("conserva alias e nomi ufficiali, incluse icone con nomi storici", async () => {
    const result = await optimizeNamedImports('import { AlarmCheck as Bell, ClipboardPaste, createLucideIcon } from "lucide-react";\nimport { it as italiano, enUS } from "date-fns/locale";', "fixture.js", targets);
    expect(result?.code).toContain('import Bell from ');
    expect(result?.code).toContain('/icons/alarm-clock-check.js"');
    expect(result?.code).toContain('/createLucideIcon.js"');
    expect(result?.code).toContain('import { it as italiano } from "date-fns/locale/it"');
    expect(result?.code).toContain('import { enUS as enUS } from "date-fns/locale/en-US"');
    expect(result?.map?.sourcesContent).toHaveLength(1);
  });

  it("non costruisce sourcemap se la build non le richiede", async () => {
    const result = await optimizeNamedImports('import { ClipboardPaste } from "lucide-react";', "fixture.js", targets, false);
    expect(result?.code).toContain('/icons/clipboard-paste.js"');
    expect(result?.map).toBeNull();
  });

  it("non modifica namespace, default, dynamic, re-export, import type o nomi sconosciuti", async () => {
    for (const code of [
      'import * as Icons from "lucide-react";',
      'import Icons from "lucide-react";',
      'import Icons, { Clipboard } from "lucide-react";',
      'const icons = import("lucide-react");',
      'export { Clipboard } from "lucide-react";',
      'import type { LucideIcon } from "lucide-react";',
      'import { type LucideIcon, Clipboard } from "lucide-react";',
      'import { unknownIcon } from "lucide-react";',
      'const quoted = \'import { Clipboard } from "lucide-react"\';',
      '// import { Clipboard } from "lucide-react";\nexport const x = 1;',
    ]) expect(await optimizeNamedImports(code, "fixture.js", targets)).toBeNull();
  });

  it("gestisce commenti, import multilinea e punto e virgola facoltativo", async () => {
    const result = await optimizeNamedImports('import { /* quello giusto */ ClipboardPaste as Paste,\n// non un’altra icona\nAlarmCheck, } from "lucide-react"\nconsole.log(Paste, AlarmCheck)', "fixture.js", targets);
    expect(result?.code).toContain('import Paste from ');
    expect(result?.code).toContain('import AlarmCheck from ');
    expect(result?.code).toContain('console.log(Paste, AlarmCheck)');
  });

  it("verifica tutti i riferimenti del pacchetto installato senza sostituire i disegni", () => {
    const icons = targets.get("lucide-react")!;
    expect(icons.size).toBeGreaterThan(1000);
    expect(icons.get("AlarmCheck")).toEqual(icons.get("AlarmClockCheck"));
    for (const target of icons.values()) {
      expect(target.imported).toBe("default");
      expect(readFileSync(target.module, "utf8")).toContain("export");
    }
    expect(targets.get("date-fns/locale")?.get("arMA")?.module).toBe("date-fns/locale/ar-MA");
  });

  it("nel bundle reale conserva SVG, factory, alias e date riducendo il grafo", async () => {
    const entry = resolve(temporary, "entry.js");
    writeFileSync(entry, `
      import { ClipboardPaste, LucideClipboardPaste, AlarmCheck, AlarmClockCheck, createLucideIcon, Icon } from "lucide-react";
      import { it, enUS } from "date-fns/locale";
      export { ClipboardPaste, LucideClipboardPaste, AlarmCheck, AlarmClockCheck, createLucideIcon, Icon, it, enUS };
      export const moduleMarker = () => "unchanged-fixture";
    `);
    async function bundle(name: string, optimize: boolean, sourceMap = false) {
      const modules = new Set<string>();
      const counter: Plugin = { name: "count-real-modules", moduleParsed(info) { modules.add(info.id); } };
      const output = await build({
        root, configFile: false, logLevel: "silent", plugins: [...(optimize ? [viteNamedImports(root)] : []), counter],
        build: { write: false, minify: false, sourcemap: sourceMap, lib: { entry, formats: ["es"] }, rollupOptions: { external: ["react"], maxParallelFileOps: 128 } },
      });
      const result = Array.isArray(output) ? output[0] : output;
      if (!("output" in result)) throw new Error("Output inatteso");
      const chunk = result.output.find(c => c.type === "chunk");
      if (!chunk || chunk.type !== "chunk") throw new Error("Bundle mancante");
      if (sourceMap) expect(chunk.map?.sources.some(source => source.endsWith("entry.js"))).toBe(true);
      for (const asset of result.output) {
        if (asset.type === "asset") writeFileSync(resolve(temporary, asset.fileName), asset.source);
      }
      const file = resolve(temporary, `${name}.mjs`);
      writeFileSync(file, chunk.code);
      return { values: await import(/* @vite-ignore */ pathToFileURL(file).href), modules };
    }
    const before = await bundle("barrel", false);
    const after = await bundle("direct", true);
    const withMap = await bundle("direct-map", true, true);
    expect(withMap.values.moduleMarker()).toBe(before.values.moduleMarker());
    for (const name of ["ClipboardPaste", "AlarmCheck", "AlarmClockCheck"]) {
      const svg = (value: ElementType) => renderToStaticMarkup(createElement(value, { size: 31, strokeWidth: 3, color: "#123456", className: "unchanged-icon" }));
      expect(svg(after.values[name])).toBe(svg(before.values[name]));
      expect(svg(withMap.values[name])).toBe(svg(before.values[name]));
    }
    expect(after.values.ClipboardPaste).toBe(after.values.LucideClipboardPaste);
    expect(after.values.AlarmCheck).toBe(after.values.AlarmClockCheck);
    const customNode = [["path", { d: "M1 2L3 4", key: "same-path" }]];
    for (const result of [before, after]) {
      expect(renderToStaticMarkup(createElement(result.values.createLucideIcon("Same", customNode)))).toContain('d="M1 2L3 4"');
      expect(renderToStaticMarkup(createElement(result.values.Icon, { iconNode: customNode }))).toContain('d="M1 2L3 4"');
    }
    for (const language of ["it", "enUS"]) {
      expect(after.values[language].code).toBe(before.values[language].code);
      expect(after.values[language].localize.month(11, { width: "wide" })).toBe(before.values[language].localize.month(11, { width: "wide" }));
      expect(after.values[language].formatDistance("xDays", 12, { addSuffix: true, comparison: 1 })).toBe(before.values[language].formatDistance("xDays", 12, { addSuffix: true, comparison: 1 }));
    }
    expect(after.modules.size).toBeLessThan(before.modules.size / 2);
    expect([...after.modules].some(id => id.endsWith("/locale/mk.js"))).toBe(false);
    writeFileSync(resolve(root, "work/preventivi-completamento-20261201/build-memory/named-import-equivalence.json"), JSON.stringify({ beforeModules: before.modules.size, afterModules: after.modules.size, svg: "equal", aliases: "equal", locales: "equal" }, null, 2));
  }, 60_000);
});
