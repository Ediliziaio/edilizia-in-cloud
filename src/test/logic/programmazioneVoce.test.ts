/** Programmare a voce dal telefono: quello che si dice diventa un lavoro compilato, senza indovinare. */
import { describe, expect, it } from "vitest";
import type { PersonaGiorno } from "@/lib/programmazione/giornata";
import { correggiPersone, capisci } from "@/lib/programmazione/voce";

const p = (id: string, nome: string, cognome: string): PersonaGiorno => ({ id, nome, cognome, colore: null, mansione: null, operaio: true, ruolo: "operaio" as const, squadraId: null, previstoOrderId: null, assenza: null });
const c = (id: string, cliente: string, indirizzo = "", descrizione = "", chiusa = false) => ({ id, codice: null as string | null, cliente, descrizione, indirizzo, inizio: null as string | null, chiusa });
const catalogo = {
  persone: [p("luca", "Luca", "Marchetti"), p("ion", "Ion", "Popa"), p("andrea", "Andrea", "Colombo"), p("marco1", "Marco", "Verdi"), p("marco2", "Marco", "Bruni"), p("rossi", "Karim", "Rossi")],
  squadre: [{ id: "s1", nome: "Squadra Colombo", colore: null as string | null, responsabileId: "andrea", componenti: ["andrea", "ion"] }],
  mezzi: [{ id: "f1", nome: "Furgone 1", targa: "AB123CD", orderId: null as string | null }, { id: "f2", nome: "Furgone 2", targa: null, orderId: null }, { id: "gru", nome: "Autocarro gru", targa: null, orderId: null }],
  commesse: [c("mariani", "Mariani", "Via Garibaldi 43, Bergamo", "Rifacimento copertura"), c("rossi", "Roberto Rossi", "Via Manzoni 99, Lodi", "Sostituzione infissi"), c("rizzo", "Valentina Rizzo", "Corso Italia 33, Crema"), c("marino", "Valentina Marino", "Corso Italia 113, Crema"), c("chiuso", "Bianchi", "", "", true)],
};
// Venerdì 25 dicembre 2026.
const oggi = "2026-12-25";
const lavorativo = (g: string) => ![0, 6].includes(new Date(`${g}T12:00:00Z`).getUTCDay());
const di = (t: string) => capisci(t, catalogo, oggi, lavorativo);
const id = (x: { id: string }[]) => x.map((y) => y.id);

describe("programmare a voce", () => {
  it("la frase completa compila tutto", () => {
    const r = di("Domani Luca e Ion da Mariani, dalle 8 alle 12, con il furgone 1. Portare le tegole nuove.");
    expect(r).toMatchObject({ giorni: ["2026-12-26"], inizio: "08:00", fine: "12:00", persone: ["luca", "ion"], mezzi: ["f1"], nota: "Portare le tegole nuove", incerti: [] });
    expect(id(r.cantieri)).toEqual(["mariani"]);
  });
  it("«da Rossi» è il cliente, «Rossi va da…» è l'operaio", () => {
    expect(di("lunedì Luca da Rossi")).toMatchObject({ persone: ["luca"], giorni: ["2026-12-28"] });
    expect(id(di("lunedì Luca da Rossi").cantieri)).toEqual(["rossi"]);
    const r = di("lunedì Rossi va da Mariani");
    expect(r.persone).toEqual(["rossi"]); expect(id(r.cantieri)).toEqual(["mariani"]);
  });
  it("ore dette a parole, mezze ore e pomeriggio", () => {
    expect(di("domani alle otto e mezza da Mariani")).toMatchObject({ inizio: "08:30", fine: "17:00" });
    expect(di("domani dalle due alle cinque da Mariani")).toMatchObject({ inizio: "14:00", fine: "17:00" });
    expect(di("domani alle 3 del pomeriggio da Mariani")).toMatchObject({ inizio: "15:00", fine: "17:00" });
    expect(di("domani mattina da Mariani")).toMatchObject({ inizio: "08:00", fine: "12:00" });
    expect(di("domani da Mariani dalle 7.30 a mezzogiorno")).toMatchObject({ inizio: "07:30", fine: "12:00" });
    expect(di("domani da Mariani")).toMatchObject({ inizio: null, fine: null });
  });
  it("più giorni: da lunedì a mercoledì, elenco, date, per tre giorni, settimana prossima", () => {
    const tre = ["2026-12-28", "2026-12-29", "2026-12-30"];
    expect(di("da lunedì a mercoledì Luca da Mariani").giorni).toEqual(tre);
    expect(di("dal 28 al 30 dicembre Luca da Mariani").giorni).toEqual(tre);
    expect(di("lunedì e mercoledì Luca da Mariani").giorni).toEqual([tre[0], tre[2]]);
    expect(di("da lunedì per tre giorni Luca da Mariani").giorni).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
    expect(di("la settimana prossima Luca da Mariani").giorni).toEqual([...tre, "2026-12-31", "2027-01-01"]);
    expect(di("il 7 gennaio Luca da Mariani").giorni).toEqual(["2027-01-07"]);
    expect(di("Luca da Mariani").giorni).toEqual([]);
  });
  it("due persone o due cantieri possibili: si chiede, non si indovina", () => {
    const r = di("domani Marco da Valentina col furgone");
    expect(r.persone).toEqual([]); expect(r.mezzi).toEqual([]);
    expect(r.incerti).toEqual(["furgone", "Marco"]);
    expect(id(r.cantieri).sort()).toEqual(["marino", "rizzo"]);
    expect(di("domani Marco Bruni da Mariani").persone).toEqual(["marco2"]);
  });
  it("la squadra, e chi resta fuori", () => {
    expect(di("domani la squadra di Colombo da Mariani").persone).toEqual(["andrea", "ion"]);
    expect(di("domani squadra Colombo senza Ion da Mariani").persone).toEqual(["andrea"]);
  });
  it("il cantiere si trova anche dalla via; chiuso o sconosciuto non si propone ma si cerca", () => {
    expect(id(di("domani Luca in via Garibaldi").cantieri)).toEqual(["mariani"]);
    expect(di("domani Luca da Bianchi")).toMatchObject({ cantieri: [], cerca: "bianchi", persone: ["luca"] });
  });
  it("un nome somigliante non manda nessuno in cantiere", () => {
    expect(di("domani Lucia da Mariani").persone).toEqual([]);
  });
});

describe("cantiere giusto, o si chiede (31/12/2026)", () => {
  const con = (...x: [string, string, string, string][]) => ({ ...catalogo, commesse: x.map(([codice, cliente, indirizzo, descrizione]) => ({ ...c(codice, cliente, indirizzo, descrizione), codice })) });
  const verdi = con(["C-455", "Famiglia Verdi", "Via Roma 5, Bergamo", "Rifacimento bagno"], ["C-456", "Famiglia Verdi", "Via Roma 5, Bergamo", "Sostituzione serramenti"], ["DEMO2-0147", "Stefano Verdi", "Via Garibaldi 103", "Tetto"], ["D-0312", "Roberto Rossi", "Via Verdi 67", "Tetto"]);
  const v = (t: string) => capisci(t, verdi, oggi, lavorativo);
  it.each([["domani Andrea al cantiere C-456 dalle 8 alle 12", "C-456"], ["domani Andrea commessa C 455", "C-455"], ["domani Andrea, c456", "C-456"], ["domani Andrea al cantiere 147", "DEMO2-0147"], ["domani Andrea demo2 0147", "DEMO2-0147"], ["domani Andrea alla commessa numero 312", "D-0312"]])("«%s» è %s", (t, atteso) => {
    const r = v(t);
    expect(id(r.cantieri)).toEqual([atteso]); expect(r).toMatchObject({ giorni: ["2026-12-26"], persone: ["andrea"], dubbio: false });
  });
  it("il numero non mangia orario e giorno, e l'orario non diventa un numero", () => {
    expect(v("il 7 gennaio Andrea cantiere C-456 dalle 8 alle 12")).toMatchObject({ giorni: ["2027-01-07"], inizio: "08:00", fine: "12:00", codice: "456" });
    expect(v("domani Andrea da Rossi dalle 14 alle 17")).toMatchObject({ codice: null, inizio: "14:00", fine: "17:00" });
    expect(v("domani Andrea in via Roma 123").codice).toBeNull();
  });
  it("un numero che non c'è non diventa un altro cantiere", () => {
    expect(v("domani Andrea al cantiere C-999 da Verdi")).toMatchObject({ cantieri: [], cerca: "999", parola: "999" });
  });
  it("tre Verdi: si chiede quale; con la descrizione detta si trova", () => {
    expect(id(v("domani Andrea alla famiglia Verdi").cantieri).sort()).toEqual(["C-455", "C-456", "DEMO2-0147"]);
    expect(id(v("domani Andrea a fare i serramenti da Verdi").cantieri)).toEqual(["C-456"]);
    expect(v("domani Andrea alla famiglia Verdi").parola).toBe("verdi");
  });
  it("il cognome c'è ma il nome no: è un dubbio, non una certezza", () => {
    const r = v("domani Andrea da Stefano Rossi");
    expect(id(r.cantieri).sort()).toEqual(["D-0312", "DEMO2-0147"]); expect(r.dubbio).toBe(true); expect(r.persone).toEqual(["andrea"]);
    expect(di("domani Luca da Stefano Mariani")).toMatchObject({ dubbio: true, cantieri: [{ id: "mariani" }] });
    expect(v("domani Andrea da Roberto Rossi").dubbio).toBe(false);
    expect(v("domani Andrea da Rossi").dubbio).toBe(false);
  });
});

describe("correggere le persone a voce", () => {
  const leggi = (p: string) => ["andrea", "sara", "luca"].filter((n) => p.toLowerCase().includes(n));
  it.each([
    ["Andrea e Sara", ["luca"], ["andrea", "sara"]],
    ["aggiungi Sara", ["andrea"], ["andrea", "sara"]],
    ["anche Sara", ["andrea"], ["andrea", "sara"]],
    ["togli Andrea", ["andrea", "sara"], ["sara"]],
    ["Togli Andrea e metti Luca", ["andrea", "sara"], ["sara", "luca"]],
    ["Luca al posto di Andrea", ["andrea", "sara"], ["sara", "luca"]],
    ["dalle 14 alle 17", ["andrea"], ["andrea"]],
  ])("«%s»", (detto, prima, dopo) => expect(correggiPersone(prima, detto, leggi)).toEqual(dopo));
});
