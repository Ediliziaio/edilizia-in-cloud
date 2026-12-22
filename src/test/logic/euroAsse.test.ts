import { describe, expect, it } from "vitest";
import { euroAsse } from "@/components/charts/grafici/comune";

describe("etichette degli assi in euro", () => {
  it("due tacche diverse hanno etichette diverse", () => {
    expect([0, 600, 1200, 1800, 2400].map(euroAsse)).toEqual(["0 €", "600 €", "1,2k €", "1,8k €", "2,4k €"]);
    expect([0, 12_500, 25_000, 37_500, 50_000].map(euroAsse)).toEqual(["0 €", "12,5k €", "25k €", "37,5k €", "50k €"]);
  });
  it("dai centomila in su, e con le migliaia tonde, resta com'era", () => {
    expect([99_960, 141_718, 1_200_000, -200_000, -2_500].map(euroAsse)).toEqual(["100k €", "142k €", "1,2M €", "-200k €", "-2,5k €"]);
  });
});
