import { expect, it } from "vitest";
import { verificaLettura, riferimentiVerificati } from "../../../supabase/functions/_shared/outreach-dispatch-logic";

it("distingue lista vuota, dati mancanti ed errore con risultati parziali", () => {
  expect(() => verificaLettura({ error: null, data: [] }, "domini")).not.toThrow();
  expect(() => verificaLettura({ error: null, data: null }, "domini")).toThrow("domini");
  expect(() => verificaLettura({ error: {}, data: [] }, "indirizzi")).toThrow("indirizzi");
});

it("rinvia solo le righe con riferimenti non verificabili", () => {
  const riga = { contact_id: "c", enrollment_id: "i", brand_id: "b" };
  const verifica = (q: Partial<typeof riga>) => riferimentiVerificati(q,
    new Map([["c", {}]]), new Map([["i", { sequence_id: "s" }], ["orfana", { sequence_id: "x" }]]),
    new Map([["s", "active"]]), new Map([["b", {}]]));
  expect(verifica(riga)).toBe(true);
  expect(verifica({})).toBe(true);
  for (const campo of Object.keys(riga)) expect(verifica({ ...riga, [campo]: "x" })).toBe(false);
  expect(verifica({ ...riga, enrollment_id: "orfana" })).toBe(false);
});
