import { it, expect } from "vitest";
import { confrontoSal, simulaStruttura } from "@/lib/orders/consuntivoCommessa";
import { destinazioneCosto } from "@/lib/controlloGestione/strutturaCommessa";
import { totaliCommessaAppalto } from "@/lib/appalto/rendiconto";

it.each(["F24 contributi", "F 24 INPS", "Buste paga", "Paghe e contributi"])("esclude %s dalla struttura", category => {
  expect(destinazioneCosto({ category })).toBe("gia_contato");
});
it("separa la simulazione dagli ordini futuri e conserva le perdite", () => {
  const saldo = confrontoSal(2285805.86, 1804250.85 + 500, 500);
  expect(saldo?.margine).toBe(481555.01);
  expect(simulaStruttura(saldo!.margine, 1000, 2.5, 480000)).toEqual({ quota: 2500, residuo: -944.99 });
  expect(simulaStruttura(0, NaN, 1, 0)).toBeNull();
});
it("separa prezzo cliente e costo interno anche in presenza di bozze e storni di stato", () => {
  const r = { importo: 200, costo_interno: 120, margine: 80, extra_contratto: false, sal_stato: "fatturato" };
  expect(totaliCommessaAppalto(["bozza", "annullata", "in_sal"].map(stato => ({ ...r, stato })))).toMatchObject({
    fatturato: 200, rendicontato: 200, costo: 120, margine: 80,
  });
});
