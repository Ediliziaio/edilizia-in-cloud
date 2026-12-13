import { expect, it } from "vitest";
import { riepilogoMensile, riepilogoOreCantiere } from "@/lib/personale/hrMensileRiepilogo";
import type { RigaMensile } from "@/lib/personale/hrMensile";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";

const giornata = (ore: number): GiornataWithProfilo => ({
  id: "g", company_id: "c", profilo_id: "p", data: "2026-09-10", stato: "presente", ore_previste: 8,
  ore_lavorate: ore, ore_straordinario: 0, ore_pausa: 0, ore_mancanti: 0, prima_entrata: null,
  ultima_uscita: null, note: null, anomalia: false, anomalia_motivo: null, bloccata: false,
  created_at: "", updated_at: "", profilo_nome: "Anna", profilo_cognome: "Rossi", profilo_colore: "#000000",
  profilo_mansione: null, profilo_reparto: null,
});
const lavoro: DailyHoursLine = { key: "r", reportId: "r", orderId: "o", employeeId: "e", day: "2026-09-10", hours: 8, cost: 200, pending: false, office: false, updatedAt: "", note: null };
function riga(ore: number): RigaMensile {
  return { persona: { id: "p", employee_id: "e", nome: "Anna", cognome: "Rossi", reparto: null, sede_id: null, attivo: true, data_assunzione: "2020-01-01", data_cessazione: null },
    celle: new Map([["2026-09-10", { giornata: giornata(ore), richieste: [], timbrature: [], oreCantiere: [lavoro] }]]) };
}
it("le stesse otto ore nelle due fonti restano otto HR, senza sommare i rapportini", () => {
  expect(riepilogoMensile([riga(8)], "2026-10-01")).toMatchObject({ persone: 1, giornate: 1, oreHr: 8 });
});
it("zero ore è un dato valido, un valore non numerico rende il riepilogo da verificare", () => {
  expect(riepilogoMensile([riga(0)], "2026-10-01").oreHr).toBe(0);
  expect(riepilogoMensile([riga(Number.NaN)], "2026-10-01").oreHr).toBeNull();
});
it("più anomalie sulla stessa cella valgono una sola giornata da verificare", () => {
  const persona = riga(8); const cella = persona.celle.get("2026-09-10")!;
  cella.giornata!.anomalia = true; cella.giornata!.anomalia_motivo = "Verifica"; cella.giornata!.stato = "ferie";
  expect(riepilogoMensile([persona], "2026-10-01").verifiche).toBe(1);
});
it("ore in attesa separate dalle approvate e quote anonime conteggiate una volta", () => {
  const quota: DailyHoursUnassigned = { key: "a", reportId: "a", groupId: "q", orderId: "o", day: "2026-09-10", hours: 24, count: 3, pending: false, updatedAt: "", activity: null, sourceDocument: false, documents: [], name: null, memberHours: [8, 8, 8] };
  expect(riepilogoOreCantiere([lavoro, { ...lavoro, key: "s", pending: true, hours: 2 }], [quota])).toEqual({ approvate: 32, inAttesa: 2 });
});

it("un rapportino senza giornata HR non certifica zero ore e non segnala il futuro", () => {
  const persona = riga(8);
  delete persona.celle.get("2026-09-10")!.giornata;
  expect(riepilogoMensile([persona], "2026-09-11")).toMatchObject({ oreHr: null, verifiche: 1 });
  expect(riepilogoMensile([persona], "2026-09-09").verifiche).toBe(0);
});
