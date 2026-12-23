import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { miniaturaArea, miniaturaIntervento } from "@/lib/moduli-vendita/miniature";

describe("miniature locali del popup", () => {
  for (const area of SALES_AREAS) for (const item of area.interventions) {
    it(`${area.id}/${item.id}: WebP presente e leggero`, () => {
      const file = path.join("public", miniaturaIntervento(area.id, item.id));
      expect(statSync(file).size).toBeLessThan(90_000);
      expect(readFileSync(file).subarray(8, 12).toString()).toBe("WEBP");
    });
  }
  it.each(SALES_AREAS)("$id: anche la foto dell'area c'è ed è leggera", (area) => {
    expect(statSync(path.join("public", miniaturaArea(area))).size).toBeLessThan(90_000);
  });
});
