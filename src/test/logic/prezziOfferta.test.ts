/**
 * 29/11/2026 — Le due regole del titolare sui prezzi di un'offerta di subappalto:
 * una voce senza prezzo non vale zero e si conta a parte; il listino della ditta è una fonte
 * dichiarata, e lo scarto dal listino si vede.
 */
import { describe, expect, it } from "vitest";
import { prezziOfferta, riepilogoOfferta, scartoDalListino } from "@/lib/subappaltatori/prezziOfferta";
import { registroVuoto, situazioneSubappalto, type RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

const righe = [{ id: "scavo", quantita: 10 }, { id: "trasporto", quantita: 2 }];

describe("riepilogo dell’offerta", () => {
  it("non conta come zero la voce senza prezzo e dichiara che l’importo è parziale", () => {
    const conto = riepilogoOfferta(righe, { scavo: 18.75 });
    expect(conto).toEqual({ quotate: 1, scoperte: 1, totale: 187.5, parziale: true });
  });

  it("con tutte le voci quotate l’importo è il totale, non un parziale", () => {
    expect(riepilogoOfferta(righe, { scavo: 10, trasporto: 50 })).toEqual({ quotate: 2, scoperte: 0, totale: 200, parziale: false });
  });

  it("un prezzo a zero o mancante vale come non quotato", () => {
    expect(riepilogoOfferta(righe, { scavo: 0, trasporto: null }).quotate).toBe(0);
    expect(riepilogoOfferta(righe, {}).totale).toBe(0);
  });
});

describe("fonti del prezzo", () => {
  it("dice da dove viene ogni prezzo e quanto si scosta dal listino della ditta", () => {
    const dettaglio = prezziOfferta(
      righe,
      { scavo: 18.75, trasporto: null },
      { scavo: "foglio" },
      new Map([["scavo", 17.5], ["trasporto", 40]]),
    );
    expect(dettaglio.get("scavo")).toEqual({ valore: 18.75, fonte: "foglio", listino: 17.5, scartoPct: 7.1 });
    // La voce non quotata resta senza fonte: il listino non la fa sembrare quotata.
    expect(dettaglio.get("trasporto")).toEqual({ valore: null, fonte: null, listino: 40, scartoPct: null });
  });

  it("una casella riempita a mano è «mano» anche se nessuno lo ha dichiarato", () => {
    expect(prezziOfferta(righe, { scavo: 12 }, {}).get("scavo")?.fonte).toBe("mano");
  });

  it("sotto mezzo punto lo scarto non si segnala: è arrotondamento, non differenza", () => {
    expect(scartoDalListino(10.02, 10)).toBeNull();
    expect(scartoDalListino(9, 10)).toBe(-10);
    expect(scartoDalListino(10, null)).toBeNull();
  });
});

describe("stato della lavorazione", () => {
  const richiesta = (offerta?: RichiestaDaLavorazioni["offerta"]): RichiestaDaLavorazioni => ({
    id: "r1", dittaId: "alfa", ditta: "Impresa Alfa", creataIl: "2026-11-01T09:00:00Z",
    inviataIl: "2026-11-02T09:00:00Z", periodo: { dal: null, al: null }, offerta,
    righe: [{ id: "scavo", ambito: "v:scavo", fase: "Scavi", descrizione: "Scavo", quantita: 10, unita: "m³", comprende: "posa" }],
  });
  const stato = (r: RichiestaDaLavorazioni) =>
    situazioneSubappalto("v:scavo", 10, { ...registroVuoto, richieste: [r] }, [], { bozze: new Set(), aCorpo: 0, aCorpoInBozza: 0 }).stato;

  it("la ditta che risponde senza quotare questa voce la lascia da definire, non in attesa", () => {
    expect(stato(richiesta())).toBe("In attesa di offerta");
    expect(stato(richiesta({ data: "2026-11-05", riferimento: "", prezzi: {} }))).toBe("Prezzo da definire");
    expect(stato(richiesta({ data: "2026-11-05", riferimento: "", prezzi: { scavo: 18.75 } }))).toBe("Offerta ricevuta");
  });
});
