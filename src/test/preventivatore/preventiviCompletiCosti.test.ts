import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { analisiVuota, analizzaPreventivo, risorsaVuota, soldi, type RisorsaCosto } from "@/lib/preventivi/analisiCosti";

// Valori inventati per collaudo aritmetico, non prezzi di mercato né offerte reali.
type Riga = [nome: string, quantita: number, unita: string, prezzo: number, costi: [RisorsaCosto["tipo"], string, number][]];
const bagno: Riga[] = [
  ["Demolizione rivestimenti", 22, "mq", 25, [["manodopera", "Demolitore", 270], ["nolo", "Attrezzatura", 60]]],
  ["Trasporto e conferimento macerie", 1, "a corpo", 300, [["logistica", "Trasportatore e conferimento", 180]]],
  ["Impianto idrico bagno", 1, "a corpo", 1600, [["materiale", "Tubazioni e raccordi", 650], ["manodopera", "Idraulico", 400]]],
  ["Impianto elettrico bagno", 1, "a corpo", 450, [["materiale", "Componenti elettrici", 130], ["manodopera", "Elettricista", 150]]],
  ["Impermeabilizzazione", 6, "mq", 35, [["materiale", "Impermeabilizzante", 60], ["manodopera", "Posa impermeabilizzante", 60]]],
  ["Fornitura e posa pavimento", 6, "mq", 80, [["materiale", "Pavimento e collante", 180], ["manodopera", "Posa pavimento", 120]]],
  ["Fornitura e posa rivestimento", 20, "mq", 75, [["materiale", "Rivestimento e collante", 500], ["manodopera", "Posa rivestimento", 400]]],
  ["Sanitari rubinetteria e box doccia", 1, "a corpo", 1800, [["materiale", "Sanitari e accessori", 1000], ["manodopera", "Montaggio sanitari", 200]]],
];
const appartamento: Riga[] = [
  ["Demolizioni", 40, "mq", 25, [["manodopera", "Demolitori", 500], ["nolo", "Attrezzatura", 100]]],
  ["Trasporto e conferimento macerie", 1, "a corpo", 600, [["logistica", "Trasportatore e conferimento", 350]]],
  ["Nuovi tramezzi", 20, "mq", 65, [["materiale", "Laterizi e malta", 450], ["manodopera", "Muratori", 350]]],
  ["Impianto idrico appartamento", 1, "a corpo", 2200, [["materiale", "Componenti idraulici", 850], ["manodopera", "Idraulico", 550]]],
  ["Impianto elettrico appartamento", 1, "a corpo", 3500, [["materiale", "Componenti elettrici", 1300], ["manodopera", "Elettricista, posa e cablaggio", 900]]],
  ["Massetto", 80, "mq", 25, [["materiale", "Impasto massetto", 700], ["manodopera", "Stesura massetto", 500]]],
  ["Fornitura e posa pavimento", 80, "mq", 65, [["materiale", "Pavimento e collante", 2000], ["manodopera", "Posa pavimento", 1200]]],
  ["Tinteggiatura", 220, "mq", 12, [["materiale", "Pittura e consumabili", 440], ["manodopera", "Imbianchino", 1100]]],
  ["Fornitura e posa infissi", 5, "pz", 700, [["materiale", "Infissi", 1900], ["manodopera", "Montaggio infissi", 400]]],
  ["Fornitura e posa porte", 4, "pz", 350, [["materiale", "Porte", 700], ["manodopera", "Montaggio porte", 200]]],
];

function prepara(righe: Riga[]) {
  const bozza = bozzaVuota();
  bozza.ivaModalita = "applicata";
  bozza.ivaAliquota = "22";
  bozza.voci = righe.map(([descrizione, quantita, unita, prezzo], i) => ({
    ...voceVuota(), id: `riga-${i + 1}`, descrizione, quantita: String(quantita), unita,
    prezzo: String(prezzo), corpo: unita === "a corpo", costo: "",
  }));
  const analisi = analisiVuota();
  for (const [i, riga] of righe.entries()) analisi.voci[`riga-${i + 1}`] = riga[4].map(([tipo, nome, prezzo]) => ({
    ...risorsaVuota(tipo), nome, prezzo: String(prezzo), quantita: "1", fattore: "1", base: "totale",
    fonte: "Dato inventato di collaudo: importo complessivo della risorsa per questa lavorazione",
  }));
  return { bozza, analisi };
}

const scenari = [
  { nome: "bagno", righe: bagno, ricavo: 6890, costo: 4360, margine: 2530, percentuale: 36.71988388969521, iva: 1515.8, totale: 8405.8 },
  { nome: "appartamento", righe: appartamento, ricavo: 23340, costo: 14490, margine: 8850, percentuale: 37.91773778920309, iva: 5134.8, totale: 28474.8 },
];
describe("Preventivi completi inventati: vendita, risorse private e margini", () => {
  it.each(scenari)("$nome: totali e margini coincidono con i conti indipendenti", scenario => {
    const { bozza, analisi } = prepara(scenario.righe);
    const economia = economiaAnalisiComputo(bozza);
    expect(economia.imponibile).toBe(scenario.ricavo);
    expect(economia.voci.map(v => v.vendita)).toEqual(scenario.righe.map(r => r[1] * r[3]));
    const risultato = analizzaPreventivo(analisi, economia.voci, economia.imponibile);
    expect(soldi(risultato.costo)).toBe(scenario.costo);
    expect(soldi(risultato.margine!)).toBe(scenario.margine);
    expect(risultato.percentuale).toBeCloseTo(scenario.percentuale, 8);
    expect(risultato.incompleto).toBe(false);
    expect(risultato.righe.map(r => soldi(r.costo!))).toEqual(scenario.righe.map(r => r[4].reduce((s, costo) => s + costo[2], 0)));
    expect(calcolaIvaComputo(economia.imponibile, bozza)).toMatchObject({ iva: scenario.iva, totale: scenario.totale, errore: "" });
    expect(bozza.voci.every(v => v.costo === "")).toBe(true);
  });
  it.each(scenari)("$nome: una risorsa senza prezzo impedisce un margine definitivo", scenario => {
    const { bozza, analisi } = prepara(scenario.righe);
    analisi.voci["riga-1"][0].prezzo = "";
    const economia = economiaAnalisiComputo(bozza);
    const risultato = analizzaPreventivo(analisi, economia.voci, economia.imponibile);
    expect(risultato.incompleto).toBe(true);
    expect(risultato.costiIncompleti).toBe(true);
    expect(risultato.margine).toBeNull();
    expect(risultato.percentuale).toBeNull();
    expect(economia.imponibile).toBe(scenario.ricavo);
  });
});
