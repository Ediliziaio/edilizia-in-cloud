// Il computo creato da WhatsApp (07/12/2026) deve essere lo stesso documento dell'editor:
// lo schema dell'app lo accetta e il totale coincide con quello che l'app calcola.
import { describe, expect, it } from "vitest";
import { computoDaVoci, unitaComputo } from "../../../shared/computo/computoDaVoci";
import { leggiBozzaComputo } from "@/lib/computo/editorNativo";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

const bagno = {
  client_name: "Mario Bianchi",
  title: "Rifacimento bagno",
  description: "Bagno di 6 mq: demolizioni, pavimento e rivestimento, sanitari",
  indirizzo_lavori: "Via Manzoni 12, Roma",
  default_vat_rate: 10,
  items: [
    { name: "Demolizione rivestimenti e pavimenti", quantity: 6, unit_of_measure: "mq", unit_price: 19, vat_rate: 10 },
    { name: "Rimozione sanitari", quantity: 1, unit_of_measure: "fisso", unit_price: 130, vat_rate: 10 },
    { name: "Posa rivestimento", description: "Piastrelle 30x60 su pareti", quantity: 18, unit_of_measure: "mq", unit_price: 38, vat_rate: 10 },
    { name: "Adesivo C2TE", quantity: 42.5, unit_of_measure: "kg", unit_price: 0.72, vat_rate: 10 },
  ],
};

describe("computo dalle voci del bot", () => {
  it("lo schema dell'app lo accetta e il totale coincide", () => {
    const c = computoDaVoci(bagno, null, id);
    const bozza = leggiBozzaComputo(JSON.stringify(c.payload));
    expect(bozza.voci).toHaveLength(4);
    expect(bozza.ivaModalita).toBe("applicata");
    expect(bozza.ivaAliquota).toBe("10");
    expect(c.imponibile).toBe(114 + 130 + 684 + 30.6);
    expect(totaleElencoComputo(bozza)).toBeCloseTo(c.totale, 2);
  });
  it("numeri all'italiana, a corpo e descrizioni unite", () => {
    const c = computoDaVoci(bagno, null, id);
    const voci = c.payload.voci as Record<string, unknown>[];
    expect(voci[1]).toMatchObject({ unita: "a corpo", corpo: true, quantita: "1", prezzo: "130" });
    expect(voci[2]).toMatchObject({ descrizione: "Posa rivestimento — Piastrelle 30x60 su pareti", quantita: "18", prezzo: "38" });
    expect(voci[3]).toMatchObject({ quantita: "42,5", prezzo: "0,72", unita: "kg" });
  });
  it("eredita il modello dell'azienda come un computo nuovo dell'editor", () => {
    const c = computoDaVoci(bagno, { formatoPredefinito: "tecnico", condizioni: "Validità 30 giorni", condizioniContrattuali: "# Pagamenti\n- 30% all'ordine",
      sezioni: { indice: false }, mostraFirma: false }, id);
    const bozza = leggiBozzaComputo(JSON.stringify(c.payload));
    expect(bozza.formatoPdf).toBe("tecnico");
    expect(bozza.condizioni).toBe("Validità 30 giorni");
    expect(bozza.condizioniContrattuali).toContain("30% all'ordine");
    expect(bozza.sezioniPdf.indice).toBe(false);
    expect(bozza.sezioniPdf.firme).toBe(false);
    expect(bozza.sezioniPdf.copertina).toBe(true);
  });
  it("niente costi privati nel payload (il database li rifiuta)", () => {
    const c = computoDaVoci(bagno, null, id);
    expect(JSON.stringify(c.payload)).not.toMatch(/"costo"/);
  });
  it("dati mancanti: errori chiari, nessun computo a metà", () => {
    expect(() => computoDaVoci({ ...bagno, items: [] }, null, id)).toThrow(/Nessuna voce/);
    expect(() => computoDaVoci({ ...bagno, default_vat_rate: undefined, items: [{ name: "X", quantity: 1, unit_price: 1 }] }, null, id)).toThrow(/aliquota IVA/);
    expect(() => computoDaVoci({ ...bagno, items: [{ name: "X", quantity: 0, unit_price: 1, vat_rate: 10 }] }, null, id)).toThrow(/quantità/);
    expect(() => computoDaVoci({ ...bagno, client_name: "" }, null, id)).toThrow(/cliente/);
    expect(() => computoDaVoci({ ...bagno, default_vat_rate: undefined, items: [{ name: "A", quantity: 1, unit_price: 1, vat_rate: 10 }, { name: "B", quantity: 1, unit_price: 1, vat_rate: 22 }] }, null, id))
      .toThrow(/aliquote IVA diverse/);
  });
  it("unità", () => {
    expect(unitaComputo("A corpo")).toEqual({ unita: "a corpo", corpo: true });
    expect(unitaComputo("")).toEqual({ unita: "cad", corpo: false });
    expect(unitaComputo("mq")).toEqual({ unita: "mq", corpo: false });
  });
});
