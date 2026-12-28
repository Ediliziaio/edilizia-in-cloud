import { describe, expect, it } from "vitest";
import { colonneEstratto, importoEstratto, possibiliDoppioni } from "@/lib/finance/letturaEstratto";
import { residuoScaduto } from "@/lib/fatturazione/incassi";
import { costruisciRegistro } from "@/lib/contabilita/registroPrimaNota";
import { incassiConFatture } from "@/lib/orders/incassiConFatture";

describe("estratto conto", () => {
  it("«1.234» è milleduecento in un CSV, uno virgola due in Excel", () => {
    expect(importoEstratto("1.234", true)).toBe(1234);
    expect(importoEstratto("1.234")).toBe(1.234);
    expect([importoEstratto("1.234,56"), importoEstratto("1,234.56"), importoEstratto("-12,5 €")]).toEqual([1234.56, 1234.56, -12.5]);
    expect(importoEstratto("abc")).toBeNaN();
  });
  it("le date e il saldo non sono importi", () => {
    expect(colonneEstratto(["Data accredito", "Causale", "Avere", "Dare", "Saldo"])).toEqual({
      colonne: { date: "Data accredito", desc: "Causale", amount: "__none__", entrate: "Avere", uscite: "Dare" }, modo: "split",
    });
  });
  it("un movimento presente copre una sola riga del file", () => {
    const riga = { booking_date: "2026-12-01", amount: 10 };
    expect(possibiliDoppioni([riga, riga], [riga])).toBe(1);
  });
});

describe("scaduto del registro incassi", () => {
  const fattura = { totale_da_pagare: 300, importo_pagato: 50, data_scadenza: "2026-11-30", scadenze_pagamento: [
    { data_scadenza: "2026-11-30", importo: 100 }, { data_scadenza: "2026-12-31", importo: 200 },
  ] };
  it("con un piano a rate conta solo la parte scaduta", () => expect(residuoScaduto(fattura, "2026-12-28")).toBe(50));
  it("il giorno della scadenza non è ancora scaduto", () => {
    expect(residuoScaduto({ totale_da_pagare: 100, data_scadenza: "2026-12-28" }, "2026-12-28")).toBe(0);
    expect(residuoScaduto({ totale_da_pagare: 100, data_scadenza: "2026-12-27" }, "2026-12-28")).toBe(100);
  });
});

it("il registro di prima nota parte dal saldo di prima", () => {
  const r = costruisciRegistro([{ entry_date: "2026-12-01", direction: "uscita", amount: 40, description: "x", category: "y" } as never], 100);
  expect([r.saldoIniziale, r.saldoFinale]).toEqual([100, 60]);
});

it("split payment: l'IVA versata dal cliente allo Stato non resta da incassare", () => {
  const esito = incassiConFatture({ installments: [], totalAmount: 1000, vatRate: 22, totalePattuitoLordo: 1220 } as never, [
    { id: "f", numero: "1", data_emissione: "2026-12-01", stato: "pagata", tipo: "fattura_pa", totale_documento: 1220, totale_da_pagare: 1000, importo_pagato: 1000, importo_associato: null },
  ]);
  expect(esito).toMatchObject({ incassatoLordo: 1000, daIncassareLordo: 0 });
});
