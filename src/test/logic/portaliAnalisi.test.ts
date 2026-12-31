import { describe, it, expect } from "vitest";
import { importo, controlloStudio, simulazioneCassa, economia, indiceAttenzione } from "@/lib/portali/analisi";
import { noteGrafico } from "@/lib/portali/lettura";
import type { RigaPercorso } from "@/lib/agenzia/kpi";
import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";

describe("Letture per i portali", () => {
  it("distingue importi ignoti, zero e formato italiano", () => {
    expect(["", "0", "12,50", "1.000", "3e2", "-5.50", "1,5,4"].map(importo)).toEqual([
      null,
      0,
      12.5,
      null,
      null,
      -5.5,
      null,
    ]);
  });
  it("rinvia gli incassi di un intervallo senza duplicarli", () => {
    const v = [
      { entrate: 300, uscite: 400 },
      { entrate: 200, uscite: 100 },
      { entrate: 500, uscite: 0 },
    ];
    expect(simulazioneCassa(200, v, true).map((x) => x.cassa)).toEqual([-200, 0, 200]);
    expect(simulazioneCassa(200, v, false).map((x) => x.cassa)).toEqual([100, 200, 700]);
  });
  it("usa ordini e spesa per la simulazione e rispetta la mancata condivisione", () => {
    const r = { spesa: 3000, valore_ordini: 175000 } as RigaPercorso;
    expect(economia(r, 20, 7, 7)).toMatchObject({ netto: 32000, cantiere: 428.57, pareggio: 1.71 });
    expect(economia({ ...r, valore_ordini: null }, 20, 0, null)).toMatchObject({
      netto: null,
      cantiere: null,
      preventivo: null,
      pareggio: null,
    });
    expect(economia({ ...r, spesa: null }, 20, 7, 7).netto).toBeNull();
  });
  it("non trasforma dati incompleti in controlli superati", () => {
    expect(controlloStudio({} as RigaQuadroStudio)).toBeNull();
    expect(
      controlloStudio({
        scartate: 1,
        bozze: 0,
        possibili_doppioni: 0,
        da_contabilizzare: 2,
        incassi_scaduti: 0,
        pagamenti_scaduti: 0,
      } as RigaQuadroStudio)?.problemi,
    ).toHaveLength(2);
    expect(indiceAttenzione([{ grave: true }, { grave: false }])).toBe(60);
    expect(indiceAttenzione(Array(4).fill({ grave: true }))).toBe(0);
  });
  it("recupera più note dello stesso giorno senza perdere il testo libero", () => {
    const m = noteGrafico("Sintesi\n[03/12/2026] Primo\n[03/12/2026] Secondo\nTesto");
    expect([...m]).toEqual([["2026-12-03", ["Primo", "Secondo"]]]);
  });
});
