import { expect, it } from "vitest";
import { cambiaCliente, indirizzoSezione } from "@/lib/agenzia/strumenti";
import { costoLeadTotale, leadDiTutti, type ClienteAgenzia } from "@/lib/agenzia/riepilogo";

it("cambiando cliente si resta nella sezione, coi filtri che valgono ancora", () => {
  expect(cambiaCliente("/agenzia/lead", "?stato=nuovo&pagina=3&cliente=a", "b")).toBe("/agenzia/lead?stato=nuovo&cliente=b");
  expect(cambiaCliente("/agenzia/lead", "?cliente=a", "")).toBe("/agenzia/lead");
  expect(cambiaCliente("/agenzia", "?periodo=anno&q=x", "b")).toBe("/agenzia/clienti/b?periodo=anno");
  expect(cambiaCliente("/agenzia/clienti/a", "", "")).toBe("/agenzia");
  expect(cambiaCliente("/agenzia/report/r1", "?cliente=a", "b")).toBe("/agenzia/report?cliente=b");
});
it("la barra porta con sé cliente e periodo", () => {
  expect(indirizzoSezione("/agenzia/campagne", "a", "anno")).toBe("/agenzia/campagne?cliente=a&periodo=anno");
  expect(indirizzoSezione("/agenzia", "a")).toBe("/agenzia/clienti/a");
});
const c = (x: Partial<ClienteAgenzia>) => ({ livello: "completo", lead: 10, spesa_meta: 0, spesa_google: 0, spesa_altro: 0, lead_giorni: [{ giorno: "2026-12-01", lead: 2 }], ...x }) as ClienteAgenzia;
it("il costo per lead di tutti non conta i lead di chi non ha spesa", () => {
  expect(costoLeadTotale([c({ spesa_meta: 200 }), c({ lead: 90 })])).toBe(20);
  expect(costoLeadTotale([c({})])).toBeNull();
});
it("i lead al giorno si sommano solo sui clienti visibili", () => {
  expect(leadDiTutti([c({}), c({ lead_giorni: [{ giorno: "2026-12-01", lead: 3 }] }), c({ livello: "senza_permesso" })])).toEqual([{ giorno: "2026-12-01", lead: 5 }]);
});
