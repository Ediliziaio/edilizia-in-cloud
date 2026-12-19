import { describe, expect, it } from "vitest";
import { linkNavigatore, messaggiCapisquadra, senzaCaposquadra, testoGruppoWhatsApp, type DatiRiepilogoGiornata } from "@/lib/programmazione/riepilogoGiornata";
import type { Intervento, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";

const persona = (id: string, nome: string, cognome: string, telefono: string | null = null) =>
  ({ id, nome, cognome, colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null, telefono }) as unknown as PersonaGiorno;
const intervento = (id: string, titolo: string, extra: Partial<Intervento> = {}): Intervento =>
  ({ id, tipo: "commessa", orderId: id, codice: `C-${id}`, titolo, indirizzo: "Via Roma 1, Milano", faseId: null, inizio: "07:30", fine: null, persone: [], capoId: null, mezzi: [], note: null, ...extra });

const dati: DatiRiepilogoGiornata = {
  giornata: { giorno: "2026-12-14", interventi: [
    intervento("a", "Famiglia Colombo", { persone: ["m", "l"], capoId: "m", mezzi: ["f"], note: "Portare le scatole" }),
    intervento("b", "Condominio Aurora", { persone: ["s"], inizio: "08:00" }),
    intervento("c", "Villa Sormani", { persone: ["m"], capoId: "m", inizio: "14:00" }),
  ] },
  titolo: "Lunedì 14 dicembre",
  personaDi: new Map([["m", persona("m", "Marco", "Rossi", "333 1234567")], ["l", persona("l", "Luca", "Bianchi")], ["s", persona("s", "Sergio", "Neri")]]),
  mezzoDi: new Map([["f", { id: "f", nome: "Fiat Ducato", targa: null, orderId: null } as MezzoGiorno]]),
  coseDaFare: new Map([["a", ["Impianti elettrici"]]]),
};

describe("messaggi del riepilogo", () => {
  it("il messaggio per il gruppo ha un blocco per cantiere, capo in grassetto, navigatore, mezzi, cose da fare e note", () => {
    const t = testoGruppoWhatsApp(dati);
    expect(t).toContain("*📋 Programma di Lunedì 14 dicembre*");
    expect(t).toContain("*1. Famiglia Colombo* (C-a)");
    expect(t).toContain("👷 Capo: *Marco Rossi* · con Luca Bianchi");
    expect(t).toContain(linkNavigatore("Via Roma 1, Milano"));
    expect(t).toContain("🚚 Fiat Ducato");
    expect(t).toContain("🔨 Da fare: Impianti elettrici");
    expect(t).toContain("📝 Portare le scatole");
    expect(t.indexOf("Famiglia Colombo")).toBeLessThan(t.indexOf("Condominio Aurora"));
  });
  it("un messaggio per caposquadra, con tutti i suoi cantieri e il telefono per WhatsApp", () => {
    const m = messaggiCapisquadra(dati);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ personaId: "m", nome: "Marco Rossi", telefono: "333 1234567", cantieri: 2 });
    expect(m[0].testo).toContain("Ciao Marco");
    expect(m[0].testo).toContain("*Famiglia Colombo*");
    expect(m[0].testo).toContain("*Villa Sormani*");
    expect(m[0].testo).toContain("👷 Con te: Luca Bianchi");
    expect(m[0].testo).not.toContain("Condominio Aurora");
  });
  it("segnala i cantieri con persone ma senza capo", () => {
    expect(senzaCaposquadra(dati.giornata).map((i) => i.titolo)).toEqual(["Condominio Aurora"]);
  });
});
