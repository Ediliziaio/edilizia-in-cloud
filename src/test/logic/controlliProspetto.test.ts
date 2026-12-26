import { righeExport } from "@/lib/orders/analisiPrevisione";
import { expect, it } from "vitest";
import { Workbook } from "exceljs";
import { libroPrevisione } from "@/lib/orders/libroPrevisione";
import {
  controlliProspetto,
  impattiMargine,
} from "@/lib/orders/controlliProspetto";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";
import { prospettoDocumenti } from "@/lib/orders/prospettoDocumenti";

const caso = (i: number) =>
  previsioneAFinire({
    ricavi: {
      budget: 10000,
      maturati: i % 9 === 0 ? 0 : 9000 + i,
      finali: 11000,
    },
    struttura: { budget: 400, maturata: i % 4 ? 250 : null, futura: 100 },
    voci: [
      {
        key: "materiali",
        label: "Materiali",
        budget: 3400,
        maturato: (345678 + i) / 100,
        coperto: 250,
        libero: i % 7 ? 30 : null,
      },
      {
        key: "lavoro",
        label: "Operai",
        budget: 5000,
        maturato: 30 * i,
        coperto: 0,
        libero: 200,
      },
      {
        key: "noleggi",
        label: "Noleggi",
        budget: null,
        maturato: 50,
        coperto: 0,
        libero: 0,
      },
      {
        key: "resi",
        label: "Resi",
        budget: 0,
        maturato: -100,
        coperto: 0,
        libero: 0,
      },
    ],
  });
it.each(Array.from({ length: 262 }, (_, i) => i + 1))(
  "scenario sintetico %i · quadratura dei margini e degli impegni",
  (i) => {
    const p = caso(i);
    const costo = 345678 + i + 3000 * i + 5000 - 10000;
    const margine = (i % 9 === 0 ? 0 : 900000 + 100 * i) - costo;
    expect(p.costiDiretti.consuntivo).toBe(costo / 100);
    expect(p.margineDiretto.consuntivo).toBe(margine / 100);
    expect(p.margineDopoStruttura.consuntivo).toBe(
      i % 4 ? (margine - 25000) / 100 : null,
    );
    expect(p.margineDiretto.finale).toBe(
      i % 7 ? (1100000 - costo - 48000) / 100 : null,
    );
    expect(
      impattiMargine(p, "consuntivo").reduce((s, r) => s + r.cent, 0),
    ).toBe(margine - 160000);
  },
);
it("separa frazioni legittime e possibili duplicati senza eliminare importi", () => {
  const f: import("@/hooks/useDocumentiCostoCommessa").DocumentoCosto = { id: "f", numero: "FT1", data: null, quota: 100 };
  const r = {
    voce: "Materiali",
    soggetto: "Fornitore non indicato",
    documento: "FT1",
    fatture: [f, f],
    cent: 5000,
  };
  const m = new Map<string, string>();
  expect(controlliProspetto([r, r], m)).toEqual({
    fase: 2,
    fornitore: 2,
    eccessi: [],
  });
  expect(controlliProspetto([r, r, r], m).eccessi).toHaveLength(1);
  for (const modo of [
    "Documento",
    "Fornitore",
    "Mese",
    "Fase",
    "Conto",
  ] as const) {
    expect(
      prospettoDocumenti([r, r], modo, m).reduce(
        (s, v) => s + (v.cent ?? 0),
        0,
      ),
    ).toBe(10000);
  }
});
it("riapre Excel e verifica importi, stime mancanti e foglio scostamenti", async () => {
  const p = caso(7);
  const libro = libroPrevisione(p, ["Stima mancante"]);
  const letto = new Workbook();
  await letto.xlsx.load(await libro.xlsx.writeBuffer());
  expect(letto.worksheets[0].getCell("C7").value).toBe(
    p.costiDiretti.consuntivo,
  );
  expect(letto.worksheets[0].getCell("E7").value).toBeNull();
  expect(letto.worksheets[1].getCell("B2").value).toBe(
    impattiMargine(p, "consuntivo")[0].cent / 100,
  );
});
it("con la trattenuta bancaria l'Excel aggiunge la voce e il margine che resta, sotto tutto il resto", () => {
  const p = caso(7);
  const colonne = { budget: 10, consuntivo: 4, aFinire: 6, finale: 10, delta: 0 };
  const senza = righeExport(p, true), con = righeExport(p, true, { colonne, stimata: false, daVerificare: false });
  expect(con.slice(0, senza.length)).toEqual(senza);
  expect(con[senza.length].slice(0, 3)).toEqual(["Trattenuta bancaria · costo senza fattura", 10, 4]);
  expect(con[senza.length + 1][0]).toBe("Margine dopo trattenuta");
});
