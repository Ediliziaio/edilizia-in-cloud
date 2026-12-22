import { expect, it } from "vitest";
import { CONTRATTO_VUOTO, contrattoPerDb, erroriContratto, leggiContratto } from "@/lib/orders/generali/contratto";

it("conserva i codici dell'accordo e distingue il pregresso esterno dal SAL", () => {
  const campi = {
    accordoUnitario: true, codiceOre: "MO.LIV3", codiceMezzo: "NC.10.050.0010.b",
    codiceAttrezzatura: "AP.02", pregressoEsterno: 67811.21,
  };
  expect(leggiContratto(contrattoPerDb({ ...CONTRATTO_VUOTO, ...campi }))).toMatchObject(campi);
  expect(erroriContratto({ ...CONTRATTO_VUOTO, pregressoEsterno: -1 }).pregressoEsterno).toBeTruthy();
});

it("mantiene il calcolo ordinario per i contratti esistenti", () => {
  expect(leggiContratto({ coefficiente_prezzi: 1 })).toMatchObject({ accordoUnitario: false, pregressoEsterno: 0 });
});
