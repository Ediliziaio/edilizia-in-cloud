/** Quello che si toglie a chi non vede gli importi deve tornare al suo posto quando salva: un prezzo perso è peggio di uno mostrato (24/12/2026). */
import { describe, expect, it } from "vitest";
import { bozzaPulita } from "@/lib/orders/variationCampi";
import { emptyVariationDraft, type VariationDraft } from "@/lib/orders/variationDraft";
import { TRATTINI_DA_LASCIARE, conImportiSalvati, documentoSenzaImporti, senzaImporti, varianteSenzaImporti } from "@/lib/orders/variationImporti";

const bozza = (altro: Partial<VariationDraft> = {}): VariationDraft => ({ ...emptyVariationDraft(), title: "Massetto",
  description: "Massetto 10 mq a 45,00 € = 450,00 €, compreso il trasporto.", amount: "450", internalNotes: "Sconto di 50 euro – già concordato",
  additionalTerms: "Acconto € 100, saldo a fine lavori", paymentTerms: "30 giorni", pricing: "voci",
  lines: [{ id: "a", description: "Massetto 45 €/mq", quantity: "10", unit: "m²", price: "45", cost: "30" }, { id: "b", description: "Trasporto — andata", quantity: "1", unit: "cad", price: "0" }], ...altro });
const ricevuta = (salvata: VariationDraft) => senzaImporti({ content: salvata }).content;
const testi = (dati: unknown) => JSON.stringify(dati);

describe("gli importi di una bozza", () => {
  it.each([["con prezzi e testi", bozza()], ["a corpo", bozza({ pricing: "corpo", lines: [] })], ["senza importi", bozza({ amount: "", description: "Solo posa — in opera", internalNotes: "", additionalTerms: "", lines: [] })]])(
    "salvata così com'è arrivata torna identica: %s", (_caso, salvata) => {
      expect(conImportiSalvati(ricevuta(salvata), salvata)).toEqual({ documentIntro: "", ...salvata });
    });
  it("quello che arriva non ha cifre in euro né prezzi, ma quantità, misure e giorni sì", () => {
    const vista = ricevuta(bozza());
    expect(testi(vista)).not.toMatch(/€|euro|450|"45"/);
    expect(vista.lines[0]).toMatchObject({ quantity: "10", unit: "m²", price: "" });
    expect(vista.description).toBe("Massetto 10 mq a — = —, compreso il trasporto.");
    expect(vista.paymentTerms).toBe("30 giorni");
  });
  it("riscrivendo il testo attorno ai trattini ogni prezzo resta al suo posto", () => {
    const salvata = bozza(), vista = ricevuta(salvata);
    const scritta = conImportiSalvati({ ...vista, description: "In cucina: 10 mq a — cadauno, cioè — in tutto." }, salvata);
    expect(scritta.description).toBe("In cucina: 10 mq a 45,00 € cadauno, cioè 450,00 € in tutto.");
    expect(scritta.amount).toBe("450");
  });
  it("un prezzo scritto da chi non vede gli altri vale, e non sposta quelli nascosti", () => {
    const salvata = bozza(), vista = ricevuta(salvata);
    expect(conImportiSalvati({ ...vista, description: "Massetto a — = 90 €" }, salvata).description).toBe("Massetto a 45,00 € = 90 €");
  });
  it("un trattino in meno o in più ferma il salvataggio", () => {
    const salvata = bozza(), vista = ricevuta(salvata);
    for (const description of ["Massetto 10 mq a —.", "Massetto — — —"]) expect(() => conImportiSalvati({ ...vista, description }, salvata)).toThrow(TRATTINI_DA_LASCIARE);
    // Un testo che non aveva importi si riscrive come si vuole.
    expect(conImportiSalvati({ ...vista, paymentTerms: "60 giorni — fine mese" }, salvata).paymentTerms).toBe("60 giorni — fine mese");
  });
  it("un importo rimesso accanto a una lettera o a una cifra non si legge: ci si ferma", () => {
    const salvata = bozza({ description: "Posa a corpo 850 euro" }), vista = ricevuta(salvata);
    expect(vista.description).toBe("Posa a corpo —");
    for (const description of ["Posa a corpo —x", "Posa a corpo —pavimento", "Posa a corpo 3—"]) expect(() => conImportiSalvati({ ...vista, description }, salvata)).toThrow(TRATTINI_DA_LASCIARE);
    expect(conImportiSalvati({ ...vista, description: "Posa a corpo —, trasporto compreso" }, salvata).description).toBe("Posa a corpo 850 euro, trasporto compreso");
  });
  it("le frasi spostate scambierebbero i prezzi: ci si ferma, ma cambiare le parole si può", () => {
    const salvata = bozza({ description: "Fornitura porte 900 € e posa 500 €.", additionalTerms: "100 € trasporto\n60 € smaltimento" }), vista = ricevuta(salvata);
    for (const cambio of [{ description: "Posa — e fornitura porte —." }, { additionalTerms: "— smaltimento\n— trasporto" }]) expect(() => conImportiSalvati({ ...vista, ...cambio }, salvata)).toThrow(TRATTINI_DA_LASCIARE);
    const scrivi = (description: string) => conImportiSalvati({ ...vista, description }, salvata).description;
    expect(scrivi("Fornitura di tre porte — e montaggio —.")).toBe("Fornitura di tre porte 900 € e montaggio 500 €.");
    expect(scrivi("— per le porte, — per la posa.")).toBe("900 € per le porte, 500 € per la posa.");
    // Un importo solo segue la frase dovunque la si metta.
    const unoSolo = bozza({ description: "Fornitura 900 €, trasporto compreso." });
    expect(conImportiSalvati({ ...ricevuta(unoSolo), description: "Trasporto compreso, — per la fornitura." }, unoSolo).description).toBe("Trasporto compreso, 900 € per la fornitura.");
  });
  it("una voce col solo prezzo, che gli arriva vuota, non sparisce quando salva", () => {
    const sola = { id: "c", description: "", quantity: "1", unit: "cad", price: "120" }, salvata = bozza({ lines: [...bozza().lines, sola] });
    // La finestra toglie le righe vuote prima di mandare la bozza (`bozzaPulita`).
    const mandata = bozzaPulita(ricevuta(salvata));
    expect(mandata.lines.map(voce => voce.id)).toEqual(["a", "b"]);
    expect(conImportiSalvati(mandata, salvata).lines).toEqual(salvata.lines);
    // Una voce descritta, invece, l'ha tolta lui.
    expect(conImportiSalvati({ ...mandata, lines: [mandata.lines[0]] }, salvata).lines.map(voce => voce.id)).toEqual(["a", "c"]);
  });
});

it("la riga e il documento perdono importo, link e contratto, e il resto no", () => {
  const riga = { id: "v", titolo: "Massetto", descrizione: "A 45 €", impatto_economico: 450, impatto_giorni: 2, status: "in_attesa", firma_token: "segreto" };
  expect(varianteSenzaImporti(riga)).toEqual({ ...riga, descrizione: "A —", impatto_economico: null, firma_token: null });
  const documento = { id: "d", sha256: "impronta", public_terms: riga, context: { currentNet: 10000, vatRate: 10, customerName: "Mario" } };
  expect(documentoSenzaImporti(documento)).toEqual({ id: "d", sha256: "impronta", public_terms: varianteSenzaImporti(riga), context: { customerName: "Mario" } });
  expect(varianteSenzaImporti(null)).toBeNull();
  expect(documentoSenzaImporti(null)).toBeNull();
});
