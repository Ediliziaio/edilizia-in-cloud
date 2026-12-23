import { describe, expect, it } from "vitest";
import {
  RIGA_SCAGLIONI, caselleMesi, conPagamento, contiPerContratto, finestraMesi, giorniRitardo, incassatoNelMese, incassiScoperti, daSollecitareOggi, giorniAllaScadenza, scadenzaRinnovata, seguitoCliente, urgenza, type EventoCliente, mancaRegistrazione, mesiAperti, ripartisci, mesiDaRegistrare, type IncassoConti, type IncassoRegistro, daProporreNelMese, importoRiga, ricorrenteMese, rigaScaglioniVuota, sommaConti, statoIncasso, type ContrattoConti,
} from "@/components/admin/settings/contiServizi";
import { cifra, elencoPagamenti, eur, testoSollecito } from "@/components/admin/settings/formatoServizi";
import { SCAGLIONI_STANDARD } from "@/components/admin/clienti-marketing/provvigioni";

const contratto = (x: Partial<ContrattoConti> = {}): ContrattoConti =>
  ({ id: "a", billing_model: "retainer_fisso", ricorrenza: "mensile", importo: 1200, stato: "attivo", data_inizio: "2026-03-15", ...x });

describe("contratti annuali nella chiusura del mese", () => {
  const annuale = contratto({ ricorrenza: "annuale" });
  it("si propone una volta per anno contrattuale", () => {
    expect(daProporreNelMese(annuale, "2026-03-01", [])).toBe(true);
    expect(daProporreNelMese(annuale, "2026-04-01", ["2026-03-01"])).toBe(false);
    expect(daProporreNelMese(annuale, "2027-02-01", ["2026-03-01"])).toBe(false);
    expect(daProporreNelMese(annuale, "2027-03-01", ["2026-03-01"])).toBe(true);
  });
  it("se è stato registrato tardi, l'anno dopo torna comunque al mese di inizio", () => {
    expect(daProporreNelMese(annuale, "2027-03-01", ["2026-06-01"])).toBe(true);
  });
  it("un mese precedente non lo ripropone se l'anno è già registrato, né prima dell'inizio", () => {
    expect(daProporreNelMese(annuale, "2026-05-01", ["2026-06-01"])).toBe(false);
    expect(daProporreNelMese(annuale, "2026-02-01", [])).toBe(false);
  });
  it("il mese già registrato resta correggibile", () => {
    expect(daProporreNelMese(annuale, "2026-03-01", ["2026-03-01"])).toBe(true);
  });
  it("mensili e provvigioni ogni mese, una-tantum una volta", () => {
    expect(daProporreNelMese(contratto(), "2026-05-01", ["2026-04-01"])).toBe(true);
    expect(daProporreNelMese(contratto({ ricorrenza: "annuale", billing_model: "provvigione" }), "2026-05-01", ["2026-04-01"])).toBe(true);
    expect(daProporreNelMese(contratto({ ricorrenza: "una_tantum" }), "2026-05-01", ["2026-04-01"])).toBe(false);
  });
});

describe("da incassare", () => {
  const r = (service_client_id: string, periodo: string, importo_dovuto: number, importo_incassato: number, data_incasso: string | null = null) =>
    ({ service_client_id, periodo, importo_dovuto, importo_incassato, data_incasso });
  it("conta gli arretrati dei mesi passati e dice da quando", () => {
    const c = contiPerContratto([r("a", "2026-12-01", 500, 500), r("a", "2026-11-01", 500, 200), r("a", "2026-10-01", 500, 0)], "2026-12").get("a")!;
    expect(c.daIncassare).toBe(800);
    expect(c.scopertoDa).toBe("2026-10-01");
  });
  it("un incasso in eccesso non copre un altro mese o un altro cliente", () => {
    const m = contiPerContratto([r("a", "2026-12-01", 100, 300), r("b", "2026-12-01", 200, 0)], "2026-12");
    expect(sommaConti([...m.values()]).daIncassare).toBe(200);
  });
  it("i mesi futuri non sono ancora da incassare", () => {
    expect(contiPerContratto([r("a", "2027-01-01", 100, 0)], "2026-12").get("a")!.daIncassare).toBe(0);
  });
  it("l'incassato del mese segue la data di incasso", () => {
    // Un mese da 500 pagato in due volte: dicembre vede solo i suoi 100.
    const due = [{ importo: 400, data: "2026-11-10" }, { importo: 100, data: "2026-12-05" }];
    expect(incassatoNelMese(due, "2026-11")).toBe(400);
    expect(incassatoNelMese(due, "2026-12")).toBe(100);
    expect(incassatoNelMese(due, "2027-01")).toBe(0);
  });
});

describe("ricorrente, stato e scaglioni", () => {
  it("annuale diviso dodici; una-tantum, pausa e cessati non contano", () => {
    expect(ricorrenteMese(contratto({ ricorrenza: "annuale" }))).toBe(100);
    expect(ricorrenteMese(contratto({ billing_model: "una_tantum" }))).toBe(0);
    expect(ricorrenteMese(contratto({ stato: "pausa" }))).toBe(0);
  });
  it("lo stato segue gli importi", () => {
    expect(statoIncasso(500, 0)).toBe("dovuto");
    expect(statoIncasso(500, 200)).toBe("parziale");
    expect(statoIncasso(500, 500)).toBe("incassato");
  });
  it("la riga a scaglioni ricalcola la percentuale a ogni base", () => {
    const uno = importoRiga(rigaScaglioniVuota(), 50_000, SCAGLIONI_STANDARD);
    expect(uno).toMatchObject({ line_id: RIGA_SCAGLIONI, importo: 1500, percentuale: 3 });
    expect(importoRiga(uno, 75_000, SCAGLIONI_STANDARD).importo).toBe(2125);
  });
});

describe("registro dei pagamenti", () => {
  const inc = (periodo: string, importo_dovuto: number, importo_incassato: number, x: Partial<IncassoRegistro> = {}): IncassoRegistro =>
    ({ id: `b-${periodo}`, service_client_id: "a", periodo, importo_dovuto, importo_incassato, ...x });
  it("la finestra dei mesi passa da un anno all'altro", () => {
    expect(finestraMesi("2027-02", 4)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(finestraMesi("2027-02", 2, 2)).toEqual(["2026-11-01", "2026-12-01"]);
  });
  it("segnala i mesi non registrati solo dove ci si aspettava qualcosa", () => {
    const c = contratto();
    expect(mancaRegistrazione(c, "2026-03-01", [], "2026-12")).toBe(true);
    expect(mancaRegistrazione(c, "2026-02-01", [], "2026-12")).toBe(false);
    expect(mancaRegistrazione(c, "2027-01-01", [], "2026-12")).toBe(false);
    expect(mancaRegistrazione(c, "2026-05-01", ["2026-05-01"], "2026-12")).toBe(false);
    expect(mancaRegistrazione(contratto({ stato: "pausa" }), "2026-05-01", [], "2026-12")).toBe(false);
  });
  it("annuali e una-tantum mancano solo nel loro mese", () => {
    const annuale = contratto({ ricorrenza: "annuale" });
    expect(mancaRegistrazione(annuale, "2026-03-01", [], "2026-12")).toBe(true);
    expect(mancaRegistrazione(annuale, "2026-04-01", [], "2026-12")).toBe(false);
    expect(mancaRegistrazione(annuale, "2026-03-01", ["2026-04-01"], "2026-12")).toBe(false);
    const una = contratto({ ricorrenza: "una_tantum" });
    expect(mancaRegistrazione(una, "2026-03-01", [], "2026-12")).toBe(true);
    expect(mancaRegistrazione(una, "2026-04-01", [], "2026-12")).toBe(false);
    expect(mancaRegistrazione(una, "2026-03-01", ["2026-06-01"], "2026-12")).toBe(false);
  });
  it("somma i servizi dello stesso cliente e sceglie lo stato giusto", () => {
    const due = [contratto(), contratto({ id: "z", data_inizio: "2026-06-01" })];
    const m = new Map([["a", [inc("2026-05-01", 500, 500), inc("2026-06-01", 500, 700), inc("2026-07-01", 500, 0), inc("2026-08-01", 500, 500)]],
      ["z", [inc("2026-06-01", 200, 0), inc("2026-07-01", 200, 0)]]]);
    const c = caselleMesi(due, m, ["2026-02-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01"], "2026-12");
    expect(c.map((x) => x.stato)).toEqual(["vuoto", "incassato", "parziale", "dovuto", "manca"]);
    expect(c[3].dovuto).toBe(700);
    expect(c[4].voci).toHaveLength(2);
  });
  it("un pagamento si somma al precedente e muove la provvigione, se non toccata", () => {
    const b = inc("2026-11-01", 500, 200, { provvigione_pct: 10, provvigione_importo: 20, provvigione_stato: "da_pagare" });
    expect(conPagamento(b, 300, "2026-12-22")).toEqual({ importo_incassato: 500, data_incasso: "2026-12-22", stato: "incassato", provvigione_importo: 50 });
    expect(conPagamento(b, 100, "2026-12-22").stato).toBe("parziale");
    expect(conPagamento({ ...b, provvigione_importo: 35 }, 300, "2026-12-22")).not.toHaveProperty("provvigione_importo");
    expect(conPagamento({ ...b, provvigione_stato: "pagata" }, 300, "2026-12-22")).not.toHaveProperty("provvigione_importo");
  });
});

describe("mesi mancanti, non dovuti e ritardi", () => {
  it("nessun contratto si propone prima del suo inizio", () => {
    for (const x of [contratto(), contratto({ billing_model: "provvigione" }), contratto({ ricorrenza: "una_tantum" })]) {
      expect(daProporreNelMese(x, "2026-02-01", [])).toBe(false);
      expect(daProporreNelMese(x, "2026-03-01", [])).toBe(true);
    }
  });
  it("conta tutti i mesi mai registrati, anche fuori dalla finestra a schermo", () => {
    expect(mesiDaRegistrare(contratto(), ["2026-04-01"], "2026-06")).toEqual(["2026-03-01", "2026-05-01", "2026-06-01"]);
    expect(mesiDaRegistrare(contratto({ data_inizio: "2027-01-01" }), [], "2026-12")).toEqual([]);
    expect(mesiDaRegistrare(contratto({ stato: "cessato" }), [], "2026-12")).toEqual([]);
  });
  it("un mese registrato a zero è «non dovuto», non pagato", () => {
    const riga: IncassoRegistro = { id: "b", service_client_id: "a", periodo: "2026-04-01", importo_dovuto: 0, importo_incassato: 0 };
    expect(caselleMesi([contratto()], new Map([["a", [riga]]]), ["2026-04-01"], "2026-12")[0].stato).toBe("esente");
  });
  it("in ritardo sono solo i mesi già finiti", () => {
    const r = (periodo: string): IncassoConti => ({ service_client_id: "a", periodo, importo_dovuto: 100, importo_incassato: 0, data_incasso: null });
    const c = contiPerContratto([r("2026-11-01"), r("2026-12-01")], "2026-12").get("a")!;
    expect([c.daIncassare, c.inRitardo]).toEqual([200, 100]);
  });
  it("i pagamenti si leggono dal più vecchio", () => {
    expect(elencoPagamenti([{ importo: 100, data: "2026-12-05" }, { importo: 400, data: "2026-11-10" }]).replace(/\s/g, " ")).toBe("400 € il 10 nov · 100 € il 5 dic");
  });
  it("i centesimi si vedono quando ci sono", () => {
    expect(cifra(1200)).toBe("1.200");
    expect(cifra(122.5)).toBe("122,50");
    expect(eur(0.1 + 0.2)).toMatch(/^0,30/);
  });
});

describe("ritardo, più mesi e sollecito", () => {
  it("il ritardo si conta dalla fine del mese non saldato", () => {
    expect(giorniRitardo("2026-10-01", "2026-12-22")).toBe(52);
    expect(giorniRitardo("2026-12-01", "2027-01-01")).toBe(1);
    expect(giorniRitardo("2026-12-01", "2027-01-02")).toBe(2);
    expect(giorniRitardo("2026-12-01", "2026-12-22")).toBe(0);
    expect(giorniRitardo(null, "2026-12-22")).toBe(0);
  });
  it("un pagamento salda prima i mesi più vecchi, senza perdere centesimi", () => {
    const m = [{ manca: 100.1 }, { manca: 200.2 }, { manca: 50 }];
    expect(ripartisci(m, 250.3).map((q) => q.importo)).toEqual([100.1, 150.2]);
    expect(ripartisci(m, 1000).map((q) => q.importo)).toEqual([100.1, 200.2, 50]);
    expect(ripartisci(m, 0)).toEqual([]);
  });
  it("tra i mesi aperti ci sono i non saldati e i mai registrati di importo noto", () => {
    const base = { billing_model: "retainer_fisso", ricorrenza: "mensile", importo: 500, stato: "attivo", data_inizio: "2026-10-05" };
    const b = (id: string, periodo: string, importo_incassato: number) => ({ id: periodo, service_client_id: id, periodo, importo_dovuto: 500, importo_incassato });
    const incassi = new Map([["a", [b("a", "2026-12-01", 0), b("a", "2026-10-01", 200), b("a", "2027-01-01", 0)]]]);
    const aperti = mesiAperti([{ ...base, id: "a" }, { ...base, id: "p", billing_model: "provvigione" }], incassi, "2026-12");
    expect(aperti.map((m) => [m.periodo, m.manca, !!m.incasso])).toEqual([["2026-10-01", 300, true], ["2026-11-01", 500, false], ["2026-12-01", 500, true]]);
  });
  it("il sollecito elenca mesi, servizi solo se diversi, e totale", () => {
    const uno = testoSollecito([{ periodo: "2026-10-01", importo: 400, servizio: "Social" }]).replace(/\u00a0/g, " ");
    expect(uno).toContain("- ottobre 2026: 400 €");
    expect(uno).not.toContain("Totale");
    const due = testoSollecito([{ periodo: "2026-10-01", importo: 400, servizio: "Social" }, { periodo: "2026-11-01", importo: 100.5, servizio: "Sito" }]).replace(/\u00a0/g, " ");
    expect(due).toContain("- novembre 2026 (Sito): 100,50 €");
    expect(due).toContain("Totale: 500,50 €");
  });
});

describe("promesse e solleciti", () => {
  const ev = (e: Partial<EventoCliente>): EventoCliente => ({ id: "e", contact_id: "k", tipo: "promessa", giorno: "2026-12-22", incassi: ["ott", "nov"], da: "2026-10-01", fino: "2026-11-01", importo: null, canale: null, promessa_data: null, nota: null, created_at: "2026-12-22T10:00:00Z", ...e });
  const promessa = ev({ id: "p", promessa_data: "2027-01-10", nota: "dopo le feste" });
  const sollecito = ev({ id: "s", tipo: "sollecito", canale: "email" });

  it("valgono finché manca uno degli incassi a cui si riferivano", () => {
    expect(seguitoCliente([promessa, sollecito], ["ott"], "2027-01-10")).toEqual({ promessa: { id: "p", data: "2027-01-10", nota: "dopo le feste", mancata: false }, sollecitato: "2026-12-22" });
    expect(seguitoCliente([promessa], ["nov", "dic"], "2027-01-11").promessa?.mancata).toBe(true);
    // «nov-altro»: un altro servizio dello stesso mese, registrato dopo.
    for (const altri of [[], ["dic"], ["nov-altro"]]) expect(seguitoCliente([promessa, sollecito], altri, "2027-02-01")).toEqual({ promessa: null, sollecitato: null });
  });

  it("conta solo l'ultima promessa: tolta, quella di prima non torna", () => {
    const tolta = ev({ id: "t", created_at: "2026-12-23T10:00:00Z" });
    expect(seguitoCliente([tolta, promessa], ["ott"], "2026-12-23").promessa).toBeNull();
    const nuova = ev({ id: "n", promessa_data: "2027-01-20", created_at: "2026-12-24T10:00:00Z" });
    expect(seguitoCliente([nuova, tolta, promessa], ["ott"], "2026-12-24").promessa?.data).toBe("2027-01-20");
  });

  it("gli incassi scoperti sono quelli registrati e non saldati, fino a oggi", () => {
    const m = (periodo: string, importo_incassato: number) => ({ id: periodo, service_client_id: "c", periodo, importo_dovuto: 100, importo_incassato });
    expect(incassiScoperti([m("2026-10-01", 100), m("2026-11-01", 40), m("2027-01-01", 0)], "2026-12")).toEqual(["2026-11-01"]);
  });

  it("in cima le promesse mancate, poi i ritardi, poi chi ha promesso", () => {
    const p = (mancata: boolean) => ({ id: "p", data: "2026-12-20", nota: null as string | null, mancata });
    expect([urgenza(0, null), urgenza(50, p(false)), urgenza(5, null), urgenza(5, p(true))]).toEqual([0, 1, 2, 3]);
  });

  it("da sollecitare oggi", () => {
    const p = (mancata: boolean) => ({ id: "p", data: "2026-12-20", nota: null as string | null, mancata });
    const oggi = "2026-12-22";
    expect(daSollecitareOggi(0, null, null, oggi)).toBe(false);
    expect(daSollecitareOggi(100, null, null, oggi)).toBe(true);
    expect(daSollecitareOggi(100, null, "2026-12-16", oggi)).toBe(false);
    expect(daSollecitareOggi(100, null, "2026-12-15", oggi)).toBe(true);
    expect(daSollecitareOggi(100, p(false), null, oggi)).toBe(false);
    // Promessa mancata: vale anche per il mese in corso, e il sollecito di prima non conta più.
    expect(daSollecitareOggi(0, p(true), "2026-12-19", oggi)).toBe(true);
    expect(daSollecitareOggi(100, p(true), "2026-12-21", oggi)).toBe(false);
  });
});

describe("scadenza del contratto", () => {
  it("avvisa da trenta giorni prima, solo per i contratti attivi", () => {
    const g = (scadenza: string | null, stato = "attivo") => giorniAllaScadenza({ stato, scadenza }, "2026-12-22");
    expect([g("2027-01-21"), g("2027-01-22"), g("2026-12-22"), g("2026-12-20"), g(null), g("2026-12-30", "cessato")]).toEqual([30, null, 0, -2, null, null]);
  });

  it("rinnova di un anno, mai a una data già passata", () => {
    expect(scadenzaRinnovata("2027-01-15", "2026-12-22")).toBe("2028-01-15");
    expect(scadenzaRinnovata("2024-01-31", "2026-12-22")).toBe("2027-01-31");
    // 31 dic 2026 sarebbe fra nove giorni: ancora in scadenza.
    expect(scadenzaRinnovata("2024-12-31", "2026-12-22")).toBe("2027-12-31");
    expect(scadenzaRinnovata("2028-02-29", "2028-01-10")).toBe("2029-02-28");
  });
});
