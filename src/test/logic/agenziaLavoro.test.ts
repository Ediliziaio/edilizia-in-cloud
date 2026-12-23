import { describe, expect, it } from "vitest";
import { avanzamento, confronti, gruppiAttivita, intervalloLead, leggiNumero, linkAttivita, mediaPerCliente, nomePeriodo, passiImbuto, passoMese, perche, segnaliCampagna,
  type AttivitaAgenzia, type CampagnaClienti, type DatiReport, type LeadAgenzia, type Obiettivi } from "@/lib/agenzia/lavoro";

const pulito = (t: string) => t.replace(/\u00a0/g, " ");
const campagna = (c: Partial<CampagnaClienti>): CampagnaClienti => ({ company_id: "a", azienda: "Alfa", chiave: "1", campagna: "Tetti", canale: "meta", notorieta: false, lead: 10, lead_prec: 10, vendite: 0, valore: 0, spesa: 200, spesa_prec: 200, ultima_spesa: null, ...c });
const numeri = (c = {}) => ({ lead: 0, appuntamenti: 0, vendite: 0, valore_vendite: 0, spesa_meta: 0, spesa_google: 0, spesa_altro: 0, ...c });
const nessuno: Obiettivi = { lead: null, costo_lead: null, budget: null, vendite: null };
const misura = (c: object, o: object, dal = "2026-12-01", al = "2026-12-16") => avanzamento(numeri(c), { ...nessuno, ...o }, dal, al)[0];

describe("lead", () => {
  it("il periodo di partenza è 30 giorni compreso oggi, anche a cavallo del mese", () => {
    expect(intervalloLead(null, new Date(2026, 11, 2))).toEqual({ periodo: "30", dal: "2026-11-03", al: "2026-12-02" });
    expect(intervalloLead("inventato", new Date(2026, 11, 2)).periodo).toBe("30");
  });
  it("dice perché il lead aspetta: mai contattato, oppure ha scritto lui", () => {
    const adesso = Date.parse("2026-12-16T12:00:00Z");
    const l = { stato: "senza_risposta", creato: "2026-12-13T12:00:00Z", ha_scritto: null } as LeadAgenzia;
    expect(perche(l, adesso)).toBe("Arrivato da 3 giorni, nessuno l’ha contattato");
    expect(perche({ ...l, ha_scritto: "2026-12-15T06:00:00Z" }, adesso)).toBe("Ha scritto da 30 ore e aspetta risposta");
  });
});

describe("campagne da guardare", () => {
  it("spesa senza lead: si avvisa solo quando la spesa basta per giudicare", () => {
    expect(segnaliCampagna(campagna({ lead: 0, spesa: 40 }), 30, null)).toEqual([]);
    expect(segnaliCampagna(campagna({ lead: 0, spesa: 60 }), 30, null)[0].grave).toBe(true);
  });
  it("notorietà e campagne senza spesa non si giudicano sui lead", () => {
    expect(segnaliCampagna(campagna({ notorieta: true, lead: 0, spesa: 900 }), 30, 20)).toEqual([]);
    expect(segnaliCampagna(campagna({ lead: 0, spesa: null }), 30, 20)).toEqual([]);
  });
  it("con l'obiettivo si confronta con l'obiettivo, senza con la media del cliente", () => {
    expect(pulito(segnaliCampagna(campagna({ lead: 5, spesa: 200, spesa_prec: null }), 30, 100)[0].testo)).toBe("Costo per lead 40,00 €, l’obiettivo è 30,00 €");
    expect(segnaliCampagna(campagna({ lead: 5, spesa: 200, spesa_prec: null }), null, 20)[0].testo).toContain("media del cliente");
  });
  it("la media del cliente esclude la notorietà e non divide per zero", () => {
    expect(mediaPerCliente([campagna({}), campagna({ notorieta: true, spesa: 1000, lead: 0 }), campagna({ company_id: "b", lead: 0 })])).toEqual(new Map([["a", 20]]));
  });
});

describe("obiettivi", () => {
  it("legge i numeri scritti all'italiana e riconosce quelli sbagliati", () => {
    expect([leggiNumero("1.250,50 €"), leggiNumero("1250.5"), leggiNumero("1.200"), leggiNumero(" ")]).toEqual([1250.5, 1250.5, 1200, null]);
    expect([leggiNumero("-3"), leggiNumero("dieci")]).toEqual([NaN, NaN]);
  });
  it("un intervallo che non è un mese solo non ha avanzamento", () => {
    expect(passoMese("2026-11-15", "2026-12-16")).toBeNull();
    expect(misura({ lead: 10 }, { lead: 20 }, "2026-11-15", "2026-12-16")).toBeUndefined();
    expect(passoMese("2028-02-01", "2028-02-29")).toEqual({ fatti: 29, totali: 29, chiuso: true });
  });
  it("budget: superato, sforamento in arrivo, speso poco, mai un costo zero", () => {
    expect(pulito(misura({ spesa_meta: 1100 }, { budget: 1000 }).testo)).toBe("Budget superato di 100,00 €");
    expect(misura({ spesa_meta: 800 }, { budget: 1000 }).esito).toBe("attenzione");
    expect(misura({ spesa_meta: 500 }, { budget: 1000 }).esito).toBe("bene");
    expect(misura({}, { budget: 1000 })).toMatchObject({ fatto: null, testo: "Nessuna spesa registrata" });
  });
  it("nei primi giorni non si fanno previsioni, a mese chiuso si dice quanti ne mancano", () => {
    expect(misura({ lead: 1 }, { lead: 60 }, "2026-12-01", "2026-12-03").esito).toBe("presto");
    expect(misura({ lead: 40 }, { lead: 60 }, "2026-11-01", "2026-11-30")).toMatchObject({ esito: "fuori", testo: "Ne sono mancati 20", previsione: null });
  });
  it("spesa senza lead è fuori dal tetto del costo per lead", () => {
    expect(misura({ spesa_meta: 90 }, { costo_lead: 30 })).toMatchObject({ esito: "fuori", fatto: null });
    expect(misura({ spesa_meta: 90, lead: 4 }, { costo_lead: 30 })).toMatchObject({ esito: "bene", fatto: 22.5 });
  });
});

describe("report", () => {
  const i = (lead: number, vendite: number) => ({ lead, contattati: lead, appuntamenti: 0, preventivi: 0, vendite, persi: 0 });
  it("imbuto: quote sui lead arrivati, nessun confronto se prima non c'erano lead", () => {
    const passi = passiImbuto(i(20, 5), i(0, 0));
    expect(passi[4]).toMatchObject({ n: 5, quota: 0.25, quotaPrima: null });
    expect(passiImbuto(i(0, 0), i(0, 0))[0].quota).toBe(0);
  });
  it("confronto: spendere di più non è né meglio né peggio, un lead meno caro è meglio", () => {
    const r = confronti({ cliente: numeri({ lead: 20, spesa_meta: 200 }), prima: numeri({ lead: 10, spesa_meta: 150 }) } as unknown as DatiReport);
    expect(r.find((x) => x.titolo === "Spesa pubblicitaria")).toMatchObject({ delta: 33, meglio: null });
    expect(r.find((x) => x.titolo === "Costo per lead")).toMatchObject({ adesso: 10, prima: 15, meglio: true });
    expect(r.find((x) => x.titolo === "Costo per vendita")).toMatchObject({ adesso: null, delta: null });
  });
  it("un mese intero ha il suo nome, il resto le date", () => {
    expect(nomePeriodo("2026-11-01", "2026-11-30")).toBe("novembre 2026");
    expect(nomePeriodo("2026-12-01", "2026-12-16")).toBe("01/12/2026 – 16/12/2026");
  });
});

it("le attività si dividono per scadenza senza perderne nessuna", () => {
  const a = ["2026-12-15", "2026-12-16", "2026-12-23", "2026-12-24", null].map((scadenza, i) => ({ id: `${i}`, scadenza }) as AttivitaAgenzia);
  expect(gruppiAttivita(a, new Date(2026, 11, 16)).map((g) => [g.titolo, g.righe.length])).toEqual([["In ritardo", 1], ["Oggi", 1], ["Prossimi 7 giorni", 1], ["Più avanti", 1], ["Senza scadenza", 1]]);
  expect(linkAttivita("a", "Rivedere «Tetti & C.»")).toContain("titolo=Rivedere+%C2%ABTetti+%26+C.%C2%BB");
});
