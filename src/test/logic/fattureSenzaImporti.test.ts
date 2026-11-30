import { describe, expect, it } from "vitest";
import { elencoSenzaImporti, totaleSenzaImporti, type DocumentoSenzaImporti } from "@/lib/contabilita/controlloIva";
import { htmlFattureSenzaImporti } from "@/components/contabilita/FattureSenzaImporti";

/**
 * Edilizia Scavolo, import di novembre: gennaio–luglio con il solo totale del documento.
 * L'elenco deve dire quali sono, non solo quante.
 */
const documenti: DocumentoSenzaImporti[] = [
  { data: "2026-02-28", lato: "ricevute", numero: "172", controparte: "FORNITORE UNO SRL", totale: 1241.58 },
  { data: "2026-01-31", lato: "ricevute", numero: "2026-FT1-0000120", controparte: "FORNITORE DUE SPA", totale: 98308.21 },
  { data: "2026-01-07", lato: "emesse", numero: "1", controparte: "COMMITTENTE SRL", totale: 1220 },
  { data: "2026-01-31", lato: "emesse", numero: "5", controparte: null, totale: null },
];

describe("fatture col solo totale", () => {
  it("ordina per data, poi per lato e numero", () => {
    expect(elencoSenzaImporti(documenti).map((r) => `${r.data}:${r.lato}:${r.numero}`)).toEqual([
      "2026-01-07:emesse:1",
      "2026-01-31:emesse:5",
      "2026-01-31:ricevute:2026-FT1-0000120",
      "2026-02-28:ricevute:172",
    ]);
  });

  it("somma i totali dei due lati, saltando quelli che non ci sono", () => {
    expect(totaleSenzaImporti(documenti)).toEqual({ emesse: 1220, ricevute: 99549.79 });
  });

  it("stampa numero, controparte, totale e i mesi nel titolo", () => {
    const html = htmlFattureSenzaImporti({ azienda: { ragione_sociale: "EDILIZIA SCAVOLO & C. SRL" }, anno: 2026, righe: documenti });
    expect(html).toContain("Fatture col solo totale, senza IVA");
    expect(html).toContain("gennaio–febbraio");
    expect(html).toContain("2026-FT1-0000120");
    expect(html).toContain("FORNITORE DUE SPA");
    expect(html).toContain("07/01/2026");
    expect(html).toContain("Emessa");
    expect(html).toContain("Ricevuta");
  });
});
