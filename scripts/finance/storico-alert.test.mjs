import { test } from "node:test";
import assert from "node:assert/strict";
import { confronto } from "./storico-alert.mjs";
const a = "00000000-0000-0000-0000-000000000001";
const b = "00000000-0000-0000-0000-000000000002";
const prima = { versione: 1, istante: "2026-03-01", aziende: [a,b], eventi: [[a,"quota",b],[a,"saldo",b]] };
const dopo = { ...prima, istante: "2026-03-02", eventi: [[b,"quota",b],[a,"saldo",b],[a,"saldo",b]] };
test("isola le aziende, distingue le cause e non duplica gli eventi", () => {
  const esito = confronto(prima,dopo);
  assert.deepEqual(esito.map(e => e.stato).sort(), ["non più rilevato","nuovo","persistente"]);
  assert.ok(!JSON.stringify(esito).includes(a));
});
test("rifiuta fotografie parziali, invertite o prive di chiave", () => {
  assert.throws(() => confronto(dopo,prima));
  assert.throws(() => confronto(prima,{...dopo, aziende:[a],eventi:[]}));
  assert.throws(() => confronto(prima,{...dopo,eventi:[[a,"quota",null]]}));
});
