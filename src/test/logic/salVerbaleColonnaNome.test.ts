import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Difetto 91: nel «Nuovo verbale» le colonne fisse non lasciavano spazio al nome della fase.
const css = readFileSync("src/components/orders/sal-draft-dialog.css", "utf8");
const num = (re: RegExp) => Number(css.match(re)?.[1]);
const col = (nome: string) => num(new RegExp(`\\.sal-draft-dialog \\.sal-col-${nome} \\{ width: (\\d+)px`));

describe("Verbale SAL: il nome della fase ha il suo spazio", () => {
  const fisse = col("quantity") + col("progress") + 2 * col("money") + col("action");
  it("almeno 200 punti, con e senza confronto", () => {
    expect(num(/\.sal-draft-dialog \.sal-phase-table \{ min-width: (\d+)px/) - fisse).toBeGreaterThanOrEqual(200);
    expect(num(/\.sal-draft-dialog \.sal-phase-table\[data-confronto="true"\] \{ min-width: (\d+)px/) - fisse - col("previous")).toBeGreaterThanOrEqual(200);
  });
  it("il pulsante delle voci non mangia lo spazio del nome: va sotto quando non ci sta", () => {
    expect(css).toMatch(/\.sal-phase-nome \{ display: flex; flex-wrap: wrap/);
    expect(css).toMatch(/\.sal-phase-nome > textarea \{ flex: 1 1 180px; min-width: 0; \}/);
    expect(css).not.toMatch(/sal-phase-description \{ padding-right/);
  });
});
