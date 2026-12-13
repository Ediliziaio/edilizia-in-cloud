import { describe, expect, it } from "vitest";
import { conCoseDaFare, righeRiepilogoGiornata, testoRiepilogoGiornata, type DatiRiepilogoGiornata } from "@/lib/programmazione/riepilogoGiornata";
import type { Intervento, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";
const intervento = (id: string, extra: Partial<Intervento> = {}): Intervento => ({ id, tipo: "commessa", orderId: id, codice: "C-01", titolo: "Posa del materiale", indirizzo: "Via di prova", faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...extra });
const persona: PersonaGiorno = { id: "persona", nome: "Anna", cognome: "Bianchi", colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null, telefono: "3390000000", costoOrario: 99 };
const mezzo: MezzoGiorno = { id: "mezzo", nome: "Furgone", targa: "TEST", orderId: null };
const input = (interventi: Intervento[]): DatiRiepilogoGiornata => ({ giornata: { giorno: "2026-12-04", interventi }, titolo: "venerdì 4 dicembre", personaDi: new Map([[persona.id, persona]]), mezzoDi: new Map([[mezzo.id, mezzo]]) });

describe("riepilogo autorizzato della programmazione", () => {
  it("ordina come il piano e conserva orari e momenti senza mutare la giornata", () => {
    const dati = input([intervento("dopo", { momento: "dopo" }), intervento("ora", { inizio: "09:00", fine: "11:00" }), intervento("prima", { momento: "prima" })]);
    const prima = JSON.stringify(dati.giornata);
    expect(righeRiepilogoGiornata(dati).map(r => [r.id, r.orario])).toEqual([["prima", "Prima del cantiere"], ["ora", "09:00–11:00"], ["dopo", "Dopo il cantiere"]]);
    expect(JSON.stringify(dati.giornata)).toBe(prima);
  });
  it("include nomi completi, capo, mezzi, esterni, note e sole cose da fare del giorno", () => {
    const dati = input([intervento("oggi", { persone: ["persona"], capoId: "persona", mezzi: ["mezzo"], esterni: ["esterno"], note: "Portare i campioni\nCitofonare prima" })]);
    dati.esternoDi = new Map([["esterno", { nome: "Squadra impianti" }]]);
    dati.coseDaFare = new Map([["oggi", ["Scaricare i pannelli", "Fissare i pannelli", "Scaricare i pannelli"]], ["altro-giorno", ["Indicazione riservata fuori ambito"]]]);
    const testo = testoRiepilogoGiornata(dati);
    expect(testo).toContain("Anna Bianchi (capocantiere)"); expect(testo).toContain("Mezzi: Furgone"); expect(testo).toContain("Squadra impianti");
    expect(testo).toContain("Portare i campioni\nCitofonare prima"); expect(testo.match(/Scaricare i pannelli/g)).toHaveLength(1);
    expect(testo).not.toContain("Indicazione riservata fuori ambito"); expect(testo).toContain("2026-12-04");
  });
  it("non esporta telefoni, costi, targhe o identificativi tecnici", () => {
    const testo = testoRiepilogoGiornata(input([intervento("id-segreto", { persone: ["persona"], mezzi: ["mezzo"] })]));
    for (const vietato of ["3390000000", "99", "TEST", "id-segreto"]) expect(testo).not.toContain(vietato);
  });
  it("non inventa nomi per riferimenti assenti e non rivela i loro ID", () => {
    const testo = testoRiepilogoGiornata(input([intervento("a", { persone: ["privato-p"], mezzi: ["privato-m"], esterni: ["privato-e"] })]));
    expect(testo).toContain("Persona non disponibile"); expect(testo).toContain("Mezzo non disponibile"); expect(testo).toContain("Squadra esterna non disponibile"); expect(testo).not.toContain("privato-");
  });
  it("mantiene l'avviso sulle fonti nel testo e distingue una giornata vuota", () => {
    const dati = input([]); dati.avvisoFonti = "Cose da fare da verificare: fonti non disponibili.";
    expect(testoRiepilogoGiornata(dati)).toContain(dati.avvisoFonti); expect(testoRiepilogoGiornata(dati)).toContain("Nessun intervento nella giornata.");
  });
  it("aggiunge indicazioni ai messaggi esistenti senza cambiare note o assegnazioni originali", () => {
    const originale = intervento("a", { note: "Nota originale", persone: ["persona"] });
    const arricchiti = conCoseDaFare([originale], new Map([["a", ["Misurare", "", " Misurare "]]]));
    expect(arricchiti[0].note).toBe("Nota originale\n\nDa fare:\n- Misurare"); expect(originale.note).toBe("Nota originale"); expect(arricchiti[0].persone).toEqual(originale.persone);
  });
});
