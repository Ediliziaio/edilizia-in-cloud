import { expect, it } from "vitest";
import { computoCambiatoDopoIlDocumento } from "@/lib/preventivi/computoAggiornato";

const doc = { status: "inviata", total: 1220, updated_at: "2026-12-14T10:00:00Z" };
const computo = { importo: 1220, data: "2026-12-16T10:00:00Z" };

it("uno sconto messo dopo l'invio si riconosce dal totale", () => {
  expect(computoCambiatoDopoIlDocumento(doc, { ...computo, importo: 1098 })).toBe(true);
  expect(computoCambiatoDopoIlDocumento(doc, computo)).toBe(false);
  expect(computoCambiatoDopoIlDocumento(doc, { ...computo, importo: 1220.01 })).toBe(false);
});
it("tornato in bozza e ritoccato: cambiato anche a parità di totale", () => {
  expect(computoCambiatoDopoIlDocumento({ ...doc, status: "bozza" }, computo)).toBe(true);
  expect(computoCambiatoDopoIlDocumento({ ...doc, status: "bozza" }, { ...computo, data: "2026-12-14T09:00:00Z" })).toBe(false);
});
it("un preventivo già deciso resta quello accettato; senza documento o senza importo non si inventa niente", () => {
  for (const status of ["accettata", "convertita", "rifiutata", "annullata"]) expect(computoCambiatoDopoIlDocumento({ ...doc, status }, { ...computo, importo: 1098 })).toBe(false);
  expect(computoCambiatoDopoIlDocumento(null, computo)).toBe(false);
  expect(computoCambiatoDopoIlDocumento(doc, { ...computo, importo: null })).toBe(false);
});
