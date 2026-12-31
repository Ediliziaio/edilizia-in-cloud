import { describe, expect, it } from "vitest";
import { leggiSpesaGoogle, periodoGoogleValido } from "../../../supabase/functions/_shared/googleAdsSpesa";

const da = "2026-01-01", a = "2026-01-30";
const campagna = { customer: { currencyCode: "EUR" }, campaign: { id: "77", name: "Bagni" } };
const giorno = { campaign: { id: "77" }, segments: { date: da }, metrics: { costMicros: "10000000" } };

describe("Lettura Google in unità native", () => {
  it("include la spesa storica anche di campagne rimosse e legge tutti i blocchi", async () => {
    const dati = await leggiSpesaGoogle("1", da, a, "EUR", async query => {
      expect(query).toContain("'REMOVED'");
      return query.includes("segments.date")
        ? [{ results: [giorno] }, { results: [{ ...giorno, segments: { date: a } }] }]
        : [{ results: [campagna] }];
    });
    expect(dati.giorni).toEqual([{ giorno: da, codice: "77", micros: 10000000 }, { giorno: a, codice: "77", micros: 10000000 }]);
  });
  it("non trasforma dati duplicati o incompleti in una spesa attendibile", async () => {
    for (const results of [[giorno, giorno], [{ ...giorno, metrics: {} }], [{ ...giorno, campaign: { id: "88" } }]]) {
      await expect(leggiSpesaGoogle("1", da, a, "EUR", async query =>
        [{ results: query.includes("segments.date") ? results : [campagna] }])).rejects.toThrow();
    }
  });
  it("rifiuta date impossibili e intervalli invertiti", () => {
    expect(periodoGoogleValido(a, da)).toBe(false);
    expect(periodoGoogleValido(da, "2026-02-29")).toBe(false);
    expect(periodoGoogleValido(da, "2026-02-28")).toBe(true);
  });
});
