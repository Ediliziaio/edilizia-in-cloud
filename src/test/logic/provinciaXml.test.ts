import { expect, it } from "vitest";
import { controlliFatturaSdi } from "../../../supabase/functions/_shared/controlliFatturaSdi";

function verifica(provincia: string, paese = "IT", tipo = "fattura") {
  return controlliFatturaSdi({ tipo, cliente_snapshot: {
    indirizzo_comune: "Milano", indirizzo_nazione: paese, indirizzo_provincia: provincia,
  }}).find(p => p.field === "cliente_snapshot.indirizzo_provincia");
}
it("segnala la provincia omessa o non rappresentabile nell'XML italiano", () => {
  for (const p of ["", " ", "Milano", "M1"]) expect(verifica(p)?.severity).toBe("warning");
  expect(verifica(" mi ")).toBeUndefined();
});
it("esclude sedi estere e integrazioni estere", () => {
  expect(verifica("", "FR")).toBeUndefined();
  expect(verifica("", "", "integrazione_beni_ue")).toBeUndefined();
});

it("controlla le rate sul netto senza sostituire il lordo o alterare gli importi", () => {
  const blocca = (netto: number, ...rate: number[]) => controlliFatturaSdi({
    totale_documento: 122, totale_da_pagare: netto,
    scadenze_pagamento: rate.map(importo => ({ importo })),
  }).some(p => p.field === "scadenze_pagamento" && p.severity === "error");
  expect(blocca(100, 0)).toBe(true);
  expect(blocca(100, 100, 0)).toBe(true);
  expect(blocca(100, 99.99)).toBe(true);
  expect(blocca(100, 30, 70)).toBe(false);
  expect(blocca(0, 0)).toBe(false);
});
