/**
 * Programmazione, i conti delle copie su più giorni (PRG-05, 07, 14 — 24/12/2026).
 *
 * Un'assistenza copiata su un altro giorno ne cambiava la data avanti e indietro; le ferie di una persona in un giorno
 * solo annullavano tutta la copia senza dire chi; un turno 14–09 e un doppio impegno senza ora di fine passavano in
 * silenzio. Le date sono vere: il 25 dicembre 2026, il 1° e il 6 gennaio 2027 cadono di venerdì, venerdì e mercoledì.
 */
import { describe, expect, it, vi } from "vitest";
import {
  avvisi, cambiaDurata, copiaGiornata, copiaSettimana, finePrevista, giornoBreve, giorniLavorativiDopo, orarioSbagliato, ripetiSuGiorni,
  senzaCollegamento, siSovrappongono, siSovrappongonoDiSicuro, spostaGiorno, unisciIntervento, usciteCollegate, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno,
} from "@/lib/programmazione/giornata";
import {
  etichettaAnche, festeFra, righeFerme, righeFuori, testoFuori, testoUscite, togliImpedimenti, ultimaPreparata, uscitaResta,
} from "@/lib/programmazione/copie";
import { elencoProblemi, etichettaProblema, fermaIlSalvataggio, problemiDelRifiuto, salvaGiornate, type ProblemaGiornate } from "@/lib/programmazione/salvataggi";
import { dateRipetizione, giorniOperazionePeriodo, preparaOperazionePeriodo, type RigaPeriodo } from "@/lib/programmazione/periodo";
import { ripetiNota } from "@/lib/programmazione/ripetiNota";
import { controlliPubblicazione } from "@/lib/programmazione/controlliPubblicazione";
import { creaTurno } from "@/lib/programmazione/turniMeteo";
import { motiviRisorseNative } from "@/lib/operations/resourceReadiness";
import { calendarioCantiere } from "@/lib/orders/sottofasi";
import { italianHolidays, projectHoliday } from "@/lib/personale/calendarioLavorativo";

const FESTE: ReadonlySet<string> = new Set([2026, 2027].flatMap((anno) => italianHolidays(anno).flatMap((h): string[] => [projectHoliday(h, anno)?.projectedDate].filter((d) => !!d))));
const lavorativo = calendarioCantiere({ sabato: false, chiusure: FESTE });
const VIGILIA = "2026-12-24";

const lavoro = (x: Partial<Intervento> = {}): Intervento => ({
  id: "a", tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: null, faseId: null, inizio: "08:00", fine: "17:00",
  persone: ["luca", "mario"], capoId: "luca", mezzi: [], note: null, ...x,
});
const ASSISTENZA = lavoro({ id: "t", tipo: "manutenzione", fonteId: "ticket-1", faseId: "voce-1", titolo: "Assistenza Rossi", persone: ["mario"], capoId: "mario", inizio: "14:00", fine: "15:00" });
const giornata = (giorno: string, ...interventi: Intervento[]): Giornata => ({ giorno, interventi });
const titoli = (g: Giornata | undefined) => g?.interventi.map((i) => i.titolo);
const NOMI: Record<string, string> = { luca: "Luca Bianchi", mario: "Mario Verdi" };
const nomeDi = (id: string) => NOMI[id];
const problema = (x: Partial<ProblemaGiornate>): ProblemaGiornate => ({ giorno: "2026-12-21", tipo: "assenza", bloccante: true, ...x });

describe("un'assistenza in agenda sta in un giorno solo (PRG-05)", () => {
  it("copiando una giornata resta dov'è, e si sa quante sono", () => {
    const g = giornata("2026-12-14", lavoro(), ASSISTENZA, lavoro({ id: "s", tipo: "sopralluogo", fonteId: "sop-1", titolo: "Sopralluogo Neri" }));
    expect(titoli(copiaGiornata(g, "2026-12-15", new Set()))).toEqual(["Via Tigli"]);
    expect(usciteCollegate(g).map((i) => i.id)).toEqual(["t", "s"]);
    expect(ripetiSuGiorni(g, ["2026-12-15", "2026-12-16"]).map(titoli)).toEqual([["Via Tigli"], ["Via Tigli"]]);
  });
  it("un'assistenza scritta a mano, senza appuntamento, si copia come ogni altro lavoro", () => {
    expect(titoli(copiaGiornata(giornata("2026-12-14", { ...ASSISTENZA, fonteId: null }), "2026-12-15", new Set()))).toEqual(["Assistenza Rossi"]);
  });
  it("copiando la settimana, un giorno di sole uscite in agenda non svuota quello di arrivo", () => {
    const copie = copiaSettimana([giornata("2026-12-14", ASSISTENZA), giornata("2026-12-15", lavoro(), ASSISTENZA)], 1);
    expect(copie.map((g) => [g.giorno, titoli(g)])).toEqual([["2026-12-22", ["Via Tigli"]]]);
  });
  it("ripetuta da sola diventa un lavoro a sé: stessa squadra, stesso orario, nessun appuntamento e nessuna sua lavorazione", () => {
    expect(senzaCollegamento(ASSISTENZA)).toEqual({ ...ASSISTENZA, fonteId: null, faseId: null });
    const commissione = lavoro({ tipo: "commissione", fonteId: "att-1", faseId: "fase-1" });
    expect(senzaCollegamento(commissione)).toEqual({ ...commissione, fonteId: null });
    const semplice = lavoro();
    expect(senzaCollegamento(semplice)).toBe(semplice);
  });

  const riga: RigaPeriodo = { chiave: "2026-12-14:t", giorno: "2026-12-14", intervento: ASSISTENZA, versione: 1 };
  const prima = (...altre: Giornata[]) => Object.fromEntries([giornata("2026-12-14", ASSISTENZA), ...altre].map((g) => [g.giorno, g]));
  it("dal periodo: ripeterla la slega e non la raddoppia, spostarla porta con sé l'appuntamento", () => {
    const ripeti = { azione: "ripeti" as const, dal: "2026-12-15", al: "2026-12-15", giorniSettimana: [2] };
    const piano = preparaOperazionePeriodo([riga], ripeti, prima(giornata("2026-12-15")), "2026-12-01");
    expect(piano.giornate).toHaveLength(1);
    expect(piano.giornate[0].interventi[0]).toMatchObject({ titolo: "Assistenza Rossi", fonteId: null, faseId: null });
    // La stessa ripetizione, rifatta: c'è già, e non importa se lì è ancora quella collegata.
    for (const gia of [piano.giornate[0].interventi[0], ASSISTENZA])
      expect(() => preparaOperazionePeriodo([riga], ripeti, prima(giornata("2026-12-15", gia)), "2026-12-01")).toThrow(/già presenti/);

    const spostata = preparaOperazionePeriodo([riga], { azione: "sposta", destinazione: "2026-12-20" }, prima(giornata("2026-12-20")), "2026-12-01").giornate;
    expect(spostata.map((g) => [g.giorno, g.interventi.map((i) => i.fonteId)])).toEqual([["2026-12-14", []], ["2026-12-20", ["ticket-1"]]]);
  });

  it("si dice quante restano nel loro giorno, al singolare e al plurale", () => {
    const u = (...tipi: Intervento["tipo"][]) => tipi.map((tipo) => ({ tipo }));
    expect(testoUscite(u("manutenzione"))).toBe("1 assistenza");
    expect(testoUscite(u("manutenzione", "sopralluogo", "manutenzione", "commissione"))).toBe("2 assistenze, 1 sopralluogo e 1 commissione in agenda");
    expect(testoUscite(u("commessa", "altro"))).toBe("2 impegni in agenda");
    expect(uscitaResta(u("sopralluogo"))).toBe("1 sopralluogo resta nel suo giorno");
    expect(uscitaResta(u("sopralluogo", "sopralluogo"))).toBe("2 sopralluoghi restano nel loro giorno");
    expect(uscitaResta([])).toBe("");
  });
});

describe("riposi, feste e chiusure si saltano (PRG-07)", () => {
  it("dalla vigilia di Natale: niente venerdì 25, niente Capodanno, niente Epifania", () => {
    expect(giorniLavorativiDopo(VIGILIA, 8, lavorativo)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04", "2027-01-05", "2027-01-07", "2027-01-08"]);
    // Chi lavora il sabato ha i suoi sabati, ma non quello di Santo Stefano.
    expect(giorniLavorativiDopo(VIGILIA, 6, calendarioCantiere({ sabato: true, chiusure: FESTE }))).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-02", "2027-01-04"]);
  });
  it("una chiusura dell'azienda vale come una festa", () => {
    const ponte = calendarioCantiere({ sabato: false, chiusure: new Set([...FESTE, "2026-12-28", "2026-12-29"]) });
    expect(giorniLavorativiDopo(VIGILIA, 2, ponte)).toEqual(["2026-12-30", "2026-12-31"]);
  });
  it("senza calendario valgono i giorni dal lunedì al venerdì, e un calendario tutto chiuso non si blocca", () => {
    expect(giorniLavorativiDopo(VIGILIA, 2)).toEqual(["2026-12-25", "2026-12-28"]);
    expect(giorniLavorativiDopo(VIGILIA, 3, () => false)).toEqual([]);
  });
  it("si dice quali: solo quelle che tolgono un giorno di lavoro, e solo fra i due giorni", () => {
    expect(festeFra(VIGILIA, "2027-01-08", FESTE)).toEqual(["2026-12-25", "2027-01-01", "2027-01-06"]);
    expect(festeFra("2026-12-25", "2026-12-31", FESTE)).toEqual([]);
  });

  const op = { azione: "ripeti" as const, dal: "2026-12-24", al: "2027-01-01", giorniSettimana: [1, 2, 3, 4, 5] };
  const riga: RigaPeriodo = { chiave: "2026-12-23:a", giorno: "2026-12-23", intervento: lavoro(), versione: 1 };
  it("dal periodo: le feste escono dalle date e restano in un elenco a parte", () => {
    expect(dateRipetizione(op, FESTE)).toEqual({ date: ["2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"], chiuse: ["2026-12-25", "2027-01-01"] });
    expect(giorniOperazionePeriodo([riga], op, "2026-12-01", FESTE)).not.toContain("2026-12-25");
    const precedenti = Object.fromEntries(["2026-12-23", ...dateRipetizione(op, FESTE).date].map((g) => [g, g === "2026-12-23" ? giornata(g, lavoro()) : giornata(g)]));
    expect(preparaOperazionePeriodo([riga], op, precedenti, "2026-12-01", FESTE).giornate.map((g) => g.giorno)).toEqual(dateRipetizione(op, FESTE).date);
  });
  it("dal periodo: se ci sono solo feste lo dice, e senza calendario tutto è come prima", () => {
    const natale = { ...op, dal: "2026-12-25", al: "2026-12-27" };
    expect(() => giorniOperazionePeriodo([riga], natale, "2026-12-01", FESTE)).toThrow(/azienda è chiusa/);
    expect(giorniOperazionePeriodo([riga], natale, "2026-12-01")).toContain("2026-12-25");
    expect(() => giorniOperazionePeriodo([riga], { ...natale, dal: "2026-12-26" }, "2026-12-01", FESTE)).toThrow(/non ci sono date/);
  });
  it("da una nota: «feriali» salta le feste, senza «feriali» le date sono tutte quelle chieste", () => {
    const base = giornata(VIGILIA, lavoro());
    expect(ripetiNota("Ripeti giornata per 3 giorni feriali", base, FESTE).map((g) => g.giorno)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
    expect(ripetiNota("Ripeti giornata fino al 04/01/2027 feriali", base, FESTE).map((g) => g.giorno)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]);
    expect(ripetiNota("Ripeti giornata per 2 giorni", base, FESTE).map((g) => g.giorno)).toEqual(["2026-12-25", "2026-12-26"]);
  });
  it("«Anche domani» si dice solo se il prossimo giorno di lavoro è davvero domani", () => {
    expect(etichettaAnche("2026-12-23", "2026-12-22")).toBe("Anche domani");
    expect(etichettaAnche("2026-12-28", VIGILIA)).toBe(`Anche ${giornoBreve("2026-12-28")}`);
    expect(giornoBreve("2026-12-28")).toBe("lun 28 dic");
    expect(etichettaAnche(undefined, VIGILIA)).toBe("Anche domani");
  });
});

describe("l'ultima giornata preparata", () => {
  const archivio = (giorni: Record<string, Giornata>) => vi.fn(async (g: string) => giorni[g] ?? null);
  it("di lunedì è il venerdì: sabato e domenica vuoti si saltano", async () => {
    const leggi = archivio({ "2026-12-18": giornata("2026-12-18", lavoro()), "2026-12-20": giornata("2026-12-20") });
    expect((await ultimaPreparata(leggi, "2026-12-21"))?.giorno).toBe("2026-12-18");
    expect(leggi.mock.calls.map(([g]) => g)).toEqual(["2026-12-20", "2026-12-19", "2026-12-18"]);
  });
  it("si ferma dopo una settimana, e una lettura caduta non diventa «niente da copiare»", async () => {
    const vuoto = archivio({});
    expect(await ultimaPreparata(vuoto, "2026-12-21")).toBeNull();
    expect(vuoto).toHaveBeenCalledTimes(7);
    await expect(ultimaPreparata(async () => { throw new Error("rete"); }, "2026-12-21")).rejects.toThrow("rete");
  });
});

describe("chi manca resta fuori, gli altri giorni si scrivono (PRG-07)", () => {
  const G21 = giornata("2026-12-21", lavoro()), G22 = giornata("2026-12-22", lavoro({ id: "b" })), G23 = giornata("2026-12-23", lavoro({ id: "c" }));
  const ferie = problema({ personaId: "luca" });

  it("ferie di Luca il 21: le altre giornate non cambiano, la sua è senza di lui e senza capocantiere", () => {
    const esito = togliImpedimenti([G21, G22, G23], {}, [ferie]);
    expect(esito.giornate.map((g) => [g.giorno, g.interventi[0].persone, g.interventi[0].capoId])).toEqual([
      ["2026-12-21", ["mario"], null], ["2026-12-22", ["luca", "mario"], "luca"], ["2026-12-23", ["luca", "mario"], "luca"],
    ]);
    expect(esito.giornate[1]).toBe(G22);
    expect(esito.fuori).toEqual([{ giorno: "2026-12-21", titolo: "Via Tigli", motivo: "assenza", personaId: "luca" }]);
    expect(esito.restano).toEqual([]);
  });

  it("era solo: la scheda si tiene da riassegnare, oppure quel giorno non si copia", () => {
    const solo = giornata("2026-12-21", lavoro({ persone: ["luca"] }));
    expect(togliImpedimenti([solo], {}, [ferie]).giornate[0].interventi[0]).toMatchObject({ persone: [], capoId: null });
    const salta = togliImpedimenti([solo, G22], {}, [ferie], { senzaNessuno: "salta" });
    expect(salta.giornate.map((g) => g.giorno)).toEqual(["2026-12-22"]);
    expect(salta.fuori.map((f) => f.motivo)).toEqual(["assenza", "nessuno_rimasto"]);
    // Con una squadra esterna il lavoro si fa lo stesso.
    const conEsterni = giornata("2026-12-21", lavoro({ persone: ["luca"], esterni: ["ponteggi"] }));
    expect(togliImpedimenti([conEsterni], {}, [ferie], { senzaNessuno: "salta" }).giornate[0].interventi[0]).toMatchObject({ persone: [], esterni: ["ponteggi"] });
  });

  it("si tocca solo quello che porta la copia: chi era già lì, assente, non si toglie di nascosto", () => {
    const gia = lavoro({ id: "x", titolo: "Via Olmi", persone: ["luca"] });
    const prima = { "2026-12-21": giornata("2026-12-21", gia) };
    const somma = giornata("2026-12-21", gia, lavoro({ id: "n", persone: ["mario"], capoId: null }));
    const esito = togliImpedimenti([somma, G22], prima, [ferie]);
    expect(esito.giornate.map((g) => g.giorno)).toEqual(["2026-12-22"]);
    expect(esito.restano).toEqual([ferie]);
    expect(esito.fuori).toEqual([]);
    // Dopo la migrazione il server lo dice «già presente»: non ferma più, e la copia si somma.
    const dopo = togliImpedimenti([somma, G22], prima, [{ ...ferie, giaPresente: true }]);
    expect(dopo).toEqual({ giornate: [somma, G22], fuori: [], restano: [] });
  });

  it("un giorno che resta com'era non elenca nessuno fra gli esclusi", () => {
    const gia = lavoro({ id: "x", titolo: "Via Olmi", persone: ["luca"] });
    const somma = giornata("2026-12-21", gia, lavoro({ id: "n" }));
    const esito = togliImpedimenti([somma], { "2026-12-21": giornata("2026-12-21", gia) }, [ferie, problema({ tipo: "strano" })]);
    expect(esito).toEqual({ giornate: [], fuori: [], restano: [problema({ tipo: "strano" })] });
  });

  it("commessa chiusa, cantiere da scegliere, orario sbagliato: esce la scheda, non la giornata", () => {
    const g = giornata("2026-12-21", lavoro(), lavoro({ id: "z", titolo: "Via Faggi", orderId: "faggi", inizio: "18:00", fine: "19:00" }));
    for (const tipo of ["cantiere_non_operativo", "cantiere_mancante", "orario_non_valido"]) {
      const esito = togliImpedimenti([g], {}, [problema({ tipo, interventoId: "a" })]);
      expect(titoli(esito.giornate[0])).toEqual(["Via Faggi"]);
      expect(esito.fuori).toEqual([{ giorno: "2026-12-21", titolo: "Via Tigli", motivo: tipo }]);
      // Spostando no: la scheda sparirebbe da tutti e due i giorni.
      expect(togliImpedimenti([g], {}, [problema({ tipo, interventoId: "a" })], { soloAssenti: true })).toMatchObject({ giornate: [], fuori: [] });
    }
  });

  it("in due posti alla stessa ora: si toglie dalla scheda che arriva, e il server dice solo il giorno", () => {
    const gia = lavoro({ id: "x", titolo: "Via Olmi", inizio: "09:00", fine: "11:00", persone: ["mario"], capoId: "mario" });
    const prima = { "2026-12-21": giornata("2026-12-21", gia) };
    const doppio = problema({ tipo: "sovrapposizione" });
    const esito = togliImpedimenti([giornata("2026-12-21", gia, lavoro())], prima, [doppio]);
    expect(esito.giornate[0].interventi.map((i) => i.persone)).toEqual([["mario"], ["luca"]]);
    expect(esito.fuori).toEqual([{ giorno: "2026-12-21", titolo: "Via Tigli", motivo: "sovrapposizione", personaId: "mario" }]);
    // Spostando decide chi sposta, ma almeno sa di chi si parla.
    expect(togliImpedimenti([giornata("2026-12-21", gia, lavoro())], prima, [doppio], { soloAssenti: true }).restano).toEqual([{ ...doppio, personaId: "mario" }]);
    // Se è anche assente basta toglierlo una volta.
    const assente = togliImpedimenti([giornata("2026-12-21", gia, lavoro())], prima, [doppio, problema({ personaId: "luca" })]);
    expect(assente.fuori.map((f) => f.personaId)).toEqual(["luca", "mario"]);
  });

  it("una sostituzione con chi è assente quel giorno non si fa: la scheda resta com'era", () => {
    const era = lavoro({ persone: ["mario"], capoId: "mario" }), era22 = { ...era, id: "b" };
    const prima = { "2026-12-21": giornata("2026-12-21", era), "2026-12-22": giornata("2026-12-22", era22) };
    const cambio = [giornata("2026-12-21", { ...era, persone: ["luca"], capoId: "luca" }), giornata("2026-12-22", { ...era22, persone: ["luca"], capoId: "luca" })];
    const esito = togliImpedimenti(cambio, prima, [ferie], { lasciaComEra: true });
    expect(esito.giornate).toEqual([cambio[1]]);
    expect(esito.fuori).toHaveLength(1);
  });

  it("si elenca una riga per persona con i suoi giorni, col nome; senza nome non compare un codice", () => {
    const fuori = [
      { giorno: "2026-12-22", titolo: "Via Tigli", motivo: "assenza" as const, personaId: "luca" }, { giorno: "2026-12-21", titolo: "Via Tigli", motivo: "assenza" as const, personaId: "luca" },
      { giorno: "2026-12-21", titolo: "Via Olmi", motivo: "assenza" as const, personaId: "luca" }, { giorno: "2026-12-23", titolo: "Via Tigli", motivo: "assenza" as const, personaId: "ignoto" },
      { giorno: "2026-12-23", titolo: "Via Tigli", motivo: "nessuno_rimasto" as const },
    ];
    expect(righeFuori(fuori, nomeDi).map(({ chi, perche, giorni }) => [chi, perche, giorni])).toEqual([
      ["Luca Bianchi", "assente o a riposo", ["2026-12-21", "2026-12-22"]],
      ["Una persona", "assente o a riposo", ["2026-12-23"]],
      ["Via Tigli", "non resta nessuno, quel giorno non si copia", ["2026-12-23"]],
    ]);
    const altro = problema({ giorno: "2026-12-24", personaId: "mario" });
    expect(righeFerme([altro, altro], nomeDi)).toEqual(["gio 24 dic: Mario Verdi assente o a riposo"]);
    expect(testoFuori(fuori, [altro], nomeDi)).toBe("Luca Bianchi assente o a riposo (lun 21 dic, mar 22 dic); Una persona assente o a riposo (mer 23 dic); gio 24 dic: Mario Verdi assente o a riposo");
    expect(testoFuori([], [], nomeDi)).toBe("");
  });
});

describe("il rifiuto del server dice chi e quando", () => {
  const rifiuto = (problemi: unknown, code = "22023") => ({ code, message: "Una giornata contiene problemi bloccanti", details: typeof problemi === "string" ? problemi : JSON.stringify(problemi) });
  const ferie = problema({ personaId: "luca", interventoId: "a" });

  it("i motivi si leggono solo da un rifiuto vero: qualunque altro errore resta com'è", () => {
    expect(problemiDelRifiuto(rifiuto([ferie, problema({ tipo: "assenza_oraria", bloccante: false })]))).toEqual([ferie]);
    for (const altro of [null, new Error("rete"), rifiuto([ferie], "PT409"), rifiuto("non è JSON"), rifiuto({ tipo: "assenza" }), rifiuto([]), rifiuto([{ ...ferie, giaPresente: true }]), { code: "22023" }])
      expect(problemiDelRifiuto(altro)).toBeNull();
  });
  it("col nome della persona e del lavoro; senza nome la frase regge lo stesso", () => {
    expect(etichettaProblema(ferie, nomeDi)).toBe("lun 21 dic: Luca Bianchi assente o a riposo");
    expect(etichettaProblema(ferie)).toBe("lun 21 dic: persona assente o a riposo");
    expect(etichettaProblema(problema({ tipo: "assenza_oraria", personaId: "luca" }), nomeDi)).toBe("lun 21 dic: Luca Bianchi ha un'assenza a ore: verifica la fascia di lavoro");
    expect(etichettaProblema(problema({ tipo: "mai_visto" }))).toBe("lun 21 dic: programmazione da verificare");
    expect(elencoProblemi([ferie], [giornata("2026-12-21", lavoro())], nomeDi)).toBe("lun 21 dic: Luca Bianchi assente o a riposo («Via Tigli»)");
  });
  it("un problema che c'era già non ferma il salvataggio; uno nuovo sì", async () => {
    expect([ferie, { ...ferie, giaPresente: true }, { ...ferie, bloccante: false }].map(fermaIlSalvataggio)).toEqual([true, false, false]);
    const chiamate: string[] = [];
    const db = (problemi: ProblemaGiornate[]) => ({ rpc: async (nome: string) => {
      chiamate.push(nome);
      return { data: nome === "programmazione_verifica_giorni" ? { versioni: { "2026-12-21": 3 }, problemi, precedenti: {} } : { versioni: { "2026-12-21": 4 }, giaApplicata: false }, error: null as unknown };
    } });
    await expect(salvaGiornate(db([{ ...ferie, giaPresente: true }]), "azienda", [giornata("2026-12-21", lavoro())])).resolves.toMatchObject({ versioni: { "2026-12-21": 4 } });
    expect(chiamate).toEqual(["programmazione_verifica_giorni", "programmazione_salva_giorni"]);
    await expect(salvaGiornate(db([ferie]), "azienda", [giornata("2026-12-21", lavoro())], { nomeDi })).rejects.toThrow("Nessuna giornata modificata. lun 21 dic: Luca Bianchi assente o a riposo («Via Tigli»)");
    expect(chiamate).toHaveLength(3);
  });
  it("rifiutato al salvataggio: l'errore a parole porta con sé i motivi, per poter proseguire senza chi manca", async () => {
    const db = { rpc: async () => ({ data: null as unknown, error: rifiuto([ferie]) }) };
    const errore = await salvaGiornate(db, "azienda", [giornata("2026-12-21", lavoro())], { versioni: { "2026-12-21": 3 } }).catch((e: unknown) => e);
    expect((errore as Error).message).toBe("Nessuna giornata modificata. lun 21 dic: persona assente o a riposo («Via Tigli»)");
    expect(problemiDelRifiuto(errore)).toEqual([ferie]);
  });
});

describe("orari sbagliati e fini non indicate (PRG-14)", () => {
  const ore = (inizio: string | null, fine: string | null, x: Partial<Intervento> = {}) => lavoro({ inizio, fine, ...x });
  const senza = new Set<string>();
  const elenco = new Map(["luca", "mario"].map((id): [string, PersonaGiorno] => [id, { id, nome: NOMI[id], cognome: "", colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null }]));
  const mezzi = new Map<string, MezzoGiorno>([["furgone", { id: "furgone", nome: "Furgone", targa: null, orderId: null, attrezzatura: false }]]);
  type Prontezza = Parameters<typeof controlliPubblicazione>[5];
  const controlla = (g: Giornata, prontezza: unknown = { tigli: { completa: true, motivi: [] } }) => controlliPubblicazione(g, avvisi(g, senza), elenco, mezzi, () => null, prontezza as Prontezza);

  it.each<[string | null, string | null, ReturnType<typeof orarioSbagliato>]>([
    ["14:00", "09:00", "fine_prima"], ["08:00", "08:00", "fine_prima"], ["22:00", "00:00", "fine_prima"], [null, "12:00", "senza_inizio"],
    ["22:00", "24:00", null], ["08:00", "17:00", null], ["08:00", null, null], [null, null, null],
  ])("%s – %s → %s", (inizio, fine, atteso) => {
    expect(orarioSbagliato({ inizio, fine })).toBe(atteso);
    const suoi = avvisi(giornata("2026-12-21", ore(inizio, fine)), senza).filter((a) => a.tipo === "orario");
    expect(suoi).toEqual(atteso ? [{ tipo: "orario", interventoId: "a", errore: atteso }] : []);
  });

  it("14–09 ferma la pubblicazione, e lo si legge una volta sola", () => {
    const g = giornata("2026-12-21", ore("14:00", "09:00"));
    const motivo = { codice: "preflight_orario_non_valido", fonte: "risorse", livello: "blocco", testo: "Orario da correggere" };
    const esiti = controlla(g, { tigli: { completa: true, motivi: [motivo] } });
    expect(esiti.filter((c) => c.blocco)).toEqual([{ id: "a", blocco: true, testo: "Via Tigli · La fine viene prima dell’inizio" }]);
    expect(esiti.some((c) => c.testo.includes("Orario da correggere"))).toBe(false);
    // Se la pagina non l'ha già detto, il motivo del server resta.
    const giusta = giornata("2026-12-21", ore("08:00", "09:00"));
    expect(controlla(giusta, { tigli: { completa: true, motivi: [motivo] } })).toContainEqual({ id: "a", blocco: true, testo: expect.stringContaining("Orario da correggere") });
  });

  it.each<[string, Partial<Intervento>, number]>([
    ["cantiere dalle 8", { inizio: "08:00", fine: null }, 17 * 60], ["cantiere dalle 16", { inizio: "16:00", fine: null }, 18 * 60], ["cantiere dalle 20", { inizio: "20:00", fine: null }, 21 * 60],
    ["cantiere dalle 12:30", { inizio: "12:30", fine: null }, 17 * 60], ["sopralluogo dalle 8", { tipo: "sopralluogo", inizio: "08:00", fine: null }, 9 * 60], ["assistenza dalle 14", { tipo: "manutenzione", inizio: "14:00", fine: null }, 15 * 60],
    ["fine indicata", { inizio: "08:00", fine: "10:30" }, 10 * 60 + 30], ["fine a mezzanotte", { inizio: "22:00", fine: "24:00" }, 24 * 60], ["fine sbagliata: come se mancasse", { inizio: "14:00", fine: "09:00" }, 16 * 60],
  ])("%s: finisce, per il disegno e per gli avvisi, al minuto giusto", (_nome, x, minuti) => {
    expect(finePrevista(lavoro(x))).toBe(minuti);
  });

  it("dalle 08:00 senza fine e dalle 10 alle 12, stessa persona e stesso mezzo: è un avviso, non un blocco", () => {
    const lungo = ore("08:00", null, { mezzi: ["furgone"] }), corto = ore("10:00", "12:00", { id: "b", titolo: "Via Olmi", mezzi: ["furgone"] });
    expect(siSovrappongono(lungo, corto)).toBe(true);
    expect(siSovrappongonoDiSicuro(lungo, corto)).toBe(false);
    const g = giornata("2026-12-21", lungo, corto);
    const doppi = avvisi(g, senza).filter((a) => "interventi" in a);
    expect(doppi).toHaveLength(3);
    for (const a of doppi) expect(a).toMatchObject({ presunto: true, interventi: ["a", "b"] });
    const esiti = controlla(g).filter((c) => c.testo.includes("sovrapposizione"));
    expect(esiti).toHaveLength(3);
    expect(esiti.every((c) => !c.blocco && c.testo.includes("manca un’ora di fine"))).toBe(true);
  });
  it("con le due fini indicate, o con la prima ora già in comune, resta un blocco", () => {
    for (const lungo of [ore("08:00", "11:00"), ore("09:30", null)]) {
      const g = giornata("2026-12-21", lungo, ore("10:00", "12:00", { id: "b" }));
      const doppi = avvisi(g, senza).filter((a) => "interventi" in a);
      expect(doppi).toHaveLength(2);
      for (const a of doppi) expect(a).not.toHaveProperty("presunto");
      const sovrapposti = controlla(g).filter((c) => c.testo.includes("sovrapposizione"));
      expect(sovrapposti).toHaveLength(2);
      expect(sovrapposti.every((c) => c.blocco)).toBe(true);
    }
  });
  it("un sopralluogo senza fine dura un'ora: alle 10 la persona è già libera", () => {
    expect(avvisi(giornata("2026-12-21", ore("08:00", null, { tipo: "sopralluogo" }), ore("10:00", "12:00", { id: "b" })), senza).filter((a) => "interventi" in a)).toEqual([]);
  });
  it("nella prontezza del cantiere: il doppio solo possibile non copre quello certo", () => {
    const g = giornata("2026-12-21", ore("08:00", null), ore("10:00", "12:00", { id: "b" }), ore("11:00", "13:00", { id: "c" }));
    const motivi = motiviRisorseNative("tigli", g, [], []).filter((m) => m.codice.startsWith("piano_doppio_persona"));
    expect(new Set(motivi.map((m) => `${m.codice} ${m.livello}`))).toEqual(new Set(["piano_doppio_persona blocco", "piano_doppio_persona_presunto verifica"]));
    // L'orario sbagliato lo porta già la verifica del server: qui non si ripete.
    expect(motiviRisorseNative("tigli", giornata("2026-12-21", ore("14:00", "09:00")), [], []).map((m) => m.codice)).toEqual([]);
  });
  it("allungando un blocco senza fine si parte da dove è disegnato", () => {
    expect(cambiaDurata(ore("08:00", null), 60)).toEqual({ fine: "18:00" });
    expect(cambiaDurata(ore("08:00", null, { tipo: "sopralluogo" }), 30)).toEqual({ fine: "09:30" });
    expect(cambiaDurata(ore("14:00", "09:00"), -60)).toEqual({ fine: "15:00" });
  });
  it("due lavori sulla stessa commessa, uno senza fine, restano due", () => {
    const mattina = ore("08:00", null, { id: "x" });
    expect(unisciIntervento(giornata("2026-12-21", mattina), ore("14:00", "17:00", { id: "y" })).interventi.map((i) => i.inizio)).toEqual(["08:00", "14:00"]);
  });
  it("un turno di notte non si ferma per un lavoro senza ora di fine; si ferma per uno certo", () => {
    const sera = lavoro({ inizio: "08:00", fine: "17:00" });
    const oggi = giornata("2026-12-21", sera);
    const dopo = (x: Partial<Intervento>) => giornata("2026-12-22", lavoro({ id: "d", orderId: "olmi", titolo: "Via Olmi", ...x }));
    expect(creaTurno(oggi, dopo({ inizio: "06:30", fine: null }), sera, "22:00", "06:00", false).map((g) => g.giorno)).toEqual(["2026-12-21", "2026-12-22"]);
    expect(() => creaTurno(oggi, dopo({ inizio: "05:30", fine: null }), sera, "22:00", "06:00", false)).toThrow(/Persona/);
  });
});

it("le date delle prove sono quelle che dicono di essere", () => {
  expect([VIGILIA, "2026-12-25", "2027-01-01", "2027-01-06"].map((g) => new Date(`${g}T12:00:00Z`).getUTCDay())).toEqual([4, 5, 5, 3]);
  expect(spostaGiorno(VIGILIA, 1)).toBe("2026-12-25");
});
