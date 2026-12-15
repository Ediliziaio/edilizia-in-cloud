/** Piano campo completo 3.1 (26/11/2026): cosa manca alla ditta per entrare in cantiere. */
import { describe, expect, it } from "vitest";
import { statoDocumentiDitta } from "@/lib/campo/documentiDitta";

describe("documenti della ditta per entrare in cantiere", () => {
  it("dice cosa manca, cosa è scaduto e cosa scade entro 30 giorni", () => {
    const stati = statoDocumentiDitta([
      { tipo: "durc", data_scadenza: "2026-12-10" },
      { tipo: "visura", data_scadenza: null },
      { tipo: "polizza_rc", data_scadenza: "2026-11-01" },
    ], "2026-11-26");
    expect(Object.fromEntries(stati.map(s => [s.tipo, s.stato]))).toEqual({
      durc: "in_scadenza", visura: "ok", patente_crediti: "manca", polizza_rc: "scaduto",
    });
  });
  it("di due documenti dello stesso tipo conta quello che scade più tardi", () => {
    const [durc] = statoDocumentiDitta([
      { tipo: "durc", data_scadenza: "2026-10-01" }, { tipo: "durc", data_scadenza: "2027-03-01" },
    ], "2026-11-26");
    expect(durc.stato).toBe("ok");
  });
});

it("distingue il DURC presente senza data dal documento verificabile",()=>{
  expect(statoDocumentiDitta([{tipo:"durc",data_scadenza:null}],"2026-12-15")[0].stato).toBe("senza_data");
});

import { inviaDocumentoDitta } from "@/lib/campo/documentiDitta";

it.each([true, false])("ricontrolla la consegna dopo una risposta persa, registrato %s", async (presente) => {
  const stato = { avviato: false, caricato: false };
  let file = 0, insert = 0;
  const azioni = {
    registrato: async () => presente,
    carica: async () => { file++; },
    registra: async () => { if (++insert === 1) throw Error("connessione"); },
  };
  await expect(inviaDocumentoDitta(stato, azioni)).rejects.toThrow("connessione");
  await inviaDocumentoDitta(stato, azioni);
  expect(file).toBe(1);
  expect(insert).toBe(presente ? 1 : 2);
});

it("accetta il file già trasferito solo quando si riprende lo stesso tentativo", async () => {
  const stato = { avviato: false, caricato: false };
  let insert = 0;
  const azioni = {
    registrato: async () => false,
    carica: async () => { throw { error: "Duplicate" }; },
    registra: async () => { insert++; },
  };
  await expect(inviaDocumentoDitta(stato, azioni)).rejects.toMatchObject({ error: "Duplicate" });
  expect(insert).toBe(0);
  await inviaDocumentoDitta(stato, azioni);
  expect(insert).toBe(1);
});
