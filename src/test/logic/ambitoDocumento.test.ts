import { describe, expect, it } from "vitest";
import { ambitoConsentito, ambitoDaNome, ambitoFileInCoda, ambitoVoce, vociConAmbito, type AmbitoDocumento } from "@/lib/commesse/ambitoDocumento";
import { VOCI_DI_PARTENZA } from "@/lib/orders/generali/documenti";

const chi = (isAdmin: boolean, canViewOrderAmounts: boolean, canViewCosts: boolean) => ({ isAdmin, canViewOrderAmounts, canViewCosts, isLoading: false });
const titolare = chi(true, true, true), soloCommesse = chi(false, false, false), importi = chi(false, true, false), costi = chi(false, true, true), soloCosti = chi(false, false, true);

describe("ambitoConsentito: l'ambito voluto, o il primo più largo che chi carica può scrivere", () => {
  it.each<[AmbitoDocumento, ReturnType<typeof chi>, AmbitoDocumento]>([
    ["riservato", titolare, "riservato"], ["costi", titolare, "costi"], ["vendita", titolare, "vendita"], ["operativo", titolare, "operativo"],
    ["operativo", costi, "operativo"], ["vendita", costi, "vendita"], ["costi", costi, "costi"],
    ["vendita", importi, "vendita"], ["costi", importi, "vendita"],
    ["costi", soloCosti, "costi"], ["vendita", soloCosti, "operativo"],
    ["vendita", soloCommesse, "operativo"], ["costi", soloCommesse, "operativo"],
    // Il riservato si allarga al massimo a «costi»: chi non li vede si ferma sul database.
    ["riservato", costi, "costi"], ["riservato", importi, "costi"], ["riservato", soloCommesse, "costi"],
  ])("%s", (voluto, persona, atteso) => expect(ambitoConsentito(voluto, persona)).toBe(atteso));

  it("finché i diritti non sono letti non allarga niente", () => {
    for (const a of ["riservato", "costi", "vendita"] as const) expect(ambitoConsentito(a, { ...soloCommesse, isLoading: true })).toBe(a);
  });
});

describe("ambitoDaNome", () => {
  it.each([
    "Contratto Rossi firmato.pdf", "PREVENTIVO_12-2026.pdf", "offerta infissi.pdf", "Fattura acconto.pdf", "bonifico saldo.pdf",
    "Contratto di fornitura e posa serramenti.pdf", "Conferma d'ordine Rossi.pdf", "Computo metrico estimativo.xlsx",
    "Proposta di acquisto A3.pdf", "Preliminare di vendita.pdf", "Preliminare compravendita.pdf", "modello 730.pdf", "busta paga giugno.pdf",
  ])("%s mostra importi di vendita", (n) => expect(ambitoDaNome(n)).toBe("vendita"));
  it.each([
    "Preventivo fornitore Bianchi.pdf", "fattura_fornitore.pdf", "Contratto subappalto impianti.pdf", "contratto subappaltatore.pdf",
    "Ordine di acquisto 41.pdf", "fatture acquisti.pdf", "listino fornitore 2026.xlsx", "contratto nolo ponteggio.pdf", "analisi dei costi.xlsx",
  ])("%s mostra costi", (n) => expect(ambitoDaNome(n)).toBe("costi"));
  it.each(["Business plan.xlsx", "Piano economico finanziario.pdf", "margini commessa.xlsx"])("%s è riservato", (n) => expect(ambitoDaNome(n)).toBe("riservato"));
  it.each([
    "planimetria piano terra.dwg", "IMG_730.jpg", "DURC subappaltatore.pdf", "scheda tecnica fornitore.pdf", "Notifica preliminare.pdf",
    "Progetto preliminare.pdf", "saldature.pdf", "CILA.pdf", "carta identità.jpg", "scan0001.pdf", "",
  ])("%s serve a chi segue i lavori", (n) => expect(ambitoDaNome(n)).toBe("operativo"));
  it("conta anche la cartella", () => {
    expect(ambitoDaNome("scan0001.pdf", "Contratti")).toBe("vendita");
    expect(ambitoDaNome("scan0001.pdf", "Fatture fornitori")).toBe("costi");
    expect(ambitoDaNome("preventivo.pdf", "Fornitori")).toBe("costi");
    expect(ambitoDaNome("scan0001.pdf", "Foto")).toBe("operativo");
  });
});

describe("file scelti creando la commessa", () => {
  const cartelle = [{ id: "contratti", nome: "Contratti" }, { id: "foto", nome: "Foto" }];
  const coda = (name: string, visibleToCustomer: boolean, cartella: string | null, persona = titolare) =>
    ambitoFileInCoda({ file: { name }, visibleToCustomer }, cartella, cartelle, persona);
  it("nome e cartella decidono, il diritto di chi carica limita", () => {
    expect(coda("scan.pdf", false, "contratti")).toBe("vendita");
    expect(coda("scan.pdf", false, "contratti", soloCommesse)).toBe("operativo");
    expect(coda("cantiere.jpg", false, "foto", soloCommesse)).toBe("operativo");
    expect(coda("scan.pdf", false, null)).toBe("operativo");
    expect(coda("scan.pdf", false, "cartella-tolta")).toBe("operativo");
  });
  it("quello che il cliente deve vedere non finisce dove il cliente non legge", () => {
    expect(coda("preventivo fornitore.pdf", false, null)).toBe("costi");
    expect(coda("preventivo fornitore.pdf", true, null)).toBe("vendita");
    expect(coda("business plan.pdf", true, null)).toBe("vendita");
    expect(coda("planimetria.pdf", true, null)).toBe("operativo");
  });
});

describe("documenti richiesti di una commessa generale", () => {
  const chiavi = [...new Set(Object.values(VOCI_DI_PARTENZA).flat().map((v) => v.chiave))].sort();
  it("ogni voce di partenza ha il suo ambito, e nessuna in più", () => {
    expect(chiavi.length).toBeGreaterThan(20);
    expect(vociConAmbito().sort()).toEqual(chiavi);
  });
  it("per voce, non per nome del file", () => {
    expect(ambitoVoce({ id: "durc", nome: "DURC" }, "contratto.pdf")).toBe("operativo");
    expect(ambitoVoce({ id: "rogito", nome: "Rogito" }, "scan.pdf")).toBe("vendita");
    expect(ambitoVoce({ id: "atto_acquisto", nome: "Atto di acquisto" }, "scan.pdf")).toBe("costi");
    expect(ambitoVoce({ id: "business_plan", nome: "Business plan approvato" }, "scan.pdf")).toBe("riservato");
  });
  it("progetto e computo: il disegno per il cantiere, i prezzi no", () => {
    const voce = { id: "progetto_computo", nome: "Progetto e computo metrico" };
    expect(ambitoVoce(voce, "Progetto architettonico.pdf")).toBe("operativo");
    expect(ambitoVoce(voce, "Computo metrico estimativo.xlsx")).toBe("vendita");
  });
  it("le voci dell'azienda valgono per come si chiamano", () => {
    expect(ambitoVoce({ id: "az-1234567890", nome: "Contratti fornitori" }, "scan.pdf")).toBe("costi");
    expect(ambitoVoce({ id: "az-1234567890", nome: "Verbale di consegna" }, "scan.pdf")).toBe("operativo");
    expect(ambitoVoce({ id: "constructor", nome: "Verbale" }, "scan.pdf")).toBe("operativo");
  });
});
