import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * Dentro il foglio della previsione si aprono tabelle con la propria intestazione fissa (operai,
 * costi, fasi). Il foglio è un solo contesto di sovrapposizione: se la sua intestazione sta più in
 * basso delle altre, scorrendo la coprono (A19, commessa CE33 con il dettaglio operai aperto).
 */
it("l'intestazione del foglio sta sopra quelle dei dettagli aperti", () => {
  const css = readFileSync("src/components/orders/graficoRisultato.css", "utf8");
  const foglio = Number(css.match(/\.ce-foglio>table>thead \{[^}]*z-index:(\d+)/)?.[1]);
  const interni = ["OperaiConto", "CostiSostenuti", "DettagliOperativi", "ComposizioneConto", "LottiCommessa"]
    .flatMap((f) => [...readFileSync(`src/components/orders/${f}.tsx`, "utf8").matchAll(/className="([^"]*\bsticky\b[^"]*)"/g)])
    .map((m) => Number(m[1].match(/\bz-(\d+)\b/)?.[1] ?? 0));
  expect(interni.length).toBeGreaterThan(3);
  expect(foglio).toBeGreaterThan(Math.max(...interni));
});
