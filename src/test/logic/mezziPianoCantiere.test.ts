import { describe, it, expect } from "vitest";
import {
  costoPianoMezzo,
  montaggioPresente, righeMezziCantiere, type PianoMezzo,
  pianoPerFase,
  pianoAttivo,
  statoPianoMezzo,
} from "@/lib/mezzi/pianoCantiere";
describe("Pianificazione mezzi cantiere", () => {
  const periodo = { dal: "2026-11-02", al: "2026-11-06" };
  const costo = {
    tariffa: 100,
    base: "giorno" as const,
    extra: 70,
    fornitore: null as null,
  };
  it("betoniera: cinque giorni compresi più trasporto una sola volta", () =>
    expect(costoPianoMezzo(periodo, costo)).toBe(570));
  it("gru: totale concordato anche senza fine definita", () =>
    expect(
      costoPianoMezzo(
        { ...periodo, al: null },
        { ...costo, base: "totale", tariffa: 5000 },
      ),
    ).toBe(5070));
  it("non inventa durata o totale di un noleggio aperto", () =>
    expect(costoPianoMezzo({ ...periodo, al: null }, costo)).toBeNull());
  it("settimane pro rata, extra una volta", () =>
    expect(
      costoPianoMezzo(
        { dal: "2026-11-01", al: "2026-11-14" },
        { ...costo, base: "settimana" },
      ),
    ).toBe(270));
  it("mese convenzionale 30 giorni attraversa fine mese e ora legale", () =>
    expect(
      costoPianoMezzo(
        { dal: "2026-10-20", al: "2026-11-18" },
        { ...costo, base: "mese" },
      ),
    ).toBe(170));
  it("stesso giorno è un giorno", () =>
    expect(
      costoPianoMezzo({ dal: "2026-11-01", al: "2026-11-01" }, costo),
    ).toBe(170));
  it("periodo invertito non produce un costo negativo", () =>
    expect(
      costoPianoMezzo({ dal: "2026-11-06", al: "2026-11-02" }, costo),
    ).toBeNull());
  it("risorsa generale visibile su ogni fase, risorsa specifica solo nella sua", () => {
    const dedicato = { fase_ids: ["a"], sottofase_id: "uno" };
    expect(pianoPerFase(dedicato, "a", "due")).toBe(false);
    expect(pianoPerFase(dedicato, "a", "uno")).toBe(true);
    expect(pianoPerFase(dedicato, "a")).toBe(true);
    expect(pianoPerFase({ fase_ids: [] }, "b")).toBe(true);
    expect(pianoPerFase({ fase_ids: ["a"] }, "b")).toBe(false);
    expect(pianoPerFase({ fase_ids: ["a"] }, "a")).toBe(true);
  });
  it("programmata non viene presentata come fisicamente sul cantiere", () =>
    expect(
      statoPianoMezzo({ ...periodo, annullato: false }, "2026-10-28"),
    ).toBe("Programmato"));
  it("data finale compresa e annullamento prioritario", () => {
    expect(
      statoPianoMezzo({ ...periodo, annullato: false }, "2026-11-06"),
    ).toBe("Nel periodo previsto");
    expect(
      statoPianoMezzo({ ...periodo, annullato: false }, "2026-11-07"),
    ).toBe("Terminato");
    expect(statoPianoMezzo({ ...periodo, annullato: true }, "2026-10-01")).toBe(
      "Annullato",
    );
  });
});

it("rientro effettivo oggi: storico senza annullare il costo né abbreviare la giornata", () => {
  const p = { dal: "2026-11-05", al: "2026-11-05", annullato: false, rientrato_il: "2026-11-05T12:00:00Z" };
  expect(pianoAttivo(p, "2026-11-05")).toBe(false);
  expect(statoPianoMezzo(p, "2026-11-05")).toBe("Rientrato");
  expect(costoPianoMezzo(p, { tariffa: 100, base: "giorno", extra: 0, fornitore: null })).toBe(100);
  expect(pianoAttivo({ ...p, rientrato_il: null }, "2026-11-05")).toBe(true);
});

it("conta il montaggio dal giorno di inizio fino al giorno prima dello smontaggio", () => {
  expect(montaggioPresente("2026-11-04", null, "2026-11-03")).toBe(false);
  expect(montaggioPresente("2026-11-04", "2026-11-06", "2026-11-04")).toBe(true);
  expect(montaggioPresente("2026-11-04", "2026-11-06", "2026-11-06")).toBe(false);
});

it("riserva la prenotazione esplicita anche se la presenza senza riferimento arriva per prima", () => {
  const dal = "2026-11-02";
  const piano: PianoMezzo = { id: "p", company_id: "c", order_id: "o", mezzo_id: "m", fase_ids: [], dal, al: null, quantita: 1, note: null, annullato: false };
  const libera = { mezzo_id: "m", dal, allocazione_id: "a" };
  const collegata = { ...libera, allocazione_id: "b", piano_id: "p" };
  for (const presenze of [[libera, collegata], [collegata, libera]]) {
    const righe = righeMezziCantiere([piano], presenze, dal);
    expect(righe.find(r => r.piano)?.presenza?.allocazione_id).toBe("b");
    expect(righe.find(r => r.presenza === libera)?.piano).toBeNull();
  }
});

it("conta il picco di quantità contemporanee includendo l'ultimo giorno e le prenotazioni aperte", async () => {
  const { piccoPrenotazioni } = await import("@/lib/mezzi/pianoCantiere");
  expect(piccoPrenotazioni([
    { dal: "2026-12-01", al: "2026-12-12", quantita: 40 },
    { dal: "2026-12-13", al: "2026-12-16", quantita: 50.1 },
    { dal: "2026-12-16", al: null, quantita: 25.2 },
    { dal: "2026-12-21", al: null, quantita: 100 },
  ], "2026-12-10", "2026-12-20")).toEqual({ giorno: "2026-12-16", quantita: 75.3 });
});
