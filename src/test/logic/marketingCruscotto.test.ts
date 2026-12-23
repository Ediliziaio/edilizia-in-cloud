/**
 * Cruscotto → Marketing (23/12/2026): i conti che la pagina fa sui dati letti.
 * Una lista sola di cose da fare, il percorso dei lead, da dove arrivano, le fasi, le persone.
 */
import { describe, expect, it } from "vitest";
import {
  indirizzoLead,
  canaliInFila, daFareMarketing, fasiInFila, passiDelPercorso, righeCommerciali,
  type DaFareMarketing, type PersonaAttiva,
} from "@/lib/cruscotto/marketing";
import { quotaPresenti } from "@/lib/kpi/presenze";

const t = (testo: string, valori?: Record<string, string | number>) =>
  testo.replace(/\{(\w+)\}/g, (_, k) => String(valori?.[k] ?? `{${k}}`));
const ADESSO = new Date("2026-12-23T10:00:00+01:00");
const tutto = { lead: true, appuntamenti: true, preventivi: true, opportunita: true };

const niente: DaFareMarketing = {
  lead_da_contattare: { totale: 0, voci: [] },
  appuntamenti_da_esitare: { totale: 0, voci: [] },
  preventivi_in_attesa: { totale: 0, valore: 0, voci: [] },
  opportunita_ferme: { totale: 0, valore: 0, voci: [] },
};
const pieno: DaFareMarketing = {
  lead_da_contattare: {
    totale: 12,
    voci: [
      { id: "l1", nome: "Mario Rossi", fonte: "Facebook", arrivato_il: "2026-12-14T09:00:00+01:00", commerciale: null },
      { id: "l2", nome: null, fonte: null, arrivato_il: "2026-12-23T06:00:00+01:00", commerciale: null },
      { id: "l3", nome: "Anna Bianchi", fonte: null, arrivato_il: "2026-12-22T09:00:00+01:00", commerciale: null },
      { id: "l4", nome: "Quarto", fonte: null, arrivato_il: "2026-12-22T10:00:00+01:00", commerciale: null },
    ],
  },
  appuntamenti_da_esitare: { totale: 1, voci: [{ id: "a1", titolo: "Sopralluogo Verdi", data: "2026-12-18", contact_id: "c1", commerciale: "Luca" }] },
  preventivi_in_attesa: { totale: 4, valore: 38_000, voci: [{ id: "p1", titolo: "Bagno Neri", imponibile: 12_000, inviato_il: "2026-12-01T09:00:00Z", contact_id: "c2", commerciale: null }] },
  opportunita_ferme: { totale: 7, valore: 0, voci: [{ id: "o1", nome: "Tetto Gialli", fase: "Trattativa", giorni: 21, valore: 9_000, contact_id: "c3", commerciale: null }] },
};

describe("da fare adesso", () => {
  it("una riga per motivo, prima i lead che nessuno ha sentito", () => {
    const righe = daFareMarketing(pieno, tutto, t, ADESSO);
    expect(righe.map((r) => [r.id, r.gravita, r.titolo])).toEqual([
      ["lead", "urgente", "12 lead mai contattati"],
      ["appuntamenti", "attenzione", "1 appuntamento senza esito"],
      ["preventivi", "attenzione", "4 preventivi in attesa di risposta"],
      ["opportunita", "attenzione", "7 opportunità ferme"],
    ]);
  });
  it("dice da quanto aspettano e quanto valgono, solo quando c'è un valore", () => {
    const [lead, , preventivi, opportunita] = daFareMarketing(pieno, tutto, t, ADESSO);
    expect(lead.dettaglio).toBe("Il primo aspetta da 9 giorni");
    expect(preventivi.dettaglio).toContain("38.000");
    expect(opportunita.dettaglio).not.toMatch(/€|0/);
  });
  it("un lead arrivato stamattina aspetta da ore, non da zero giorni", () => {
    const soloOggi = { ...niente, lead_da_contattare: { totale: 1, voci: [pieno.lead_da_contattare.voci[1]] } };
    const [riga] = daFareMarketing(soloOggi, tutto, t, ADESSO);
    expect(riga.titolo).toBe("1 lead mai contattato");
    expect(riga.dettaglio).toBe("Aspetta da 4 ore");
  });
  it("il collegamento apre lo stesso elenco che ha fatto il numero", () => {
    const righe = daFareMarketing(pieno, tutto, t, ADESSO);
    expect(righe.map((r) => r.url)).toEqual([
      "/azienda/marketing/contatti?filter=mai_contattati",
      // Il calendario di oggi non mostra un appuntamento di giorni fa: si apre il più recente.
      "/azienda/marketing/calendario?appuntamento=a1&giorno=2026-12-18",
      "/azienda/marketing/preventivi?stato=in_corso",
      "/azienda/marketing/opportunita?status=open&ferme=1",
    ]);
  });
  it("con i filtri della pagina il collegamento li porta con sé", () => {
    const uno = daFareMarketing(pieno, tutto, t, ADESSO, { persone: ["u1"], pipeline: "p9" });
    expect(uno.map((r) => r.url)).toEqual([
      "/azienda/marketing/contatti?filter=mai_contattati&assegnati=u1",
      "/azienda/marketing/calendario?appuntamento=a1&giorno=2026-12-18",
      "/azienda/marketing/preventivi?stato=in_corso&comm=u1",
      "/azienda/marketing/opportunita?status=open&ferme=1&assigned_to=u1&pipeline=p9",
    ]);
    // Le altre due pagine filtrano una persona per volta: con due si aprono intere.
    const due = daFareMarketing(pieno, tutto, t, ADESSO, { persone: ["u1", "u2"], pipeline: null });
    expect(due.map((r) => r.url)).toEqual([
      "/azienda/marketing/contatti?filter=mai_contattati&assegnati=u1,u2",
      "/azienda/marketing/calendario?appuntamento=a1&giorno=2026-12-18",
      "/azienda/marketing/preventivi?stato=in_corso",
      "/azienda/marketing/opportunita?status=open&ferme=1",
    ]);
  });
  it("i primi tre si aprono per nome, senza passare dall'elenco", () => {
    const [lead, appuntamenti, preventivi, opportunita] = daFareMarketing(pieno, tutto, t, ADESSO);
    expect(lead.voci.map((v) => v.testo)).toEqual(["Mario Rossi · 9 gg", "Senza nome · 4 h", "Anna Bianchi · 1 g"]);
    expect(lead.voci[0].url).toBe("/azienda/marketing/contatti/l1");
    expect(appuntamenti.voci[0]).toMatchObject({ testo: "Sopralluogo Verdi · 18 dic", url: "/azienda/marketing/calendario?appuntamento=a1&giorno=2026-12-18" });
    expect(preventivi.voci[0].url).toBe("/azienda/marketing/preventivi/p1");
    expect(opportunita.voci[0]).toMatchObject({ testo: "Tetto Gialli · 21 gg", url: "/azienda/marketing/opportunita?apri=o1" });
  });
  it("niente righe a zero, e niente righe che portano dove non si può entrare", () => {
    expect(daFareMarketing(niente, tutto, t, ADESSO)).toEqual([]);
    expect(daFareMarketing(pieno, { ...tutto, lead: false, preventivi: false }, t, ADESSO).map((r) => r.id)).toEqual(["appuntamenti", "opportunita"]);
  });
});

describe("i contatti contati dal numero", () => {
  const periodo = { da: new Date(2026, 10, 24), a: new Date(2026, 11, 23, 23, 59, 59) };

  it("porta il periodo, i commerciali e la fonte", () => {
    expect(indirizzoLead({ ...periodo, persone: [], fonti: [] })).toBe("/azienda/marketing/contatti?mese=2026-11-24..2026-12-23");
    expect(indirizzoLead({ ...periodo, persone: ["u1", "u2"], fonti: ["Fiera & Co"] })).toBe("/azienda/marketing/contatti?mese=2026-11-24..2026-12-23&assegnati=u1,u2&source=Fiera%20%26%20Co");
  });

  it("con più fonti insieme i Contatti non sanno filtrare: niente collegamento, non uno sbagliato", () => {
    expect(indirizzoLead({ ...periodo, persone: [], fonti: ["Facebook", "Google"] })).toBeUndefined();
  });
});

describe("dal lead al contratto", () => {
  const totale = { arrivati: 40, presi: 30, appuntamenti: 10, preventivi: 5, vinti: 2 };
  it("cinque passi, ognuno sulla stessa base: i lead arrivati", () => {
    expect(passiDelPercorso(totale).map((p) => [p.id, p.valore, p.quota])).toEqual([
      ["arrivati", 40, null], ["contattati", 30, 75], ["appuntamento", 10, 25], ["preventivo", 5, 13], ["contratto", 2, 5],
    ]);
  });
  it("senza lead non inventa percentuali", () => {
    expect(passiDelPercorso({ arrivati: 0, presi: 0, appuntamenti: 0, preventivi: 0, vinti: 0 }).every((p) => p.quota === null)).toBe(true);
  });
});

describe("opportunità aperte per fase", () => {
  const fase = (name: string, position: number, count: number, total_value = 0) => ({ stage_id: `${name}${position}`, name, position, count, total_value });
  it("le fasi con lo stesso nome di pipeline diverse sono una riga sola, quelle vuote non ci sono", () => {
    const righe = fasiInFila([fase("Nuova", 0, 3, 100), fase("Trattativa", 2, 0), fase("Nuova", 0, 5, 50), fase("Preventivo", 1, 4, 10)], 12);
    expect(righe).toEqual([
      { id: "nuova", nome: "Nuova", quante: 8, valore: 150 },
      { id: "preventivo", nome: "Preventivo", quante: 4, valore: 10 },
    ]);
  });
  it("la somma torna col totale: chi non ha una fase ha la sua riga", () => {
    const righe = fasiInFila([fase("Nuova", 0, 3)], 5);
    expect(righe.reduce((s, r) => s + r.quante, 0)).toBe(5);
    expect(righe[righe.length - 1]).toMatchObject({ id: "senza-fase", quante: 2 });
  });
  it("con tante fasi restano le più piene, nell'ordine del percorso, e le altre insieme", () => {
    const molte = Array.from({ length: 12 }, (_, i) => fase(`F${i}`, i, i + 1, 10));
    const righe = fasiInFila(molte, 78);
    expect(righe).toHaveLength(7);
    expect(righe.slice(0, 6).map((r) => r.nome)).toEqual(["F6", "F7", "F8", "F9", "F10", "F11"]);
    expect(righe[6]).toMatchObject({ id: "altre", quante: 21, altre: 6 });
    expect(righe.reduce((s, r) => s + r.quante, 0)).toBe(78);
  });
});

describe("da dove arrivano i lead", () => {
  const fonte = (source: string, leads: number, contracts_won = 0, spend = 0) => ({ source, leads, contracts_won, revenue: 0, spend, roi_pct: null as number | null });
  it("dalla fonte che ne porta di più; il costo per lead solo dove si è speso", () => {
    const righe = canaliInFila([fonte("Passaparola", 4, 2), fonte("Facebook", 20, 1, 300), fonte("Google", 0, 0, 80)], { conSpesa: true });
    expect(righe).toEqual([
      { id: "Facebook", nome: "Facebook", lead: 20, contratti: 1, costoPerLead: 15 },
      { id: "Passaparola", nome: "Passaparola", lead: 4, contratti: 2, costoPerLead: null },
      // Soldi spesi senza un lead: il costo a lead non esiste, ma la spesa va detta.
      { id: "Google", nome: "Google", lead: 0, contratti: 0, costoPerLead: null, spesaAVuoto: 80 },
    ]);
  });
  it("con il filtro su una persona la spesa non si può dividere: il costo sparisce", () => {
    expect(canaliInFila([fonte("Facebook", 2, 0, 300)], { conSpesa: false })[0].costoPerLead).toBeNull();
  });
  it("fino a cinque fonti vere, più chi non ne ha una scritta, si vedono tutte", () => {
    const righe = canaliInFila([...Array.from({ length: 5 }, (_, i) => fonte(`F${i}`, 9 - i)), fonte("Non specificata", 3)], { conSpesa: true });
    expect(righe.map((r) => r.nome)).toEqual(["F0", "F1", "F2", "F3", "F4", "Non specificata"]);
  });
  it("oltre, le altre sono una riga sola e i totali tornano: una fonte vera, un colore", () => {
    const righe = canaliInFila(Array.from({ length: 48 }, (_, i) => fonte(`F${i}`, 48 - i, 1)), { conSpesa: true });
    expect(righe).toHaveLength(5);
    expect(righe[4]).toMatchObject({ id: "altre", altre: 44, contratti: 44 });
    expect(righe.reduce((s, r) => s + r.lead, 0)).toBe((48 * 49) / 2);
  });
  it("una fonte senza lead, contratti né spesa non è una riga", () => {
    expect(canaliInFila([fonte("Vuota", 0)], { conSpesa: true })).toEqual([]);
  });
});

describe("i commerciali", () => {
  const vendita = (user_id: string | null, name: string, extra = {}) => ({
    user_id, name, appointments_set: 0, appointments_done: 0, contracts_won: 0, contracts_lost: 0, revenue: 0, show_rate: 0, close_rate: 0, ...extra,
  });
  const persona = (user_id: string, extra: Partial<PersonaAttiva> = {}): PersonaAttiva => ({
    user_id, name: user_id, chiamate: 0, note: 0, messaggi: 0, interventi: 0, appuntamenti: 0, effettuati: 0, no_show: 0, da_esitare: 0, ultima_attivita: null, ...extra,
  });
  it("vendite, lead ricevuti e lavoro della stessa persona stanno sulla stessa riga", () => {
    const righe = righeCommerciali({
      vendite: [vendita("u1", "Luca", { appointments_set: 8, contracts_won: 2, revenue: 30_000, contracts_lost: 2, close_rate: 50 })],
      lead: [{ user_id: "u1", name: "Luca", arrivati: 12, ore_presa_mediana: 5 }],
      attivita: [persona("u1", { interventi: 31, effettuati: 6, no_show: 1, da_esitare: 1 })],
    });
    expect(righe).toEqual([{
      id: "u1", nome: "Luca", lead: 12, orePrimoContatto: 5, appuntamenti: 8, presenti: 86, contratti: 2, valore: 30_000, vinteSuChiuse: 50, attivita: 31,
    }]);
  });
  it("chi non ha niente nel periodo non è una riga; chi vende di più è primo", () => {
    const righe = righeCommerciali({
      vendite: [vendita("u1", "Zero"), vendita("u2", "Piccolo", { contracts_won: 1, revenue: 100 }), vendita("u3", "Grande", { contracts_won: 1, revenue: 900 })],
      lead: [], attivita: [],
    });
    expect(righe.map((r) => r.nome)).toEqual(["Grande", "Piccolo"]);
  });
  it("un operatore del call center con sole telefonate non è una riga: ha la sua dashboard", () => {
    const righe = righeCommerciali({
      vendite: [], lead: [{ user_id: "u1", name: "Luca", arrivati: 2, ore_presa_mediana: null }],
      attivita: [persona("u2", { interventi: 3 }), persona("centralino", { interventi: 40 })],
      callCenter: new Set(["centralino"]),
    });
    expect(righe.map((r) => r.id)).toEqual(["u1", "u2"]);
  });
  it("lead e vendite di nessuno stanno insieme, in fondo", () => {
    const righe = righeCommerciali({
      vendite: [vendita(null, "Non assegnati o utenti rimossi", { contracts_won: 3, revenue: 50_000 }), vendita("u1", "Luca", { contracts_won: 1, revenue: 10 })],
      lead: [{ user_id: null, name: "Non assegnati", arrivati: 9, ore_presa_mediana: null }], attivita: undefined,
    });
    expect(righe.map((r) => r.id)).toEqual(["u1", "nessuno"]);
    expect(righe[1]).toMatchObject({ lead: 9, contratti: 3, valore: 50_000 });
  });
  it("un dato non letto resta «non so», non zero", () => {
    const [riga] = righeCommerciali({ vendite: [vendita("u1", "Luca", { contracts_won: 1, revenue: 10 })], lead: undefined, attivita: undefined });
    expect(riga).toMatchObject({ lead: null, orePrimoContatto: null, presenti: null, attivita: null });
  });
});

describe("quanti si presentano: una regola sola in tutte le dashboard", () => {
  it("presentati su chi ha un esito", () => {
    expect(quotaPresenti({ presentati: 6, assenti: 2, senzaEsito: 0 })).toBe(75);
  });
  it("se per più di metà degli appuntamenti non si sa com'è andata, la percentuale non si dice", () => {
    expect(quotaPresenti({ presentati: 2, assenti: 0, senzaEsito: 3 })).toBeNull();
    expect(quotaPresenti({ presentati: 2, assenti: 1, senzaEsito: 3 })).toBeCloseTo(66.7, 1);
  });
  it("senza appuntamenti non c'è una percentuale", () => {
    expect(quotaPresenti({ presentati: 0, assenti: 0, senzaEsito: 0 })).toBeNull();
  });
});
