import { describe, expect, it } from "vitest";
import { pagamentoCosto } from "@/lib/orders/generali/pagamentoCosto";

const base = { amount: 4300, is_paid: false, paid_date: null as string | null, due_date: "9999-12-31", documento_data: null as string | null };
const fattura = { data_fattura: "2026-11-09", numero_fattura: "FPR 521/26", totale_documento: 5246, iva_totale: 946, netto_a_pagare: 5246 };

describe("pagato e residuo di un costo (Via Callimaco 28)", () => {
  it("la data viene dalla fattura collegata, il residuo dal netto a pagare con l'IVA", () => {
    const p = pagamentoCosto({ ...base, fattura, rate: [{ importo: 5246, stato: "da_pagare", pagata_il: null, scadenza: "2026-11-09" }] }, "2026-12-07");
    expect(p).toMatchObject({ dataFattura: "2026-11-09", totale: 5246, pagato: 0, residuo: 5246, stato: "scaduto", scadenza: "2026-11-09" });
  });

  it("rate pagate in parte: pagato, residuo e la prossima scadenza", () => {
    const p = pagamentoCosto({ ...base, fattura, rate: [
      { importo: 2000, stato: "pagata", pagata_il: "2026-11-20", scadenza: "2026-11-15" },
      { importo: 3246, stato: "da_pagare", pagata_il: null, scadenza: "2027-01-15" },
      { importo: 999, stato: "stornata", pagata_il: null, scadenza: null },
    ] }, "2026-12-07");
    expect(p).toMatchObject({ pagato: 2000, residuo: 3246, stato: "parziale", scadenza: "2027-01-15", pagatoIl: "2026-11-20" });
  });

  it("segnato pagato sul costo: niente residuo, anche senza rate", () => {
    const p = pagamentoCosto({ ...base, is_paid: true, paid_date: "2026-11-17" }, "2026-12-07");
    expect(p).toMatchObject({ pagato: 4300, residuo: 0, stato: "pagato", pagatoIl: "2026-11-17" });
  });

  it("senza fattura né scadenza: da pagare, e il 9999 non è una data", () => {
    const p = pagamentoCosto(base, "2026-12-07");
    expect(p).toMatchObject({ dataFattura: null, totale: 4300, residuo: 4300, stato: "da_pagare", scadenza: null });
  });
});
