import { describe, expect, it } from "vitest";
import { oreInUnitaVoce } from "@/lib/rendiconti/rendicontiGiornalieri";

describe("ore nell'unità della voce", () => {
  it.each(["h", "H", "h.", "ore", "ora"])("«%s» è un'unità a ore: le ore passano intere", (u) => {
    expect(oreInUnitaVoce(8, u)).toMatchObject({ quantita: 8, avviso: null });
  });
  it("«gg» vale come la giornata", () => {
    expect(oreInUnitaVoce(8, "gg").quantita).toBe(1);
    expect(oreInUnitaVoce(4, "gg").quantita).toBe(0.5);
  });
  it("un'unità che non è di tempo resta da controllare", () => {
    expect(oreInUnitaVoce(8, "mc").avviso).toMatch(/non si convertono/);
  });
});
