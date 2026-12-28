import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { perInputDataOra } from "@/lib/admin/dataOraLocale";

const prima = process.env.TZ;
beforeAll(() => { process.env.TZ = "Europe/Rome"; });
afterAll(() => { process.env.TZ = prima; });

describe("la scadenza del QR si rilegge com'è stata scritta", () => {
  it.each([
    ["ora solare", "2027-01-15T18:00", "2027-01-15T17:00:00.000Z"],
    ["ora legale", "2027-07-15T18:00", "2027-07-15T16:00:00.000Z"],
  ])("%s: tre salvataggi non la spostano", (_nome, scritta, salvata) => {
    let campo = scritta;
    for (let giro = 0; giro < 3; giro += 1) {
      const nelDatabase = new Date(campo).toISOString();
      expect(nelDatabase).toBe(salvata);
      campo = perInputDataOra(nelDatabase.replace(".000Z", "+00:00"));
      expect(campo).toBe(scritta);
    }
  });

  it("la pagina dei QR la riempie così, senza tagliare l'ora universale", () => {
    const pagina = readFileSync("src/pages/azienda/settings/SettingsQrCodici.tsx", "utf8");
    expect(pagina).toContain("expires_at: perInputDataOra(qr.expires_at)");
  });
});
