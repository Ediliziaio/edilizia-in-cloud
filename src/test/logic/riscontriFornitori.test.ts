import { it, expect } from "vitest";
import {
  confrontaFornitori,
  type Debito,
  type Fonte,
} from "@/lib/finance/riscontriFornitori";
const d: Debito = {
  id: "a",
  nome: "Esempio SRL",
  numero: "2000003634",
  residuo: 90,
  rate: [40, 50],
  data: "2026-03-10",
};
const f: Fonte = {
  id: "b",
  tipo: "Ri.Ba.",
  nome: "Esempio S.r.l.",
  numero: "3634",
  testo: "riga 5",
  importo: 40,
};
const prove = (x: Partial<Fonte>) =>
  confrontaFornitori([d], [{ ...f, ...x }])[0].prove;
it("mostra quote e riferimenti abbreviati senza trasformarli in numeri esatti", () => {
  expect(prove({})[0].motivi).toEqual([
    "Numero abbreviato",
    "Importo di una rata",
  ]);
  expect(prove({ importo: 40.01 })).toHaveLength(0);
  expect(prove({ importo: -40 })).toHaveLength(0);
  expect(prove({ nome: "Beta" })).toHaveLength(0);
});
it("considera la proforma prima della fattura e segnala i movimenti usati", () => {
  const p = prove({
    tipo: "Prima nota",
    data: "2026-03-06",
    nome: "",
    testo: "Mexal · ESEMPIO SRL",
    vincolata: true,
  })[0];
  expect(p.motivi.join()).toMatch(/collegato.*Anticipo di 4/);
  expect(prove({ data: "2025-01-01" })).toHaveLength(0);
});
it("non duplica il residuo se banca e Mexal coincidono, segnala ambiguità", () => {
  const r = confrontaFornitori(
    [d, { ...d, id: "2" }],
    [f, { ...f, tipo: "Banca" }],
  );
  expect(r).toHaveLength(2);
  expect(r[0].prove[0].motivi.join()).toMatch(/candidate.*doppione/);
});
it("esclude saldi chiusi, partite IVA divergenti e note precedenti", () => {
  expect(confrontaFornitori([{ ...d, residuo: 0 }], [f])).toHaveLength(0);
  expect(
    confrontaFornitori([{ ...d, piva: "1" }], [{ ...f, piva: "2" }])[0].prove,
  ).toHaveLength(0);
  expect(prove({ tipo: "Nota di credito", data: "2026-03-01" })).toHaveLength(
    0,
  );
});

it("distingue due fatture con lo stesso importo e numero differente", () => {
  const a = { ...d, numero: "39/EL" },
    b = { ...d, id: "b", numero: "40/EL" };
  const r = confrontaFornitori([a, b], [{ ...f, numero: "39" }]);
  expect(r.map((x) => x.prove.length)).toEqual([1, 0]);
  expect(prove({ numero: "26" })).toHaveLength(0);
});

it("rileva una rata di luglio chiusa con data della seconda ancora aperta solo sulla stessa fattura", async () => {
  const { controllaRate } = await import("@/lib/finance/riscontriFornitori");
  const a = {
    fattura_ricevuta_id: "a",
    stato: "pagata",
    scadenza: "2026-07-31",
    pagata_il: "2026-09-10",
    importo: 5000,
  };
  const b = {
    ...a,
    stato: "da_pagare",
    scadenza: "2026-09-10",
    pagata_il: null as string | null,
  };
  expect(controllaRate([b, a]).get("a")).toContain("2026-07-31");
  expect(controllaRate([a, { ...b, fattura_ricevuta_id: "b" }]).size).toBe(0);
  expect(controllaRate([a, { ...b, importo: 5000.01 }]).size).toBe(0);
});
