/**
 * PRG-03 — «Porta al giorno dopo» perdeva i lavori della stessa copia (24/12/2026).
 *
 * Tigli 08-12 e Tigli 13-17 sono due uscite: portandole insieme la seconda prendeva il posto della prima,
 * e la pagina diceva lo stesso «2 interventi portati». Il confronto si fa con chi c'era già, mai fra i copiati.
 */
import { describe, expect, it } from "vitest";
import { completaConProposta, stessiInterventi, unisciInterventi, unisciIntervento, type Giornata, type Intervento } from "@/lib/programmazione/giornata";

const DOPO = "2026-12-25";
const lavoro = (x: Partial<Intervento> & { id: string }): Intervento => ({
  tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: null, faseId: null,
  inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...x,
});
const giorno = (...interventi: Intervento[]): Giornata => ({ giorno: DOPO, interventi });
const orari = (g: Giornata) => g.interventi.map((i) => `${i.titolo} ${i.inizio ?? "?"}-${i.fine ?? "?"}`);

describe("portare più lavori su un altro giorno", () => {
  const mattina = lavoro({ id: "a", inizio: "08:00", fine: "12:00", persone: ["mario"] });
  const pomeriggio = lavoro({ id: "b", inizio: "13:00", fine: "17:00", persone: ["luca"] });

  it("due lavori sulla stessa commessa arrivano entrambi", () => {
    const g = unisciInterventi(giorno(), [mattina, pomeriggio]);
    expect(orari(g)).toEqual(["Via Tigli 08:00-12:00", "Via Tigli 13:00-17:00"]);
    expect(g.interventi.map((i) => i.persone)).toEqual([["mario"], ["luca"]]);
    expect(new Set(g.interventi.map((i) => i.id)).size).toBe(2);
  });

  it("anche senza orario, e anche se sono tre", () => {
    const tre = ["a", "b", "c"].map((id) => lavoro({ id, note: id }));
    expect(unisciInterventi(giorno(), tre).interventi.map((i) => i.note)).toEqual(["a", "b", "c"]);
  });

  it("un lavoro già preparato in un altro orario resta dov'è", () => {
    const g = unisciInterventi(giorno(lavoro({ id: "x", inizio: "08:00", fine: "12:00", note: "del collega" })), [pomeriggio]);
    expect(orari(g)).toEqual(["Via Tigli 08:00-12:00", "Via Tigli 13:00-17:00"]);
    expect(g.interventi[0]).toMatchObject({ id: "x", note: "del collega" });
  });

  it("lo stesso lavoro già lì si aggiorna, senza doppioni: portarlo due volte non cambia niente", () => {
    const una = unisciInterventi(giorno(), [mattina, pomeriggio]);
    const due = unisciInterventi(una, [mattina, pomeriggio]);
    expect(due).toEqual(una);
    const cambiato = unisciInterventi(una, [{ ...mattina, note: "portare le chiavi" }]);
    expect(cambiato.interventi).toHaveLength(2);
    expect(cambiato.interventi[0]).toMatchObject({ id: una.interventi[0].id, note: "portare le chiavi" });
  });

  it("due sopralluoghi diversi dallo stesso cliente non si confondono", () => {
    const s = (id: string) => lavoro({ id, tipo: "sopralluogo", orderId: null, fonteId: id, titolo: "Rossi" });
    expect(unisciInterventi(giorno(s("s1")), [s("s2")]).interventi.map((i) => i.fonteId)).toEqual(["s1", "s2"]);
    expect(unisciInterventi(giorno(s("s1")), [{ ...s("s1"), note: "alle 9" }]).interventi).toHaveLength(1);
  });

  it("chi quel giorno è assente non viene portato", () => {
    const g = unisciIntervento(giorno(), { ...mattina, persone: ["mario", "luca"], capoId: "mario" }, new Set(["mario"]));
    expect(g.interventi[0]).toMatchObject({ persone: ["luca"], capoId: null });
  });
});

describe("una giornata preparata in parte si completa con la proposta", () => {
  it("due lavori fissati sulla stessa commessa restano due", () => {
    const proposta = giorno(lavoro({ id: "p", punto: { lat: 45, lng: 9 } }), lavoro({ id: "q", orderId: "olmi", titolo: "Via Olmi" }));
    const g = completaConProposta(giorno(lavoro({ id: "a", inizio: "08:00", fine: "12:00" }), lavoro({ id: "b", inizio: "13:00", fine: "17:00" })), proposta);
    expect(orari(g).sort()).toEqual(["Via Olmi ?-?", "Via Tigli 08:00-12:00", "Via Tigli 13:00-17:00"]);
  });

  it("un sopralluogo già preparato non raddoppia quando le uscite tornano", () => {
    const s = lavoro({ id: "s", tipo: "sopralluogo", orderId: null, fonteId: "sop-1", titolo: "Rossi" });
    const g = completaConProposta(giorno({ ...s, persone: ["mario"] }), giorno({ ...s, id: "nuovo" }, { ...s, id: "altro", fonteId: "sop-2" }));
    expect(g.interventi.map((i) => [i.fonteId, i.persone])).toEqual([["sop-1", ["mario"]], ["sop-2", []]]);
  });
});

describe("riconoscere la propria giornata riscritta dal server", () => {
  const mia = lavoro({ id: "a", inizio: "08:00", fine: "12:00", persone: ["mario", "luca"] });
  it("ordine delle persone, campi vuoti e identificativi non contano", () => {
    const sua = { ...mia, id: "z", persone: ["luca", "mario"], note: "  ", indirizzo: "", esterni: [] as string[] };
    expect(stessiInterventi([mia], [sua])).toBe(true);
  });
  it.each<[string, Partial<Intervento>]>([
    ["persone", { persone: ["mario"] }], ["orario", { fine: "13:00" }], ["nota", { note: "chiavi" }], ["mezzi", { mezzi: ["ducato"] }], ["capo", { capoId: "luca" }],
  ])("una differenza vera si vede: %s", (_nome, cambio) => {
    expect(stessiInterventi([mia], [{ ...mia, ...cambio }])).toBe(false);
  });
  it("un lavoro in più si vede", () => expect(stessiInterventi([mia], [mia, { ...mia, id: "b" }])).toBe(false));
});
