import { expect, it } from "vitest";
import { leggiControlloHrMese, statoConsegnaMensile, type ControlloHrMese } from "@/lib/personale/hrConsegnaMensile";

const raw = (): Omit<ControlloHrMese, "companyId" | "mese"> => ({ pronto: true, totale: 0, ostacoli: [], mese_concluso: true, giornate: 20 });
const controllo = (): ControlloHrMese => leggiControlloHrMese(raw(), "azienda-a", "2026-09");
function pronto() {
  return { companyId: "azienda-a", mese: "2026-09", oggi: "2026-12-02", admin: true, autorizzato: true,
    fonti: [{ isSuccess: true }], verifiche: { isSuccess: true, data: controllo() }, numeroGiornate: 20,
    oreHrValide: true, aggiornamentoCantieri: false };
}
it("accetta solo il risultato del server coerente con azienda, mese e giornate non filtrate", () => {
  expect(controllo()).toMatchObject({ companyId: "azienda-a", mese: "2026-09" });
  expect(statoConsegnaMensile(pronto())).toMatchObject({ tipo: "pronto", totale: 0 });
});
it.each([null, {}, { ...raw(), pronto: "true" }, { ...raw(), totale: -1 }, { ...raw(), giornate: NaN },
  { ...raw(), giornate: 0 }, { ...raw(), mese_concluso: false }, { ...raw(), totale: 1 },
  { ...raw(), totale: 1.5 }, { ...raw(), ostacoli: [null] }])("rifiuta risposte incomplete o false attestazioni: %j", payload => {
  expect(() => leggiControlloHrMese(payload, "azienda-a", "2026-09")).toThrow();
});
it("il limite dei dettagli non nasconde il numero globale dei controlli e non permette Pronto", () => {
  const o = { tipo: "giornata_hr", profilo_id: "p", data: "2026-09-10", record_id: "g", order_id: null as string | null };
  const value = leggiControlloHrMese({ ...raw(), pronto: false, totale: 300, ostacoli: Array.from({ length: 250 }, () => o) }, "azienda-a", "2026-09");
  expect(statoConsegnaMensile({ ...pronto(), verifiche: { isSuccess: true, data: value } })).toMatchObject({ tipo: "da_verificare", totale: 300 });
});
it.each(["2026-10-01", "2026-09-31", "2026-09-00", "2026-09-12T00:00:00Z"])("rifiuta un riferimento a data non valida o fuori periodo %s", data => {
  expect(() => leggiControlloHrMese({ ...raw(), pronto: false, totale: 1, ostacoli: [{ tipo: "calendario", profilo_id: "p", data, record_id: "p", order_id: null }] }, "azienda-a", "2026-09")).toThrow();
});
it.each(["isPending", "isFetching", "isError", "isPlaceholderData", "isStale"] as const)("sospende Pronto con controllo %s", flag => {
  const p = pronto(); expect(statoConsegnaMensile({ ...p, verifiche: { ...p.verifiche, [flag]: true } }).tipo).toBe("non_verificato");
});
it.each(["isPending", "isFetching", "isError", "isPlaceholderData", "isStale"] as const)("sospende Pronto se una fonte HR è %s", flag => {
  expect(statoConsegnaMensile({ ...pronto(), fonti: [{ isSuccess: true, [flag]: true }] }).tipo).toBe("non_verificato");
});
it("nessun ruolo, cache di un'altra azienda/mese o fonte parziale può confermare Pronto", () => {
  const p = pronto();
  for (const candidate of [{ ...p, admin: false }, { ...p, autorizzato: false }, { ...p, companyId: "azienda-b" },
    { ...p, mese: "2026-10" }, { ...p, numeroGiornate: 19 }, { ...p, oreHrValide: false },
    { ...p, aggiornamentoCantieri: true }, { ...p, fonti: [{ isSuccess: false }] }]) {
    expect(statoConsegnaMensile(candidate).tipo).toBe("non_verificato");
  }
});
it("zero ore non rende incompleto un mese valido, mentre nessuna giornata non rende Pronto", () => {
  const p = pronto();
  const data = leggiControlloHrMese({ ...raw(), pronto: false, giornate: 0 }, "azienda-a", "2026-09");
  expect(statoConsegnaMensile({ ...p, numeroGiornate: 0, verifiche: { isSuccess: true, data } }).tipo).toBe("senza_dati");
  expect(statoConsegnaMensile({ ...p, numeroGiornate: 0 }).tipo).toBe("non_verificato");
});
it.each(["2026-12", "2027-01"])("non dichiara Pronto un mese corrente o futuro %s", mese => {
  const p = pronto(); expect(statoConsegnaMensile({ ...p, mese, verifiche: { isSuccess: true, data: { ...controllo(), mese } } }).tipo).toBe("in_corso");
});
