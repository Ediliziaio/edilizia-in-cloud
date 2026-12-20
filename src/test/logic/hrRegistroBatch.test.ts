import { expect, it, vi } from "vitest";
import { executeRegistroBatch, newRegistroBatchRow, registroBatchError, registroDays, registroRowFromLine } from "@/lib/orders/hrRegistroBatch";
import { dailyHoursRegister, type DailyHoursLine, type DailyHoursRecord } from "@/lib/orders/dailyHours";
import { caricoRapportini, erroriGiorni, giornoDaLetto } from "@/lib/campo/rapportiniUfficio";
import { mappaRapportini } from "../../../supabase/functions/ai-rapportini-da-documento/mappa";

const draft = { day: "2026-10-10", orderId: "commessa", employeeId: "mario", ordinary: "8", overtime: "2", activity: "Posa", note: "" };
const saved = { id: "salvato", stato: "approvato", da_valorizzare: false };
const report: DailyHoursRecord = {
  id: "r", order_id: "commessa", data_lavoro: "2026-10-10", stato: "inviato", updated_at: "ora",
  ufficio_employee_id: null, presenze: [], presenze_registrate: null, costo_registrato_at: null, note: null,
  user_id: "autore", ore_lavorate: 8, ore_straordinario: 2,
};

it("riesegue solo la riga il cui esito era ambiguo e conserva l'identificativo", async () => {
  const first = newRegistroBatchRow(draft);
  const second = newRegistroBatchRow({ ...draft, employeeId: "lucia", ordinary: "6" });
  const save = vi.fn().mockResolvedValueOnce(saved).mockRejectedValueOnce(new Error("Connessione interrotta")).mockResolvedValueOnce(saved);
  const controller = { save, correct: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined) };
  const partial = await executeRegistroBatch([first,second], {}, "", controller);
  expect(partial[first.requestId]).toEqual({ result: saved });
  expect(partial[second.requestId]).toEqual({ error: "Connessione interrotta" });
  expect(await executeRegistroBatch([first, second], partial, "", controller)).toEqual({
    [first.requestId]: { result: saved }, [second.requestId]: { result: saved },
  });
  expect(save).toHaveBeenCalledTimes(3);
  expect(save.mock.calls[0][0]).toMatchObject({ employeeId: "mario", hours: 8, overtime: 2, requestId: first.requestId });
  expect(save.mock.calls[1]).toEqual(save.mock.calls[2]);
});

it("nella rettifica presenta e aggiorna solo la riga selezionata e rinfresca entrambe le commesse", async () => {
  const source: DailyHoursLine = {
    key: "rr", reportId: "r", employeeId: "mario", day: draft.day, orderId: draft.orderId, hours: 10,
    ordinaryHours: 8, overtimeHours: 2, cost: 250, pending: false, office: true, updatedAt: "versione", note: null,
  };
  const row = { ...registroRowFromLine(source), orderId: "altra", ordinary: "7,5" };
  const correct = vi.fn().mockResolvedValue(saved);
  const refresh = vi.fn().mockResolvedValue(undefined);
  await executeRegistroBatch([row], {}, "Commessa errata", { save: vi.fn(), correct, refresh });
  expect(correct).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    reportId: "r", version: "versione", previousOrderId: "commessa", orderId: "altra", hours: 7.5, overtime: 2, reason: "Commessa errata",
  }), true);
  expect(refresh).toHaveBeenCalledExactlyOnceWith(["altra", "commessa"]);
});
it("valida duplicati e date e permette ordinarie zero con straordinario presente", () => {
  const row = newRegistroBatchRow({ ...draft, ordinary: "0" });
  expect(registroBatchError([row], draft.day, "")).toBeNull();
  expect(registroBatchError([row, newRegistroBatchRow(draft)], draft.day, "")).toContain("già presenti");
  expect(registroDays("2026-10-02", "2026-10-05", draft.day, true)).toEqual(["2026-10-02", "2026-10-05"]);
  expect(registroDays("2026-09-01", "2026-10-05", draft.day, true)).toEqual([]);
});

it("mantiene 3 × 8 nelle presenze aggregate e richiede il documento originale", () => {
  const mapped = mappaRapportini({
    rapportini: [{ data: draft.day, descrizione: "Posa", aggregati: [
      { persone: 3, ore_per_persona: "8" }, { persone: 5.5, ore_per_persona: 8 }, { persone: 5, ore_per_persona: 80 },
    ] }],
  }, { fasi: [], persone: [], mezzi: [], articoli: [] }, draft.day);
  expect(mapped.avvisi).toHaveLength(2);
  const day = giornoDaLetto(mapped.rapportini[0], "doc");
  expect(erroriGiorni([day], draft.day)).toContain("Allega il documento originale per le ore senza nominativi.");
  day.documenti_origine = ["campo-rapportini/azienda/commessa/originale.pdf"];
  expect(erroriGiorni([day], draft.day)).toEqual([]);
  const payload = caricoRapportini([day],[],new Map())[0];
  const result = dailyHoursRegister([{ ...report, presenze: payload.presenze, documenti_origine: day.documenti_origine }],[
    { id: "mario", name: "Mario", userId: "autore" },
  ]);
  expect(result.lines).toEqual([]);
  expect(result.unassigned[0]).toMatchObject({ count: 3, hours: 24, memberHours: [8,8,8], sourceDocument: true });
});

it("mostra comunque il nome libero e non attribuisce ore all'autore", () => {
  const mixed = { ...report, presenze: [{ nome: "Mario da verificare", ore: 8 }] };
  expect(dailyHoursRegister([mixed],[{ id: "mario", name: "Mario", userId: "autore" }])).toMatchObject({
    lines: [], unassigned: [{ name: "Mario da verificare", hours: 8 }],
  });
});

it("somma quote duplicate della stessa persona senza moltiplicare snapshot e CSV", () => {
  const report: DailyHoursRecord = { id: "quote",order_id:"ordine",data_lavoro:"2026-10-10",stato:"approvato",updated_at:"versione",
    ufficio_employee_id:null,costo_registrato_at:"2026-10-10",note:null,
    presenze:[{employee_id:"mario",ore:3},{employee_id:"mario",ore:5}],
    presenze_registrate:[{employee_id:"mario",ore:3,costo:75},{employee_id:"mario",ore:5,costo:125}] };
  expect(dailyHoursRegister([report], [], false).lines).toEqual([expect.objectContaining({employeeId:"mario",hours:8,cost:null})]);
  expect(dailyHoursRegister([report]).lines).toEqual([expect.objectContaining({employeeId:"mario",hours:8,cost:200})]);
});
