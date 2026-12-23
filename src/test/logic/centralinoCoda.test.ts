import { describe, expect, it } from "vitest";
import { chiamatePerse, datiRichiamo, quandoChiamata, scadenzaRichiamo } from "@/lib/centralinoCoda";
import type { CentralinoCall } from "@/lib/centralinoCalls";

const adesso = Date.parse("2026-12-22T10:00:00Z");
let n = 0;
const call = (number: string | null, status: string, oreFa: number, direction = "inbound") => ({
  id: `c${++n}`, kind: "human", number, status, direction, date: new Date(adesso - oreFa * 3_600_000).toISOString(), name: "",
}) as CentralinoCall;

describe("chiamate perse da gestire", () => {
  it("mostra una riga per numero con i tentativi, dalla più recente", () => {
    const righe = chiamatePerse([call("+39 333 1111111", "missed", 5), call("+393331111111", "no_answer", 2), call("+393332222222", "busy", 1)], [], [], adesso);
    expect(righe.map(r => [r.call.number, r.volte])).toEqual([["+393332222222", 1], ["+393331111111", 2]]);
  });
  it("toglie chi è stato sentito dopo, non chi era stato sentito prima", () => {
    expect(chiamatePerse([call("+393331111111", "missed", 5), call("+393331111111", "completed", 2, "outbound")], [], [], adesso)).toEqual([]);
    expect(chiamatePerse([call("+393331111111", "missed", 2), call("+393331111111", "completed", 5)], [], [], adesso)).toHaveLength(1);
  });
  it("un secondo tentativo fallito non vale come risposta", () => {
    expect(chiamatePerse([call("+393331111111", "missed", 5), call("+393331111111", "failed", 2, "outbound")], [], [], adesso)).toHaveLength(1);
  });
  it("non ripete chi ha già un richiamo aperto e ignora uscite e chiamate vecchie", () => {
    expect(chiamatePerse([call("+393331111111", "missed", 5)], ["+39 333 1111111", null], [], adesso)).toEqual([]);
    expect(chiamatePerse([call("+393331111111", "missed", 5, "outbound"), call("+393332222222", "missed", 80)], [], [], adesso)).toEqual([]);
  });
  it("riconosce lo stesso numero scritto in modi diversi", () => {
    expect(chiamatePerse([call("+393331111111", "missed", 5), call("333 1111111", "completed", 2, "outbound")], [], [], adesso)).toEqual([]);
    expect(chiamatePerse([call("00393331111111", "missed", 5), call("+393331111111", "missed", 2)], [], [], adesso)).toHaveLength(1);
  });
  it("un richiamo chiuso dopo la chiamata vale come sentito, uno chiuso prima no", () => {
    const chiuso = (oreFa: number) => [{ numero: "+393331111111", quando: adesso - oreFa * 3_600_000 }];
    expect(chiamatePerse([call("+393331111111", "missed", 5)], [], chiuso(1), adesso)).toEqual([]);
    expect(chiamatePerse([call("+393331111111", "missed", 5)], [], chiuso(9), adesso)).toHaveLength(1);
  });
  it("tiene separati i numeri privati", () => {
    expect(chiamatePerse([call(null, "missed", 5), call(null, "missed", 6)], [], [], adesso)).toHaveLength(2);
  });
});

describe("date del centralino, a Roma", () => {
  it("oggi, ieri e prima", () => {
    const ora = new Date("2026-12-21T23:30:00Z"); // 22 dicembre, 00:30 a Roma
    expect(quandoChiamata("2026-12-21T23:10:00Z", "it-IT", ora)).toBe("Oggi 00:10");
    expect(quandoChiamata("2026-12-21T22:50:00Z", "it-IT", ora)).toBe("Ieri 23:50");
    expect(quandoChiamata("2025-12-19T09:00:00Z", "it-IT", ora)).toBe("19 dic 2025 10:00");
    expect(quandoChiamata("boh", "it-IT", ora)).toBe("—");
  });
  it("scadenze", () => {
    const ora = new Date("2026-12-21T23:30:00Z");
    expect(scadenzaRichiamo("2026-12-22", "it-IT", ora)).toEqual({ tono: "oggi", testo: "Entro oggi" });
    expect(scadenzaRichiamo("2026-12-21", "it-IT", ora)?.testo).toBe("Scaduto ieri");
    expect(scadenzaRichiamo("2026-12-19", "it-IT", ora)?.testo).toBe("Scaduto da 3 giorni");
    expect(scadenzaRichiamo("2026-12-27", "it-IT", ora)?.testo).toBe("Entro il 27 dic");
    expect(scadenzaRichiamo(null)).toBeNull();
  });
});

it("legge nome, motivo e ultimo tentativo dal richiamo", () => {
  const d = datiRichiamo("Richiamare Laura Bianchi (assistente AI)",
    "Motivo: preventivo\nNumero: +39 02\n\nEsito richiamo (21/12/26, 10:00) — Non risponde\nMotivo: altro\n\nEsito richiamo (22/12/26, 09:00) — Occupato");
  expect(d).toEqual({ nome: "Laura Bianchi", motivo: "preventivo", tentativi: 2, ultimoEsito: { quando: "22/12/26, 09:00", esito: "Occupato" } });
});
