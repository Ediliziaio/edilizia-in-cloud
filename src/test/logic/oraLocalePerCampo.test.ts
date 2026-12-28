import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oraLocalePerCampo } from "@/lib/oraLocalePerCampo";

// La scadenza di un QR non deve spostarsi a ogni salvataggio: campo -> database -> campo.
describe("oraLocalePerCampo", () => {
  const prima = process.env.TZ;
  beforeAll(() => { process.env.TZ = "Europe/Rome"; });
  afterAll(() => { process.env.TZ = prima; });

  it.each(["2027-01-15T18:00", "2027-07-15T18:00"])("riapre %s come era stata scritta", (scritta) => {
    expect(oraLocalePerCampo(new Date(scritta).toISOString())).toBe(scritta);
  });

  it("vuota o illeggibile: campo vuoto", () => {
    expect(oraLocalePerCampo(null)).toBe("");
    expect(oraLocalePerCampo("boh")).toBe("");
  });
});
