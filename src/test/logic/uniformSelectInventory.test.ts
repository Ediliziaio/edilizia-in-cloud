import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

/**
 * I menu a tendina dell'app sono quelli comuni (`UniformSelect`). La regola è del 18/11/2026, ma i menu
 * nativi rimasti non sono mai stati convertiti e altri sono arrivati dopo: contati il 23/12/2026 erano 524,
 * in 289 file. Finché non si convertono, il numero può solo scendere: un menu nuovo usa `UniformSelect`, e
 * chi ne converte qualcuno abbassa il tetto.
 */
const MENU_NATIVI_DA_CONVERTIRE = 524;

it("i menu nativi non aumentano: quelli nuovi usano il componente condiviso", () => {
  const unexpected: string[] = [];
  function visit(directory: string) {
    for (const entry of readdirSync(directory, {withFileTypes:true})) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) { if (entry.name !== "test") visit(path); continue; }
      if (!path.endsWith(".tsx") || path.endsWith("/ui/uniform-select.tsx")) continue;
      const text = readFileSync(path,"utf8");
      if (!text.includes("<select")) continue;
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function inspect(node: ts.Node) {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === "select") unexpected.push(relative(process.cwd(),path));
        ts.forEachChild(node,inspect);
      }
      inspect(source);
    }
  }
  visit(join(process.cwd(),"src"));
  expect(unexpected.length, `Menu nativi per file: ${JSON.stringify(unexpected.reduce<Record<string, number>>((n, f) => ({ ...n, [f]: (n[f] ?? 0) + 1 }), {}))}`)
    .toBeLessThanOrEqual(MENU_NATIVI_DA_CONVERTIRE);
});
