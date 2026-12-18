import { describe, expect, it } from "vitest";
import { diametroBolla, raggruppa } from "@/lib/crm/mappaCrm";
import { nomeProvincia, PROVINCE, trovaProvincia } from "@/lib/crm/provinceItalia";
import { PROVINCE_CENTROIDS, REGION_CENTROIDS } from "@/lib/crm/provinceCentroids";

describe("Mappa CRM", () => {
  it("ogni provincia ha una posizione e una regione sulla mappa", () => {
    expect(Object.keys(PROVINCE).sort()).toEqual(Object.keys(PROVINCE_CENTROIDS).sort());
    for (const p of Object.values(PROVINCE)) expect(REGION_CENTROIDS[p.regione.toLowerCase()], p.regione).toBeDefined();
  });

  it("legge la provincia anche da testi scritti a mano", () => {
    expect(trovaProvincia("pn")?.nome).toBe("Pordenone");
    expect(trovaProvincia("Potenza")?.sigla).toBe("PZ");
    expect(trovaProvincia("OT")?.sigla).toBe("SS");
    expect(trovaProvincia(null, "Milan")?.sigla).toBe("MI");
    expect(trovaProvincia(null, "Scafati (SA)")?.sigla).toBe("SA");
    expect(trovaProvincia(null, "Rende cs")?.sigla).toBe("CS");
    expect(trovaProvincia(null, "New York")).toBeNull();
    expect(trovaProvincia(null, "Lol")).toBeNull();
    expect(trovaProvincia("DZ", null)).toBeNull();
    expect(nomeProvincia("MI")).toBe("Milano");
  });

  it("le bolle non si coprono e non si perde nessuno", () => {
    const punti = Array.from({ length: 400 }, (_, i) => ({ x: (i * 37) % 500, y: (i * 91) % 400, n: (i % 60) * 50 + 1 }));
    const gruppi = raggruppa(punti, 52);
    expect(gruppi.reduce((s, g) => s + g.n, 0)).toBe(punti.reduce((s, p) => s + p.n, 0));
    for (const a of gruppi) for (const b of gruppi) {
      if (a === b) continue;
      const distanza = Math.hypot(a.seme.x - b.seme.x, a.seme.y - b.seme.y);
      expect(distanza).toBeGreaterThanOrEqual((diametroBolla(a.n) + diametroBolla(b.n)) / 2);
    }
  });
});
