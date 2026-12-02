import { expect, it } from "vitest";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import type { CellaMensile, RigaMensile } from "@/lib/personale/hrMensile";
import { confrontaOreMensili } from "@/lib/personale/hrMensileConfronto";

const disponibile = { cantiereDisponibile: true };
const data = (d: number) => `2026-09-${String(d).padStart(2, "0")}`;
function riga(id: string): RigaMensile {
  return { persona: { id, employee_id: `e-${id}`, nome: "Anna", cognome: "Rossi", reparto: null, sede_id: null, attivo: true,
    data_assunzione: null, data_cessazione: null }, celle: new Map() };
}
function giorno(id: string, d: number, hr: number, previsto = 8): GiornataWithProfilo {
  return { id: `${id}-${d}`, company_id: "company", profilo_id: id, data: data(d), stato: "presente", ore_lavorate: hr,
    ore_previste: previsto, ore_straordinario: 0, ore_pausa: 0, ore_mancanti: 0, prima_entrata: null, ultima_uscita: null,
    anomalia: false, anomalia_motivo: null, bloccata: true, note: null, created_at: "", updated_at: "", profilo_nome: "Anna",
    profilo_cognome: "Rossi", profilo_colore: "", profilo_mansione: null, profilo_reparto: null };
}
function ore(id: string, d: number, n: number, key: string, pending = false): DailyHoursLine {
  return { key, reportId: key, employeeId: `e-${id}`, day: data(d), orderId: `ordine-${key}`, hours: n, pending,
    cost: 7654321, office: false, note: null, updatedAt: "" };
}
function cella(giornata?: GiornataWithProfilo, ...oreCantiere: DailyHoursLine[]): CellaMensile {
  return { giornata, oreCantiere, timbrature: [], richieste: [] };
}

it("confronta soltanto il medesimo profilo e giorno, distingue omonimi e somma tutte le commesse approvate", () => {
  const a = riga("a"), b = riga("b");
  a.celle.set(data(1), cella(giorno("a", 1, 8), ore("a", 1, 2, "a1"), ore("a", 1, 4, "a2")));
  a.celle.set(data(2), cella(giorno("a", 2, 15, 5)));
  b.celle.set(data(1), cella(giorno("b", 1, 3, 4), ore("b", 1, 6, "b1")));
  b.celle.set(data(2), cella(undefined, ore("b", 2, 20, "b2")));
  b.celle.set(data(3), cella());
  const e = confrontaOreMensili([b, a], disponibile);
  expect(e).toMatchObject({ giornateHr: 3, orePreviste: 17, oreHr: 26, confrontabili: 2, oreHrConfrontabili: 11,
    oreCantiereConfrontabili: 12, delta: 1, giorniInAttesa: 0, hrSenzaCantiere: 1, cantiereSenzaHr: 1, giorniDatiNonValidi: 0 });
  expect(e.differenze).toEqual([{ personaId: "b", nome: "Anna Rossi · Profilo 2", data: data(1), hr: 3, cantiere: 6, delta: 3 },
    { personaId: "a", nome: "Anna Rossi · Profilo 1", data: data(1), hr: 8, cantiere: 6, delta: -2 }]);
  expect(JSON.stringify(e)).not.toContain("7654321");
});

it("esclude tutta la giornata mista e conta una volta per giorno anche più rapportini in attesa", () => {
  const a = riga("a");
  a.celle.set(data(1), cella(giorno("a", 1, 8), ore("a", 1, 7, "1"), ore("a", 1, 1, "2", true), ore("a", 1, 3, "3", true)));
  a.celle.set(data(2), cella(undefined, ore("a", 2, 2, "4", true)));
  const e = confrontaOreMensili([a], disponibile);
  expect(e).toMatchObject({ oreHr: 8, confrontabili: 0, oreHrConfrontabili: null, oreCantiereConfrontabili: null,
    delta: null, differenze: [], giorniInAttesa: 2, cantiereSenzaHr: 1, hrSenzaCantiere: 0 });
});

it("distingue nessun dato, zero documentato e arrotondamento binario", () => {
  expect(confrontaOreMensili([], disponibile)).toMatchObject({ giornateHr: 0, orePreviste: null, oreHr: null, delta: null });
  const a = riga("a");
  a.celle.set(data(1), cella(giorno("a", 1, 0, 0), ore("a", 1, 0, "zero")));
  expect(confrontaOreMensili([a], disponibile)).toMatchObject({ orePreviste: 0, oreHr: 0, confrontabili: 1, delta: 0, differenze: [] });
  a.celle.set(data(2), cella(giorno("a", 2, 0.3), ore("a", 2, 0.1, "uno"), ore("a", 2, 0.2, "due")));
  expect(confrontaOreMensili([a], disponibile)).toMatchObject({ confrontabili: 2, delta: 0, differenze: [] });
});

it("conteggia la cella incoerente una volta e mantiene le coppie valide indipendenti dai totali HR incompleti", () => {
  const a = riga("a");
  const g = giorno("a", 1, 8); Object.assign(g, { ore_lavorate: null, ore_previste: Number.NaN });
  a.celle.set(data(1), cella(g, ore("a", 1, -3, "neg")));
  a.celle.set(data(2), cella(giorno("a", 2, 4), ore("a", 2, 5, "val")));
  a.celle.set(data(3), cella(giorno("a", 3, 8), ore("b", 3, 2, "err")));
  a.celle.set(data(4), cella(giorno("a", 4, 8), ore("a", 3, 2, "giorno")));
  a.celle.set(data(5), cella(giorno("a", 5, 8), ore("a", 5, 3, "dup"), ore("a", 5, 3, "dup")));
  expect(confrontaOreMensili([a], disponibile)).toMatchObject({ orePreviste: null, oreHr: null, confrontabili: 1,
    oreHrConfrontabili: 4, oreCantiereConfrontabili: 5, delta: 1, giorniDatiNonValidi: 4 });
});

it("una previsione mancante non impedisce il confronto tra le due fonti consuntive", () => {
  const a = riga("a");
  const g = giorno("a", 1, 8); Object.assign(g, { ore_previste: null });
  a.celle.set(data(1), cella(g, ore("a", 1, 8, "ore")));
  expect(confrontaOreMensili([a], disponibile)).toMatchObject({ orePreviste: null, oreHr: 8, confrontabili: 1, delta: 0, giorniDatiNonValidi: 1 });
});

it("quando i cantieri sono disabilitati o la disponibilità è ignota non consulta la cache delle ore", () => {
  const a = riga("a");
  const c = cella(giorno("a", 1, 7));
  Object.defineProperty(c, "oreCantiere", { get() { throw new Error("Lettura della cache non autorizzata"); } });
  a.celle.set(data(1), c);
  for (const options of [undefined, { cantiereDisponibile: false }]) expect(confrontaOreMensili([a], options)).toMatchObject({
    orePreviste: 8, oreHr: 7, confrontabili: 0, oreHrConfrontabili: null, oreCantiereConfrontabili: null, delta: null,
    hrSenzaCantiere: 0, cantiereSenzaHr: 0, giorniDatiNonValidi: 0,
  });
});
