/**
 * Il documento delle distinte (07/12/2026): quello che un terzo riceve.
 *
 * Si legge l'albero del documento, non il PDF reso: react-pdf sotto jsdom
 * impiega secondi e non aggiunge niente a quello che qui conta — che nel foglio
 * ci siano la testata societaria, il piè, gli insoluti prima di tutto e, sotto
 * ogni distinta, i suoi effetti col totale.
 *
 * I numeri sono quelli veri di Impresa Vulcano del 07/12/2026.
 */
import { describe, expect, it } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { RegistroDistintePDF, type DatiRegistroPdf } from "@/components/tesoreria/RegistroDistintePDF";
import { PiedeDocumento, TestataDocumento } from "@/components/documenti/stileDocumentoPdf";
import type { ExportPeriodo, RigaInsoluto } from "@/lib/finance/registroDistinte";

const VULCANO = "7c87c209-7868-42d0-ad98-6c95ac6de196";

function testo(v: unknown): string {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(testo).join(" ");
  if (isValidElement<Record<string, unknown>>(v)) {
    const p = v.props;
    return [p.ragioneSociale, p.titolo, p.sotto, p.stato, p.testo, p.righe, p.riferimento, p.children].map(testo).join(" ");
  }
  return "";
}
const leggi = (doc: unknown) => testo(doc).replace(/\s+/g, " ");

function trova(v: unknown, tipo: unknown): boolean {
  if (Array.isArray(v)) return v.some((x) => trova(x, tipo));
  if (isValidElement<{ children?: ReactNode }>(v)) return v.type === tipo || trova(v.props.children, tipo);
  return false;
}

const esportato: ExportPeriodo = {
  permesso: true,
  distinte: [
    { movimento_id: "d-3011", data: "2026-11-30", strumento: "riba", importo_banca: 45774.09, causale: "RITIRO EFFETTI" },
    { movimento_id: "m-0709", data: "2026-09-07", strumento: "riba", importo_banca: 14623.73, causale: "RITIRO EFFETTI CAME" },
  ],
  righe: [
    {
      data_distinta: "2026-11-30", strumento: "riba", movimento_id: "d-3011", importo_distinta: 45774.09,
      fornitore: "CANDIANI SRL", numero_fattura: "838", data_fattura: "2026-06-26", numero_rata: 2,
      scadenza: "2026-11-30", importo: 10580, commessa: "25000063-TIEPOLO", iban: null,
    },
    {
      data_distinta: "2026-11-30", strumento: "riba", movimento_id: "d-3011", importo_distinta: 45774.09,
      fornitore: "AVI MEDICINA DEL LAVORO SRL 750", numero_fattura: "948", data_fattura: "2026-10-02", numero_rata: 1,
      scadenza: "2026-11-30", importo: 326.7, commessa: null, iban: null,
    },
  ],
};

const insoluti: RigaInsoluto[] = [
  {
    movimento_id: "i1", data: "2026-12-01", importo: 8326.5, commissione: false,
    causale: "Insoluti ri.ba. 30/11/26", distinta_movimento: "d-3011", distinta_data: "2026-11-30",
    distinta_strumento: "riba", distinte_quel_giorno: 5,
  },
  {
    movimento_id: "i2", data: "2026-12-01", importo: 8.4, commissione: true,
    causale: "Comm.su insoluti ri.ba 30/11/26", distinta_movimento: "d-3011", distinta_data: "2026-11-30",
    distinta_strumento: "riba", distinte_quel_giorno: 5,
  },
];

const dati = (p: Partial<DatiRegistroPdf> = {}): DatiRegistroPdf => ({
  azienda: "IMPRESA VULCANO SRL", companyId: VULCANO,
  dal: "2026-09-01", al: "2026-12-31", periodo: "Ultimi 3 mesi",
  esportato, insoluti, ...p,
});

describe("il documento delle distinte da dare a un terzo", () => {
  it("porta la testata societaria e il piè: è un documento, non un foglio di calcolo", () => {
    const doc = RegistroDistintePDF({ dati: dati() });
    expect(trova(doc, TestataDocumento)).toBe(true);
    expect(trova(doc, PiedeDocumento)).toBe(true);
    const t = leggi(doc);
    expect(t).toContain("IMPRESA VULCANO SRL");
    expect(t).toContain("Distinte Ri.Ba. e RID");
    expect(t).toContain("dal 01/09/2026 al 31/12/2026");
    expect(t).toContain("2 distinte · 2 effetti");
  });

  it("i tre numeri in testa sono quelli della pagina", () => {
    const t = leggi(RegistroDistintePDF({ dati: dati() }));
    expect(t).toContain("Addebitato dalla banca");
    expect(t).toContain("60.397,82 €");          // 45.774,09 + 14.623,73
    expect(t).toContain("Nelle nostre Ri.Ba.");
    expect(t).toContain("10.906,70 €");          // 10.580 + 326,70
    expect(t).toContain("Differenza");
    expect(t).toContain("-49.491,12 €");
  });

  it("gli insoluti stanno in cima, col capitale separato dalle spese", () => {
    const t = leggi(RegistroDistintePDF({ dati: dati() }));
    expect(t).toContain("Tornate indietro (insoluti)");
    // 8.326,50 € di capitale, e gli 8,40 € NON ci sono dentro.
    expect(t).toContain("8.326,50 € · 8,40 € di spese bancarie");
    expect(t).toContain("dalla distinta Ri.Ba. del 30/11/2026");
  });

  it("senza insoluti il riquadro non compare, invece di dire «0,00 €»", () => {
    const t = leggi(RegistroDistintePDF({ dati: dati({ insoluti: [] }) }));
    expect(t).not.toContain("Tornate indietro");
  });

  it("ogni distinta ha i suoi effetti e chiude col proprio totale", () => {
    const t = leggi(RegistroDistintePDF({ dati: dati() }));
    expect(t).toContain("Ri.Ba. del 30/11/2026 · 2 effetti");
    expect(t).toContain("CANDIANI SRL");
    expect(t).toContain("838 (r. 2)");
    expect(t).toContain("25000063-TIEPOLO");
    expect(t).toContain("Totale degli effetti 10.906,70 €");
  });

  it("una distinta a cui non corrisponde niente lo dice, e non resta una riga vuota", () => {
    const t = leggi(RegistroDistintePDF({ dati: dati() }));
    expect(t).toContain("Ri.Ba. del 07/09/2026 · 0 effetti");
    expect(t).toContain("Nessuna nostra Ri.Ba. corrisponde a questo addebito.");
  });

  it("un periodo senza niente non stampa una tabella vuota", () => {
    const vuoto = dati({ esportato: { permesso: true, distinte: [], righe: [] }, insoluti: [] });
    expect(leggi(RegistroDistintePDF({ dati: vuoto }))).toContain("Nessuna distinta ritirata in questo periodo.");
  });

  it("scrive la regola dei sette giorni: chi legge deve sapere perché una rata sta lì", () => {
    expect(leggi(RegistroDistintePDF({ dati: dati() })))
      .toContain("appartiene alla distinta che la ritira entro sette giorni");
  });
});
