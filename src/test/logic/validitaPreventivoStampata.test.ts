import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { datiGenerici } from "@/components/preventivi/pdf/adattatoreGenerico";

/**
 * «Offerta valida N giorni», sotto il totale del preventivo.
 *
 * Fino al 30/11/2026 quel numero era la distanza fra creazione e scadenza del preventivo, non
 * i giorni scelti: `expires_at` viene riscritto a ogni invio e a ogni rinnovo, e il documento
 * finiva per promettere al cliente una validità che nessuno aveva deciso — su 1.105 preventivi
 * in produzione, 192 ne stampavano una diversa da quella impostata, in media 428 giorni invece
 * di 30. Il preventivo firmato è il contratto: quel numero è un impegno.
 *
 * La differenza fra le due date resta solo per i preventivi vecchi, senza `validity_days`.
 */
const base = {
  quote: {
    id: "q1", company_id: "c1", quote_number: "OFF-2026-008", title: "Preventivo",
    client_name: "Lorenzo Bassi", subtotal: 100, total: 122, discount_amount: 0, discount_percent: 0,
    created_at: "2026-09-28T09:42:45.161Z",
  } as Record<string, unknown>,
  items: [{ id: "r1", name: "Voce", quantity: 1, unit_price: 100, line_total: 100, vat_rate: 22, unit_of_measure: "pz" }],
  company: { name: "Impresa", business_name: "Impresa S.r.l." },
  template: {} as Record<string, unknown> & { composed_terms?: Record<string, unknown> | null },
};
const giorni = (quote: Record<string, unknown>) =>
  datiGenerici({ ...base, quote: { ...base.quote, ...quote } }).modello.giorniValidita;

describe("I giorni di validità stampati sul preventivo", () => {
  it("sono quelli scelti sul preventivo, non la distanza fra creazione e scadenza", () => {
    // Il caso vero: creato il 28/09, scadenza spostata al 23/12 da un salvataggio successivo.
    // Prima qui uscivano 86 giorni.
    expect(giorni({ validity_days: 30, expires_at: "2026-12-23T13:29:46.433Z" })).toBe(30);
  });

  it("non cambiano quando la scadenza viene rinnovata", () => {
    const primo = giorni({ validity_days: 30, expires_at: "2026-10-28T09:42:45.161Z" });
    const dopoIlRinnovo = giorni({ validity_days: 30, expires_at: "2027-10-28T09:42:45.161Z" });
    expect(dopoIlRinnovo).toBe(primo);
  });

  it("per un preventivo vecchio, senza i giorni scelti, restano la differenza fra le due date", () => {
    expect(giorni({ validity_days: null, expires_at: "2026-10-28T09:42:45.161Z" })).toBe(30);
    expect(giorni({ validity_days: 0, expires_at: "2026-12-23T13:29:46.433Z" })).toBe(86);
  });

  it("senza scadenza e senza giorni scelti non si stampa nulla", () => {
    expect(giorni({ validity_days: null, expires_at: null })).toBeNull();
  });
});

describe("Il bundle del renderer porta la correzione fino al server", () => {
  it("preventivoRenderer.mjs legge validity_days", () => {
    // Il bundle è precompilato (`npm run build:preventivi`): senza rigenerarlo, la correzione
    // vale nel browser e non nel PDF che parte al cliente da generate-quote-pdf.
    const bundle = readFileSync(
      resolve(process.cwd(), "supabase/functions/_shared/preventivoRenderer.mjs"), "utf8",
    );
    expect(bundle).toContain("validity_days");
  });
});
