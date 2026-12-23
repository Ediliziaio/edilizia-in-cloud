import { describe, expect, it } from "vitest";
import { avvisiCliente, indici, totali, type ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { scadenzeFiscali, segnaliStudio, type RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";
import { creaCsv, intervalloPeriodo, variazione } from "@/lib/periodoReport";

const cliente = (x: Partial<ClienteAgenzia> = {}): ClienteAgenzia => ({
  company_id: "a", nome: "Alfa", logo_url: null, citta: null, propria: false, livello: "completo", lead: 20, lead_prec: 20, lead_meta: 20, lead_google: 0, lead_sito: 0, lead_altri: 0,
  opportunita: 20, lavorate: 20, ferme: 0, ore_primo_contatto: 1, appuntamenti: 5, vendite: 2, vendite_prec: 2, valore_vendite: 10000, valore_vendite_prec: 8000, trattative_aperte: 3,
  spesa_meta: 400, spesa_google: 100, spesa_altro: 0, giorni_senza_lead: 0, meta_stato: "connected", lead_giorni: [], ...x,
});
const studio = (x: Partial<RigaQuadroStudio> = {}): RigaQuadroStudio => ({
  company_id: "a", emesse: 0, emesse_imponibile: 0, emesse_iva: 0, emesse_imponibile_prec: 0, ricevute: 0, ricevute_imponibile: 0, ricevute_iva: 0, bozze: 0, scartate: 0,
  da_contabilizzare: 0, possibili_doppioni: 0, incassi_scaduti: 0, pagamenti_scaduti: 0, iva_periodicita: "mensile", iva_regime: "ordinario", ...x,
});

describe("periodi", () => {
  it("mese e trimestre scorso sono interi, anche a cavallo d'anno", () => {
    const gennaio = new Date(2027, 0, 15);
    expect(intervalloPeriodo("mese", gennaio)).toEqual({ dal: "2027-01-01", al: "2027-01-15" });
    expect(intervalloPeriodo("mese-scorso", gennaio)).toEqual({ dal: "2026-12-01", al: "2026-12-31" });
    expect(intervalloPeriodo("trimestre-scorso", gennaio)).toEqual({ dal: "2026-10-01", al: "2026-12-31" });
  });
  it("da zero non c'è una percentuale", () => {
    expect(variazione(5, 0)).toBeNull();
    expect(variazione(5, 10)).toBe(-50);
  });
  it("il CSV mette le virgole, protegge il separatore e disinnesca le formule", () => {
    expect(creaCsv(["A", "B"], [["x;y", 1.5], ["=1+1", null]])).toBe('﻿A;B\r\n"x;y";1,5\r\n\'=1+1;');
  });
});

describe("scadenze fiscali", () => {
  const date = (p: string, oggi: Date, giorni = 92) => scadenzeFiscali(p, "ordinario", oggi, giorni).map((s) => `${s.data} ${s.titolo}`);
  it("mensile: il 16 del mese dopo, ad agosto il 20, nel fine settimana il lunedì", () => {
    expect(date("mensile", new Date(2026, 6, 20), 70)).toEqual(["2026-08-20 IVA di luglio", "2026-09-16 IVA di agosto"]);
    expect(date("mensile", new Date(2026, 11, 16), 45)).toEqual(["2026-12-16 IVA di novembre", "2026-12-28 Acconto IVA", "2027-01-18 IVA di dicembre"]);
  });
  it("trimestrale: il quarto va col saldo annuale, per lo speciale a febbraio", () => {
    expect(date("trimestrale", new Date(2027, 0, 1), 80)).toEqual(["2027-03-01 LIPE 4° trimestre", "2027-03-16 Saldo IVA annuale"]);
    expect(date("trimestrale_speciale", new Date(2027, 0, 1), 50)).toEqual(["2027-02-16 IVA 4° trimestre"]);
  });
  it("senza periodicità o in forfettario non inventa scadenze", () => {
    expect(scadenzeFiscali(null, "ordinario")).toEqual([]);
    expect(scadenzeFiscali("mensile", "forfettario")).toEqual([]);
  });
  it("gli scarti SdI vengono prima delle bozze", () => {
    expect(segnaliStudio(studio({ bozze: 1, scartate: 2 })).map((s) => s.testo)).toEqual(["2 fatture scartate dallo SdI", "1 fattura in bozza"]);
    expect(segnaliStudio(studio())).toEqual([]);
  });
});

describe("agenzia", () => {
  it("senza spesa i costi unitari non esistono", () => {
    expect(indici(cliente())).toMatchObject({ spesa: 500, cpl: 25, costoVendita: 250, ritorno: 20 });
    expect(indici(cliente({ spesa_meta: 0, spesa_google: 0 }))).toMatchObject({ cpl: null, costoVendita: null, ritorno: null });
  });
  it("i clienti senza permesso restano fuori dai totali e dagli avvisi", () => {
    const chiuso = cliente({ livello: "senza_permesso", lead: 99, ferme: 9 });
    expect(totali([cliente(), chiuso])).toMatchObject({ clienti: 1, lead: 20 });
    expect(avvisiCliente(chiuso)).toEqual([]);
  });
  it("il ritorno complessivo non conta il venduto di chi non ha speso", () => {
    expect(totali([cliente(), cliente({ spesa_meta: 0, spesa_google: 0, valore_vendite: 90000 })])).toMatchObject({ valore_vendite: 100000, ritorno: 20 });
  });
  it("avvisa su Meta scollegato e lead in calo, non su chi Meta non l'ha mai collegato", () => {
    expect(avvisiCliente(cliente({ meta_stato: "expired", lead: 10 })).map((a) => a.testo)).toEqual(["Collegamento Meta da rifare", "Lead in calo: 10 contro 20"]);
    expect(avvisiCliente(cliente({ meta_stato: null }))).toEqual([]);
  });
});
