import { describe, expect, it } from "vitest";
import { calcolaParete, leggiParete } from "@/lib/preventivi/pareteDaPrezzario";
import { CAMPANIA_2026, TIPI_TAVOLE } from "./_campania2026";

const tipo = (codice: string) => TIPI_TAVOLE.find(t => t[0] === codice)![1];
const prezzo = (codice: string, altezza: number | null = 2.7, voci = CAMPANIA_2026) => calcolaParete(tipo(codice), altezza, voci);

describe("che parete chiede la tavola", () => {
  it("conta le lastre speciali su un lato o su tutti e due", () => {
    expect(leggiParete(tipo("PAR 01"))).toEqual({ controparete: false, umidi: 0, fuoco: 0, piombo: null });
    expect(leggiParete(tipo("PAR 02"))).toMatchObject({ umidi: 1, fuoco: 0 });
    expect(leggiParete(tipo("PAR 04"))).toMatchObject({ umidi: 2 });
    expect(leggiParete(tipo("PAR 05"))).toMatchObject({ fuoco: 2 });
    expect(leggiParete(tipo("PAR 06bis"))).toEqual({ controparete: true, umidi: 0, fuoco: 1, piombo: null });
    expect(leggiParete(tipo("PAR 13"))).toEqual({ controparete: false, umidi: 0, fuoco: 1, piombo: { mm: 4, altezza: 2.2 } });
  });
  it("non indovina le pareti che non riconosce", () => {
    expect(leggiParete(tipo("PAR 24"))).toBeNull(); expect(leggiParete(tipo("CON 01"))).toBeNull();
    expect(leggiParete("parete divisoria con lastra di cartongesso standard su un lato e muratura sull'altro")).toBeNull();
    expect(leggiParete("parete divisoria con doppia lastra di cartongesso standard su ambo i lati e schermatura al piombo da definire")).toBeNull();
  });
});
describe("il prezzo dalle voci equivalenti della Campania 2026", () => {
  it("parete e controparete semplici prendono la voce a doppia lastra, non quelle in gesso fibra o i sovrapprezzi", () => {
    expect(prezzo("PAR 01")).toMatchObject({ prezzo: 52.17, codici: ["CAM26_E22.010.010.B"] });
    expect(prezzo("PAR 06")).toMatchObject({ prezzo: 36.15, codici: ["CAM26_E22.010.010.J"] });
  });
  it("ogni lastra speciale aggiunge solo la sua differenza", () => {
    expect(prezzo("PAR 02")).toMatchObject({ prezzo: 55.52, codici: ["CAM26_E22.010.010.B", "CAM26_E22.010.010.F"] });
    expect(prezzo("PAR 03")!.prezzo).toBe(63.68); expect(prezzo("PAR 04")!.prezzo).toBe(58.87); expect(prezzo("PAR 05")!.prezzo).toBe(75.18);
    expect(prezzo("PAR 06bis")).toMatchObject({ prezzo: 47.66, codici: ["CAM26_E22.010.010.J", "CAM26_E22.010.010.H"] });
  });
  it("il piombo conta per la sua altezza e gli spessori alti si fanno con più lastre", () => {
    expect(prezzo("PAR 07")).toMatchObject({ prezzo: 114.36, codici: ["CAM26_E22.010.010.B", "CAM26_H05.010.010.B"] });
    expect(prezzo("PAR 10")).toMatchObject({ prezzo: 311.73, codici: ["CAM26_E22.010.010.B", "CAM26_H05.010.010.C", "CAM26_H05.010.010.B"] });
    expect(prezzo("PAR 23")!.prezzo).toBe(319.48);
    expect(prezzo("PAR 07")!.conto).toContain("2,20/2,70");
  });
  it("senza l'altezza del muro il piombo non si può ripartire: niente prezzo", () => { expect(prezzo("PAR 07", null)).toBeNull(); expect(prezzo("PAR 01", null)!.prezzo).toBe(52.17); });
  it("senza una voce sicura, o con due voci uguali tra cui scegliere, non propone niente", () => {
    expect(prezzo("PAR 24")).toBeNull();
    expect(prezzo("PAR 03", 2.7, CAMPANIA_2026.filter(v => !v.code.endsWith("E22.010.010.H")))).toBeNull();
    const b = CAMPANIA_2026.find(v => v.code.endsWith("E22.010.010.B"))!;
    expect(prezzo("PAR 01", 2.7, [...CAMPANIA_2026, { ...b, id: "c0000000-0000-4000-a000-000000000099", code: "CAM26_X", price: 70 }])).toBeNull();
  });
});
