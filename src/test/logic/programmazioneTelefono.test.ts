/** Programmare dal telefono: chi è libero, e come il lavoro entra nella giornata senza perdere quello che c'era. */
import { describe, expect, it } from "vitest";
import type { Giornata, Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";
import { commessaDaRiga } from "@/hooks/useProgrammazioneGiornata";
import { assenzeDalServer, cambiaPersone, disponibilita, fasciaLibera, leggiScelta, mettiLavoro, orariPronti, SCELTA_VUOTA, scriviScelta } from "@/lib/programmazione/telefono";

const l = (x: Partial<Intervento>): Intervento => ({ id: "x", tipo: "commessa", orderId: "o1", codice: null, titolo: "Rossi", indirizzo: null, faseId: null, inizio: "08:00", fine: "12:00", persone: [], capoId: null, mezzi: [], note: null, ...x });
const g = (giorno: string, ...interventi: Intervento[]): Giornata => ({ giorno, interventi });
const p = (id: string, assenza: string | null = null): PersonaGiorno => ({ id, nome: id, cognome: "", colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza });
const altrove = l({ id: "a", orderId: "o2", titolo: "Mariani", persone: ["luca", "ion"], capoId: "luca" });

describe("programmare dal telefono", () => {
  it("chi è altrove alla stessa ora è occupato; prima o dopo è libero", () => {
    expect(disponibilita(p("luca"), [g("2026-12-28", altrove)], l({}))).toMatchObject({ stato: "occupato", dove: [{ giorno: "2026-12-28" }] });
    expect(disponibilita(p("luca"), [g("2026-12-28", altrove)], l({ inizio: "12:00", fine: "17:00" }))).toEqual({ stato: "libero" });
  });
  it("assente un giorno su due: resta libero, ma si dice quale giorno manca", () => {
    const due = [g("2026-12-28"), g("2026-12-29")], assenze = assenzeDalServer([{ giorno: "2026-12-29", tipo: "assenza", personaId: "luca" }, { giorno: "2026-12-28", tipo: "sovrapposizione" }]);
    expect(disponibilita(p("luca"), due, l({}), assenze.get("luca"))).toEqual({ stato: "libero", assenteIl: ["2026-12-29"] });
    expect(disponibilita(p("luca"), [due[1]], l({}), assenze.get("luca"))).toMatchObject({ stato: "assente" });
    expect(disponibilita(p("ion", "In ferie"), [due[0]], l({}))).toEqual({ stato: "assente", motivo: "In ferie" });
  });
  it("«Spostalo su questo lavoro»: esce solo dal lavoro alla stessa ora, e il capo non resta appeso", () => {
    const pomeriggio = l({ id: "b", orderId: "o3", inizio: "13:00", fine: "17:00", persone: ["luca"] });
    const r = mettiLavoro(g("2026-12-28", altrove, pomeriggio), l({ id: "nuovo", persone: ["luca"] }), ["luca"]);
    const di = (id: string) => r.giornata.interventi.find((i) => i.id === id);
    expect(di("a")).toMatchObject({ persone: ["ion"], capoId: null });
    expect(di("b")?.persone).toEqual(["luca"]);
    expect(di(r.id)).toMatchObject({ titolo: "Rossi", persone: ["luca"] });
  });
  it("il cantiere c'è già: si aggiunge a quella scheda, con le sue note", () => {
    const r = mettiLavoro(g("2026-12-28", l({ id: "c", persone: ["ion"], note: "chiavi" })), l({ id: "nuovo", persone: ["luca"], mezzi: ["f1"] }));
    expect(r.id).toBe("c");
    expect(r.giornata.interventi).toHaveLength(1);
    expect(r.giornata.interventi[0]).toMatchObject({ persone: ["ion", "luca"], mezzi: ["f1"], note: "chiavi" });
  });
  it("cambiare chi c'è: chi si toglie esce davvero", () => {
    expect(cambiaPersone(g("2026-12-28", altrove), "a", ["ion"]).interventi[0]).toMatchObject({ persone: ["ion"], capoId: null });
  });
  it("la fascia libera più lunga; niente proposta se un impegno non ha orario", () => {
    expect(fasciaLibera([l({ inizio: "08:00", fine: "10:00" })])).toEqual({ inizio: "10:00", fine: "17:00" });
    expect(fasciaLibera([l({ inizio: "08:00", fine: "17:00" })])).toBeNull();
    expect(fasciaLibera([l({ inizio: null, fine: null })])).toBeNull();
  });
  it("gli orari pronti partono da quello della commessa", () => {
    expect(orariPronti("07:30").map((o) => o.inizio)).toEqual(["07:30", "07:30", "13:00"]);
    expect(orariPronti("14:00")[0].inizio).toBe("08:00");
  });
  it("le scelte restano dopo un ricaricamento, separate per azienda e persona", () => {
    scriviScelta("az1:u1", { ...SCELTA_VUOTA, giorni: ["2026-12-28"], persone: ["luca"] });
    expect(leggiScelta("az1:u1")?.persone).toEqual(["luca"]);
    expect(leggiScelta("az2:u1")).toBeNull();
    scriviScelta("az1:u1", null);
    expect(leggiScelta("az1:u1")).toBeNull();
  });
});

describe("riprogrammare lo stesso cantiere non perde niente (31/12/2026)", () => {
  const nota = (prima: string | null, dopo: string | null, id = "nuovo") => mettiLavoro(g("2026-12-28", l({ id: "c", persone: ["ion"], note: prima })), l({ id, persone: ["luca"], note: dopo })).giornata.interventi[0].note;
  it("la nota nuova si aggiunge a quella che c'era", () => { expect(nota("chiavi dal portiere", "portare la scala")).toBe("chiavi dal portiere\nportare la scala"); });
  it("la stessa nota non si ripete, e una vuota non cancella", () => { expect(nota("chiavi", "chiavi")).toBe("chiavi"); expect(nota("chiavi", null)).toBe("chiavi"); expect(nota(null, "scala")).toBe("scala"); });
  it("partendo da quella scheda vale la nota corretta a schermo", () => { expect(nota("chiavi", "scala", "c")).toBe("scala"); expect(nota("chiavi", null, "c")).toBeNull(); });
  it("l'ora d'inizio della commessa arriva senza secondi", () => {
    const c = commessaDaRiga({ id: "o1", order_code: "C-1", client_name: "Rossi", work_start_time: "07:30:00" } as Parameters<typeof commessaDaRiga>[0]);
    expect(c.inizio).toBe("07:30"); expect(orariPronti(c.inizio)[1]).toMatchObject({ inizio: "07:30", fine: "12:00" });
  });
});
