/**
 * Stampa delle pagine dello studio. In src/index.css la regola di stampa nasconde ogni <header>, <aside> e <nav>:
 * un'intestazione di contenuto (il report dice di quale azienda e di quale periodo) sparirebbe dal foglio.
 * Chi ne mette una deve dire se in stampa resta (print:!flex / print:!block) o se va via (print:hidden).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const CARTELLE = ["src/pages/accountant", "src/components/accountant"];
const file = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? file(p) : p.endsWith(".tsx") ? [p] : [];
});

it("ogni <header>, <aside> e <nav> dello studio dice cosa fare in stampa", () => {
  const senza = CARTELLE.flatMap(file).flatMap((p) => [...readFileSync(p, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "").matchAll(/<(header|aside|nav)\b[^>]*>/g)]
    .filter((m) => !/print:(!flex|!block|!grid|hidden)/.test(m[0])).map((m) => `${p}: ${m[0].slice(0, 80)}`));
  expect(senza).toEqual([]);
});

it("la regola globale che nasconde header, aside e nav c'è ancora: se cambia, questa prova va rivista", () => {
  expect(readFileSync("src/index.css", "utf8")).toMatch(/@media print[^}]*\{[\s\S]*?nav, aside, header \{\s*display: none !important;/);
});
