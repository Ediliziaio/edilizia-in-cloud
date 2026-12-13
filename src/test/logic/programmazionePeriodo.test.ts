import { describe, expect, it } from "vitest";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";
import { giorniIntervallo, giorniOperazionePeriodo, gruppiCantieriSettimana, paginaGiorniPeriodo, preparaOperazionePeriodo, righeGiornatePeriodo, type RigaPeriodo } from "@/lib/programmazione/periodo";
const oggi = "2026-12-02";
const intervento = (id: string, extra: Partial<Intervento> = {}): Intervento => ({ id, tipo: "commessa", orderId: "c1", codice: "C1", titolo: "Posa", indirizzo: "Milano", faseId: "f1", inizio: "08:00", fine: "12:00", persone: ["mario", "luca"], capoId: "mario", mezzi: ["furgone"], esterni: ["ditta"], note: "Note", ...extra });
const g = (giorno: string, interventi: Intervento[] = []): Giornata => ({ giorno, interventi });
const r = (giorno: string, i = intervento("i1")): RigaPeriodo => ({ chiave: `${giorno}:${i.id}`, giorno, intervento: i, versione: 2 });
describe("date e letture del periodo", () => {
  it("limita l'intervallo inclusivo a62giorni e rifiuta date impossibili", () => {
    expect(giorniIntervallo("2026-12-01", "2027-01-31")).toHaveLength(62);
    expect(() => giorniIntervallo("2026-12-01", "2027-02-01")).toThrow("62");
    for (const [dal, al] of [["2026-02-30", "2026-03-01"], ["2026-12-07", "2026-12-01"], ["", "2026-12-01"]]) expect(() => giorniIntervallo(dal, al)).toThrow("valido");
  });
  it("la settimana si pagina senza leggere o disegnare l'intero intervallo", () => {
    const date = giorniIntervallo("2026-12-01", "2027-01-31");
    expect(paginaGiorniPeriodo(date, 1)).toEqual(giorniIntervallo("2026-12-08", "2026-12-14"));
    expect(paginaGiorniPeriodo(date, 8)).toHaveLength(6);
  });
  it("non salta giorni al cambio dell'ora e accetta29febbraio solo quando valido", () => {
    expect(giorniIntervallo("2026-03-28", "2026-03-30")).toEqual(["2026-03-28", "2026-03-29", "2026-03-30"]);
    expect(giorniIntervallo("2028-02-29", "2028-02-29")).toEqual(["2028-02-29"]);
  });
  it("costruisce selezioni per attività e giorno, conservando la versione osservata", () => {
    const righe = righeGiornatePeriodo([{ giorno: "2026-12-07", giornata: g("2026-12-07", [intervento("a"), intervento("b")]), versione: 9 }]);
    expect(righe.map(x => x.chiave)).toEqual(["2026-12-07:a", "2026-12-07:b"]); expect(righe.every(x => x.versione === 9)).toBe(true);
  });
});
describe("spostamento massivo", () => {
  it("sposta solo le attività selezionate, conserva distanze, risorse e attività già nelle destinazioni", () => {
    const scelte = [r("2026-12-07"), r("2026-12-09", intervento("i2"))];
    const precedenti = { "2026-12-07": g("2026-12-07", [intervento("i1"), intervento("non-selezionata")]), "2026-12-09": g("2026-12-09", [intervento("i2")]), "2026-12-08": g("2026-12-08", [intervento("esistente", { persone: ["carlo"] })]), "2026-12-10": g("2026-12-10") };
    const p = preparaOperazionePeriodo(scelte, { azione: "sposta", destinazione: "2026-12-08" }, precedenti, oggi);
    expect(p.giornate.find(x => x.giorno === "2026-12-07")?.interventi.map(i => i.id)).toEqual(["non-selezionata"]);
    const arrivo = p.giornate.find(x => x.giorno === "2026-12-08")!;
    expect(arrivo.interventi).toHaveLength(2); expect(arrivo.interventi[1]).toMatchObject({ persone: ["mario", "luca"], capoId: "mario", mezzi: ["furgone"], esterni: ["ditta"], faseId: "f1" });
    expect(arrivo.interventi[1].id).not.toBe("i1"); expect(precedenti["2026-12-07"].interventi).toHaveLength(2);
    expect(p.giornate.find(x => x.giorno === "2026-12-10")?.interventi).toHaveLength(1);
  });
  it("gestisce una catena di giorni selezionati senza cancellare quello appena spostato", () => {
    const a = intervento("a", { titolo: "Prima" }), b = intervento("b", { titolo: "Seconda" });
    const p = preparaOperazionePeriodo([r("2026-12-07", a), r("2026-12-08", b)], { azione: "sposta", destinazione: "2026-12-08" }, { "2026-12-07": g("2026-12-07", [a]), "2026-12-08": g("2026-12-08", [b]), "2026-12-09": g("2026-12-09") }, oggi);
    expect(p.giornate.find(x => x.giorno === "2026-12-08")?.interventi.map(i => i.titolo)).toEqual(["Prima"]);
    expect(p.giornate.find(x => x.giorno === "2026-12-09")?.interventi.map(i => i.titolo)).toEqual(["Seconda"]);
  });
  it("non aggiunge un duplicato identico già nella destinazione", () => {
    const i = intervento("origine"), presente = intervento("destinazione");
    const p = preparaOperazionePeriodo([r("2026-12-07", i)], { azione: "sposta", destinazione: "2026-12-08" }, { "2026-12-07": g("2026-12-07", [i]), "2026-12-08": g("2026-12-08", [presente]) }, oggi);
    expect(p.giornate).toHaveLength(1); expect(p.giornate[0].giorno).toBe("2026-12-07"); expect(p.copie).toBe(0);
  });
});
describe("sostituzione e ricorrenza", () => {
  it("sostituisce solo nelle attività future selezionate, senza duplicare il sostituto", () => {
    const a = intervento("a", { persone: ["mario", "luca"] }), b = intervento("b");
    const p = preparaOperazionePeriodo([r("2026-12-07", a)], { azione: "sostituisci", personaId: "mario", sostitutoId: "luca" }, { "2026-12-07": g("2026-12-07", [a, b]) }, oggi);
    expect(p.giornate[0].interventi[0]).toMatchObject({ id: "a", persone: ["luca"], capoId: "luca" }); expect(p.giornate[0].interventi[1]).toEqual(b);
  });
  it("rifiuta le sostituzioni retroattive e persone uguali o non presenti", () => {
    const op = { azione: "sostituisci" as const, personaId: "mario", sostitutoId: "luca" };
    expect(() => giorniOperazionePeriodo([r("2026-11-30")], op, oggi)).toThrow("future");
    expect(() => giorniOperazionePeriodo([r("2026-12-07")], { ...op, sostitutoId: "mario" }, oggi)).toThrow("diverse");
    expect(() => giorniOperazionePeriodo([r("2026-12-07")], { ...op, personaId: "assente" }, oggi)).toThrow("non è");
  });
  it("ripete soltanto nei weekday richiesti fino alla data inclusa, senza aggiungere weekend", () => {
    const i = intervento("origine");
    const date = giorniIntervallo("2026-12-07", "2026-12-18");
    const precedenti = Object.fromEntries(date.map(d => [d, g(d, d === "2026-12-07" ? [i] : [])]));
    const p = preparaOperazionePeriodo([r("2026-12-07", i)], { azione: "ripeti", dal: "2026-12-08", al: "2026-12-18", giorniSettimana: [1, 3, 5] }, precedenti, oggi);
    expect(p.giornate.map(x => x.giorno)).toEqual(["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18"]); expect(p.copie).toBe(5);
  });
  it("include sabato soltanto quando selezionato e non cancella le altre attività", () => {
    const i = intervento("origine");
    const p = preparaOperazionePeriodo([r("2026-12-07", i)], { azione: "ripeti", dal: "2026-12-12", al: "2026-12-12", giorniSettimana: [6] }, { "2026-12-07": g("2026-12-07", [i]), "2026-12-12": g("2026-12-12", [intervento("altro", { titolo: "Altro" })]) }, oggi);
    expect(p.giornate[0].interventi).toHaveLength(2);
  });
  it("le ricorrenze già presenti sono deduplicate ma fasi differenti rimangono distinte", () => {
    const i = intervento("a"), b = intervento("b", { faseId: "f2" });
    const p = preparaOperazionePeriodo([r("2026-12-07", i), r("2026-12-07", b)], { azione: "ripeti", dal: "2026-12-08", al: "2026-12-08", giorniSettimana: [2] }, { "2026-12-07": g("2026-12-07", [i, b]), "2026-12-08": g("2026-12-08", [intervento("presente")]) }, oggi);
    expect(p.copie).toBe(1); expect(p.giornate[0].interventi).toHaveLength(2);
  });
  it("nessun cambiamento e nessuna data nei weekday scelti sono errori espliciti", () => {
    const i = intervento("a");
    expect(() => giorniOperazionePeriodo([r("2026-12-07", i)], { azione: "ripeti", dal: "2026-12-08", al: "2026-12-08", giorniSettimana: [1] }, oggi)).toThrow("non ci sono date");
    expect(() => preparaOperazionePeriodo([r("2026-12-07", i)], { azione: "ripeti", dal: "2026-12-07", al: "2026-12-07", giorniSettimana: [1] }, { "2026-12-07": g("2026-12-07", [i]) }, oggi)).toThrow("nessuna modifica");
  });
});
describe("confini e raggruppamenti", () => {
  it("non ricostruisce giorni mancanti o attività rimosse e non muta gli input", () => {
    const i = intervento("a"), op = { azione: "sposta" as const, destinazione: "2026-12-08" };
    expect(() => preparaOperazionePeriodo([r("2026-12-07", i)], op, {}, oggi)).toThrow("Manca");
    expect(() => preparaOperazionePeriodo([r("2026-12-07", i)], op, { "2026-12-07": g("2026-12-07"), "2026-12-08": g("2026-12-08") }, oggi)).toThrow("cambiata");
  });
  it("la somma di origini e destinazioni non può superare il batch62", () => {
    const date = giorniIntervallo("2026-12-01", "2027-01-31"), righe = date.map(d => r(d));
    expect(() => giorniOperazionePeriodo(righe, { azione: "sposta", destinazione: "2026-12-02" }, oggi)).toThrow("62");
  });
  it("oltre300interventi in un giorno si ferma prima della richiesta server", () => {
    const i = intervento("origine"), tante = Array.from({ length: 300 }, (_, n) => intervento(`i${n}`, { titolo: `Attività${n}` }));
    expect(() => preparaOperazionePeriodo([r("2026-12-07", i)], { azione: "ripeti", dal: "2026-12-08", al: "2026-12-08", giorniSettimana: [2] }, { "2026-12-07": g("2026-12-07", [i]), "2026-12-08": g("2026-12-08", tante) }, oggi)).toThrow("Troppi");
  });
  it("raggruppa per ID cantiere, non per nome, senza moltiplicare le attività per persona", () => {
    const gruppi = gruppiCantieriSettimana([{ giorno: "2026-12-07", giornata: g("2026-12-07", [intervento("a"), intervento("b", { orderId: "c2", codice: "C1" }), intervento("c", { tipo: "altro", orderId: null })]) }]);
    expect(gruppi).toHaveLength(3); expect(gruppi.reduce((n, c) => n + (c.perGiorno.get("2026-12-07")?.length ?? 0), 0)).toBe(3);
  });
});
