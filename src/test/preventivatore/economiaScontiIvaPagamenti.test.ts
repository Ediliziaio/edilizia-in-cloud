import { describe, expect, it } from "vitest";
import { analizzaEconomia, pianiPredefiniti, rataVuota } from "@/lib/computo/economiaComputo";
import { bozzaVuota, voceVuota, type BozzaComputo } from "@/lib/computo/editorNativo";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";

const riga = (id: string, prezzo: string, costo: string, sicurezza = false) => ({
  ...voceVuota(), id, descrizione: id, capitolo: "Lavori", unita: "corpo", corpo: true,
  quantita: "1", prezzo, costo, sicurezza,
  progressione_dati: progressioneIniziale({ quantita: 1, vendita: Number(prezzo), costo: Number(costo), basePrezzo: "corpo" }),
});
function lavoro(prezzo = "10000", costo = "6000"): BozzaComputo {
  const b = bozzaVuota(); b.voci = [riga("Ristrutturazione", prezzo, costo)];
  b.ivaModalita = "applicata"; b.ivaAliquota = "22";
  b.cronoprogramma.fasi = [{ id: "f1", nome: "Lavori", inizio: 1, durata: 40, nota: "" }];
  b.pianoPagamenti.rate = pianiPredefiniti(40)[0].rate();
  return b;
}
const somma = (valori: (number | null)[]) => Math.round(valori.reduce<number>((s, n) => s + (n ?? 0), 0) * 100) / 100;

describe("simulazioni Economia: valori indipendenti di sconti, IVA e pagamenti", () => {
  it.each([
    ["bagno, sconto 5%, IVA22", "percentuale", "5", "22", 500, 9500, 11590, 3500],
    ["appartamento, sconto euro750, IVA10", "importo", "750", "10", 750, 9250, 10175, 3250],
    ["facciata, sconto12.5%, IVA10", "percentuale", "12,5", "10", 1250, 8750, 9625, 2750],
    ["impianti, senza sconto IVA4", "nessuno", "", "4", 0, 10000, 10400, 4000],
    ["infissi, IVA0 esplicita", "nessuno", "", "0", 0, 10000, 10000, 4000],
    ["omaggio100% con costi noti", "percentuale", "100", "22", 10000, 0, 0, -6000],
  ] as const)("%s", (_nome, tipo, valore, iva, sconto, netto, totale, margine) => {
    const b = lavoro(); b.sconto = { tipo, valore, descrizione: "" }; b.ivaAliquota = iva;
    const a = analizzaEconomia(b);
    expect(a).toMatchObject({ sconto, netto, totaleCliente: totale, costo: 6000, margine });
    expect(somma(a.rate.map(r => r.importo))).toBe(totale);
    expect(a.cassa?.at(-1)?.saldo).toBe(margine);
  });
  it("sicurezza300 non scontabile:10% solo su10000, IVA10 su9300", () => {
    const b = lavoro(); b.voci.push(riga("Sicurezza", "300", "200", true));
    b.sconto = { tipo: "percentuale", valore: "10", descrizione: "" }; b.ivaAliquota = "10";
    expect(analizzaEconomia(b)).toMatchObject({ totaleLavori: 10300, sconto: 1000, netto: 9300, totaleCliente: 10230, costo: 6200, margine: 3100 });
  });
  it("IVA non applicabile: contratto10000 senza alterare costo/margine", () => {
    const b = lavoro(); b.ivaModalita = "non-applicabile";
    expect(analizzaEconomia(b)).toMatchObject({ totaleCliente: 10000, costo: 6000, margine: 4000 });
  });
  it("IVA da definire: percentuali conservate, nessun importo cliente inventato", () => {
    const b = lavoro(); b.ivaModalita = "da-definire";
    const a = analizzaEconomia(b); expect(a.totaleCliente).toBeNull();
    expect(a.rate.every(r => r.importo === null)).toBe(true); expect(a.errorePiano).toBe("");
    expect(a.cassa?.at(-1)?.saldo).toBe(4000);
  });
  it("IVA invalida: nessun importo definitivo delle rate", () => {
    const b = lavoro(); b.ivaAliquota = "101";
    const a = analizzaEconomia(b); expect(a.totaleCliente).toBeNull(); expect(a.rate.every(r => r.importo === null)).toBe(true);
  });
  it.each(["10001", "testo"])("sconto invalido %s: non propone rate sul prezzo senza sconto", valore => {
    const b = lavoro(); b.sconto = { tipo: "importo", valore, descrizione: "" };
    const a = analizzaEconomia(b);
    expect(a.margine).toBeNull(); expect(a.cassa).toBeNull(); expect(a.totaleCliente).toBeNull();
    expect(a.rate.every(r => r.importo === null)).toBe(true);
  });
  it("rate33.33/33.33/33.34: il saldo assorbe i centesimi su12.22", () => {
    const b = lavoro("10.02", "6"); b.pianoPagamenti.rate.forEach((r, i) => { r.percentuale = i === 2 ? "33,34" : "33,33"; });
    const a = analizzaEconomia(b); expect(a.totaleCliente).toBe(12.22);
    expect(a.rate.map(r => r.importo)).toEqual([4.07, 4.07, 4.08]);
    expect(somma(a.rate.map(r => r.importoNetto))).toBe(10.02); expect(a.cassa?.at(-1)?.saldo).toBe(4.02);
  });
  it.each([["90", /devono fare 100/], ["110", /100%/]] as const)("piano%s%% riconosciuto incompleto", (perc, errore) => {
    const b = lavoro(); b.pianoPagamenti.rate = [{ ...rataVuota("Saldo"), percentuale: perc }];
    const a = analizzaEconomia(b); expect(a.errorePiano).toMatch(errore); expect(a.cassa).toBeNull();
  });
  it("rate-10%+110% non diventano un piano valido per compensazione", () => {
    const b = lavoro(); b.pianoPagamenti.rate = [
      { ...rataVuota("Acconto"), percentuale: "-10" }, { ...rataVuota("Saldo"), percentuale: "110" },
    ];
    const a = analizzaEconomia(b); expect(a.errorePiano).not.toBe(""); expect(a.cassa).toBeNull();
    expect(a.rate.every(r => r.importo === null)).toBe(true);
  });
  it("SAL a misura: stime e cassa chiudono al centesimo senza diventare rate contrattuali", () => {
    const b = lavoro("100.01", "60"); b.pianoPagamenti.rate = pianiPredefiniti(40)[1].rate();
    const a = analizzaEconomia(b); expect(a.errorePiano).toBe(""); expect(a.quotaAMisura).toBe(60);
    expect(a.rate.filter(r => r.rata.base === "avanzamento").every(r => r.importo === null && r.trattenuta === 0)).toBe(true);
    expect(somma(a.rate.map(r => r.importo ?? r.stima))).toBe(122.01);
    expect(a.cassa?.at(-1)?.saldo).toBe(40.01);
  });
  it("ritenuta5% sulle rate fisse, svincolo e cassa finale sul margine", () => {
    const b = lavoro(); b.pianoPagamenti.ritenuta = { percentuale: "5", su: "tutte", svincolo: "mesi", mesi: 12 };
    const a = analizzaEconomia(b); expect(a.ritenuta?.totale).toBe(500); expect(a.cassa?.at(-1)?.saldo).toBe(4000);
  });
  it("ritenuta5% su3SAL a misura non crea centesimi nella cassa finale", () => {
    const b = lavoro("100.01", "60");
    b.pianoPagamenti.rate = pianiPredefiniti(60)[2].rate(); //10+3SAL+10
    b.pianoPagamenti.ritenuta = { percentuale: "5", su: "sal", svincolo: "collaudo", mesi: 12 };
    const a = analizzaEconomia(b); expect(a.errorePiano).toBe(""); expect(a.cassa?.at(-1)?.saldo).toBe(40.01);
    expect(somma(a.rate.map(r => r.importo ?? r.stima))).toBe(122.01);
  });
  it("ritenuta invalida non genera flussi fittizi", () => {
    const b = lavoro(); b.pianoPagamenti.ritenuta.percentuale = "105";
    const a = analizzaEconomia(b); expect(a.errorePiano).toMatch(/ritenuta/i); expect(a.cassa).toBeNull();
  });
  it("50/50/0 non assegna un saldo negativo alla rata allo0%", () => {
    const b = lavoro("100.01", "60"); b.ivaAliquota = "0";
    b.pianoPagamenti.rate.forEach((r, i) => { r.percentuale = i === 2 ? "0" : "50"; });
    const a = analizzaEconomia(b);
    expect(a.rate.map(r => r.importo)).toEqual([50.01, 50, 0]);
    expect(a.rate.map(r => r.importoNetto)).toEqual([50.01, 50, 0]);
    expect(a.cassa?.at(-1)?.saldo).toBe(40.01);
  });
  it.each(["applicata", "da-definire"] as const)("1centesimo con molte quote positive, IVA%s: nessuna rata netta negativa", ivaModalita => {
    const b = lavoro("0.01", "0.01"); b.ivaAliquota = "0"; b.ivaModalita = ivaModalita;
    b.pianoPagamenti.rate = Array.from({ length: 10 }, (_, i) => ({ ...rataVuota(`Rata${i + 1}`), percentuale: "10" }));
    const a = analizzaEconomia(b);
    expect(a.rate.every(r => r.importoNetto >= 0)).toBe(true);
    expect(somma(a.rate.map(r => r.importoNetto))).toBe(0.01);
    expect(a.rate.every(r => r.importo === null || r.importo >= 0)).toBe(true);
    expect(a.cassa?.at(-1)?.saldo).toBe(0);
  });
  it("fisse99.99% e SAL0.01% su2centesimi non creano SAL negativo", () => {
    const b = lavoro("0.02", "0.01"); b.ivaAliquota = "0";
    b.pianoPagamenti.rate = [
      ...Array.from({ length: 3 }, (_, i) => ({ ...rataVuota(`Fissa${i + 1}`), percentuale: "33.33" })),
      { ...rataVuota("SAL"), base: "avanzamento" },
    ];
    const a = analizzaEconomia(b);
    expect(a.errorePiano).toBe("");
    expect(a.rate.every(r => (r.importo ?? r.stima ?? 0) >= 0)).toBe(true);
    expect(somma(a.rate.map(r => r.importo ?? r.stima))).toBe(0.02);
    expect(a.cassa?.at(-1)?.saldo).toBe(0.01);
  });
  it("cinque rate fisse su2centesimi redistribuiscono il resto se l’ultima positiva non lo può assorbire", () => {
    const b = lavoro("0.02", "0.01"); b.ivaAliquota = "0";
    b.pianoPagamenti.rate = ["25", "25", "25", "24", "1"].map((percentuale, i) => ({ ...rataVuota(`Rata${i + 1}`), percentuale }));
    const a = analizzaEconomia(b);
    expect(a.rate.every(r => r.importoNetto >= 0 && r.importo! >= 0)).toBe(true);
    expect(somma(a.rate.map(r => r.importo))).toBe(0.02);
    expect(a.cassa?.at(-1)?.saldo).toBe(0.01);
  });
});
