/** Il Registro incassi contava e proponeva note di credito, DDT, bozze e pro forma; e la fattura da DDT non si incassava (27/12/2026). */
import { describe, expect, it } from "vitest";
import { TIPI_PAGABILI, TIPI_STORNABILI, fattureDaIncassare } from "@/lib/fatturazione/fattureIncassabili";
import { residuoDaIncassare } from "@/lib/fatturazione/incassi";
import type { DocumentoFiscale } from "@/types/fatturazione";

const doc = (x: Partial<DocumentoFiscale>) => ({ id: "a", tipo: "fattura", stato: "emessa", totale_da_pagare: 1000, importo_pagato: 0, ...x }) as DocumentoFiscale;
const ids = (docs: DocumentoFiscale[]) => docs.map((d) => d.id);

describe("cosa si incassa", () => {
  it("restano solo le fatture vive con un residuo", () => {
    expect(ids(fattureDaIncassare([
      doc({ id: "fattura" }),
      doc({ id: "da-ddt", tipo: "fattura_riepilogativa" }),
      doc({ id: "in-parte", stato: "parzialmente_pagata", importo_pagato: 400 }),
      doc({ id: "nc", tipo: "nota_credito" }),
      doc({ id: "ddt", tipo: "ddt" }),
      doc({ id: "proforma", tipo: "proforma" }),
      doc({ id: "preventivo", tipo: "preventivo" }),
      doc({ id: "autofattura", tipo: "autofattura" }),
      doc({ id: "bozza", stato: "bozza" }),
      doc({ id: "stornata", stato: "stornata" }),
      doc({ id: "annullata", stato: "annullata" }),
      doc({ id: "saldata", stato: "emessa", importo_pagato: 1000 }),
    ]))).toEqual(["fattura", "da-ddt", "in-parte"]);
  });

  it("il residuo è al netto delle note di credito valide", () => {
    const nota = (x: Partial<DocumentoFiscale>) => doc({ id: "n", tipo: "nota_credito", documento_correlato_id: "a", totale_da_pagare: 300, ...x });
    const residuo = (note: DocumentoFiscale[]) => fattureDaIncassare([doc({})], note).map(residuoDaIncassare);
    expect(residuo([nota({})])).toEqual([700]);
    expect(residuo([nota({ stato: "bozza" }), nota({ stato: "annullata" }), nota({ sdi_stato: "NS" as never })])).toEqual([1000]);
    expect(residuo([nota({ totale_da_pagare: 1000 })])).toEqual([]);
  });

  it("la fattura da DDT si segna pagata e si storna", () => {
    expect(TIPI_PAGABILI).toContain("fattura_riepilogativa");
    expect(TIPI_STORNABILI).toContain("fattura_riepilogativa");
    expect(TIPI_PAGABILI).not.toContain("nota_credito");
  });
});
