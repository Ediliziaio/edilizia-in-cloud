import { describe, expect, it } from "vitest";
import { buildRigaFromItem, type RigaComposerItem } from "@/components/orders/RigheComposer";
import { articoliOltreContratto, righeScontoContratto } from "@/lib/orders/scontoContratto";
import { scontoGlobaleDaApplicare, parseContractExtract } from "@/lib/orders/contractExtract";
import { ordineDaTabellaOda } from "@/lib/orders/importaTabellaOda";

const voce = (id: string, prezzo: number, iva = 10, sconto = 0): RigaComposerItem =>
  ({ id, name: id, description: null, quantity: 1, unit_price: prezzo, vat_rate: iva, discount_percent: sconto, position: 0 });
const righe = (...v: RigaComposerItem[]) => v.map((x) => buildRigaFromItem(x, 10));
const imponibile = (r: { imponibile: number }[]) => Math.round(r.reduce((s, x) => s + x.imponibile, 0) * 100) / 100;

describe("lo sconto dalla commessa ai documenti", () => {
  it("lo sconto della riga si applica una volta: 1.000 −10% fa 900, non 810", () => {
    expect(righe(voce("a", 1000, 10, 10))[0]).toMatchObject({ prezzo_unitario: 1000, sconto_percentuale: 10, imponibile: 900, imposta: 90, totale_riga: 990 });
  });
  it("lo sconto sul totale diventa una riga: articoli 10.000, commessa 9.000", () => {
    const tutti = righe(voce("a", 6000), voce("b", 4000));
    const sconto = righeScontoContratto(tutti, tutti, 9000, "Sconto");
    expect(imponibile([...tutti, ...sconto])).toBe(9000);
    expect(sconto).toHaveLength(1);
    expect(sconto[0]).toMatchObject({ descrizione: "Sconto", imposta: -100 });
  });
  it("con più aliquote si divide in proporzione e torna al centesimo", () => {
    const tutti = righe(voce("a", 3333.33, 10), voce("b", 3333.33, 22), voce("c", 3333.34, 4));
    const sconto = righeScontoContratto(tutti, tutti, 9100, "Sconto");
    expect(sconto.map((r) => r.aliquota_iva).sort()).toEqual(["10", "22", "4"]);
    expect(imponibile([...tutti, ...sconto])).toBe(9100);
  });
  it("con una parte degli articoli lo sconto è quello della parte", () => {
    const tutti = righe(voce("a", 6000), voce("b", 4000));
    expect(imponibile(righeScontoContratto([tutti[1]], tutti, 9000, "Sconto"))).toBe(-400);
  });
  it("senza importo, o con articoli che non lo superano, non aggiunge niente", () => {
    const tutti = righe(voce("a", 900, 10, 10));
    for (const contratto of [undefined, 0, 810, 5000]) expect(righeScontoContratto(tutti, tutti, contratto, "Sconto")).toEqual([]);
    expect(articoliOltreContratto(tutti, null)).toBe(0);
  });
});

describe("lo sconto letto dai file", () => {
  const riga = (sconto: unknown) => ordineDaTabellaOda([["Descrizione", "Quantità", "Prezzo", "IVA", "Sconto"], ["Tubi", 1, 100, 22, sconto]]);
  it("«10%» e «50+10»", () => {
    expect(riga("10%").righe[0].sconto_percentuale).toBe(10);
    expect(riga("50+10").righe[0].sconto_percentuale).toBe(55);
  });
  it("uno sconto che non si legge si segnala, non sparisce", () => {
    expect(riga("vedi nota").avvisi.length).toBeGreaterThan(0);
  });
  it("lo sconto del contratto non si applica ai prezzi già scontati", () => {
    const con = (prezzo: number) => scontoGlobaleDaApplicare(parseContractExtract({
      importo_totale_eur: 9000, sconto_globale_pct: 10, voci: [{ descrizione: "Lavori", quantita: 1, prezzo_unitario_eur: prezzo }],
    })!);
    expect(con(10000)).toBe(10);
    expect(con(9000)).toBe(0);
  });
});
