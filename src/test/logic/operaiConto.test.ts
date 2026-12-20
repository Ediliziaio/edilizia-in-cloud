import { describe, it, expect } from "vitest";
import { verificaPersonale, operaiConto, mesiPaga } from "@/lib/orders/operaiConto";
const interno = {
  id: "a",
  source: "employee" as const,
  employee_id: "p",
  executor_label: "Persona",
  phase_id: "1",
  hours: 120,
  planned_hours: 116,
  cost_consuntivo: 3360,
  cost_preventivo: 3248,
};
const fase = { id: "1", position: 1, name: "Allestimento", start_date: "2026-04-01", end_date: "2026-04-14" };
describe("Manodopera del conto economico", () => {
  it("quadra CE33 con le sole ore interne anche in presenza di ditte", () => {
    const d = operaiConto(
      [
        interno,
        { ...interno, id: "b", source: "team", cost_consuntivo: 22600 },
        { ...interno, id: "c", hours: 160, planned_hours: 156, cost_consuntivo: 4000 },
        { ...interno, id: "d", hours: 140, planned_hours: 136, cost_consuntivo: 3360 },
      ],
      [fase],
      10720,
      0,
    );
    expect(d).toMatchObject({ piano: 408, ore: 420, delta: 12, costo: 10720, differenza: 0 });
    expect(d.righe.map((r) => r.media)).toEqual([28, 25, 24]);
  });
  it("conserva gli impieghi della stessa persona su fasi diverse e segnala gli importi non riconciliati", () => {
    const d = operaiConto(
      [interno, { ...interno, id: "c", phase_id: null, hours: null, planned_hours: null, cost_consuntivo: 0 }],
      [fase],
      3480.51,
      120.5,
    );
    expect(d.righe.map((r) => r.fase)).toEqual(["Allestimento", "Senza fase"]);
    expect(d).toMatchObject({ ore: null, piano: null, delta: null, costo: 3360, differenza: 0.01 });
  });
  it("non inventa una tariffa per le ore senza costo", () => {
    expect(operaiConto([{ ...interno, cost_consuntivo: 0 }], [], 0, 0).righe[0]).toMatchObject({
      daVerificare: true,
      media: null,
    });
  });
  it("distingue gli stati mensili e tiene la data solo per i pagamenti, anche a cavallo di due anni", () => {
    const paghe = mesiPaga("2026-12-01", "2027-03-01", [
      { anno: 2026, mese: 12, stato: "pagato", data_pagamento: "2027-01-03" },
      { anno: 2027, mese: 1, stato: "emesso", data_pagamento: "2027-02-01" },
      { anno: 2027, mese: 2, stato: "bozza", data_pagamento: null },
    ]);
    expect(paghe.map((m) => m.stato)).toEqual(["Pagato", "Emesso", "Bozza", "Non disponibile"]);
    expect(paghe[0]).toMatchObject({ periodo: "12/2026", data: "03/01/2027" });
    expect(paghe.slice(1).every((m) => !m.data)).toBe(true);
    expect(mesiPaga("2026-06-01", "2026-04-01", [])).toEqual([]);
  });
});

it("segnala sovrapposizioni di costo senza fondere rimborsi o altre fasi", () => {
  const q = { id: "a", conto: "Stipendi", fase: "1", mese: "2026-04", importo: 3360 };
  const esiti = verificaPersonale(
    [interno, { ...interno, id: "b", source: "team", phase_id: "2" }],
    [fase],
    [q, { ...q, importo: 500 }, { ...q, importo: -3360 }, { ...q, fase: "2" }, { ...q, fase: null }],
  );
  expect(esiti.map((x) => x.verifica)).toEqual([true, true, false, false, true]);
  expect(esiti[0].esito).toBe("Stesso importo delle ore");
  expect(esiti[2].esito).toBe("Rettifica");
  expect(esiti.map((x) => x.importo)).toEqual([3360, 500, -3360, 3360, 3360]);
});
