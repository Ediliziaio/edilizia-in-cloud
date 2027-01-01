// Casi A–D del collaudo subappalti, letti dalle funzioni che riempiono le schermate. Attesi scritti a mano.
import { describe, expect, it } from "vitest";
import { righeContratti, sintesi } from "@/lib/subappaltatori/quadroCantiere";
import { riepilogoContratto } from "@/lib/subappaltatori/riconciliazioneContratto";
import { confrontoCommessa } from "@/lib/subappaltatori/confrontoCommessa";

const ditta = (importo: number, budget: number, acconto = 0) => ({
  contratto: { importo_contrattuale: importo, oneri_sicurezza: 0, acconto_importo: acconto, elenco_lavori: [] as unknown },
  sal: [] as Parameters<typeof riepilogoContratto>[1], fatture: [] as Parameters<typeof riepilogoContratto>[2],
  ritenute: [] as Parameters<typeof riepilogoContratto>[3],
  storico: [{ budget, offerta: null as number | null, versione: 1, motivo: "", inserito_il: "2027-01-01" }],
});
const sal1 = { id: "s1", numero_sal: 1, importo_lordo: 550, ritenuta_importo: 27.5, acconto_recuperato: 100, importo_netto: 422.5, pagato_registrato: 200, stato: "verificato" };
const sal2 = { id: "s2", numero_sal: 2, importo_lordo: 440, ritenuta_importo: 22, acconto_recuperato: 0, importo_netto: 418, pagato_registrato: 0, stato: "verificato" };
const acconto = { id: "fa", stato: "contabilizzata", imponibile_totale: 100, subappalto_acconto: true };
const garanzia = [{ id: "r1", importo: 27.5, stato: "trattenuta" }, { id: "r2", importo: 22, stato: "trattenuta" }];
// A 60 × 22 su 60 × 24; B 40 × 25 su 40 × 24.
const A = () => ditta(1320, 1440, 100), B = () => ditta(1000, 960);
const righe = (a: ReturnType<typeof ditta>, b: ReturnType<typeof ditta>) => righeContratti([sintesi("a", "Alfa", a), sintesi("b", "Beta", b)]).map(r => r.valori);
const somma = (v: ReturnType<typeof righe>, k: "budget" | "consuntivo" | "aFinire" | "finale" | "delta") => v.reduce((t, r) => t + (r[k] ?? 0), 0);

describe("collaudo subappalti: casi A–D", () => {
  it("B: 2.320 impegnati su 2.400, consuntivo zero, risparmio 80", () => {
    const v = righe(A(), B());
    expect([somma(v, "budget"), somma(v, "consuntivo"), somma(v, "aFinire"), somma(v, "finale"), somma(v, "delta")]).toEqual([2400, 0, 2320, 2320, -80]);
  });
  it("C: SAL 550, netto 422,50, pagati 200, restano 222,50; l'acconto non si scala due volte", () => {
    const c = riepilogoContratto(A().contratto, [sal1], [acconto], garanzia.slice(0, 1));
    expect([c.approvato, c.pagato, c.daPagare, c.ritenuteTrattenute, c.accontoDaRecuperare]).toEqual([550, 200, 222.5, 27.5, 0]);
    expect(c.maturatoNonFatturato).toBe(450);
  });
  it("C: la fattura del SAL non aggiunge costo", () => {
    const f = { id: "f1", stato: "contabilizzata", imponibile_totale: 450, sal_subappaltatore_id: "s1" };
    const c = riepilogoContratto(A().contratto, [sal1], [acconto, f], garanzia.slice(0, 1));
    expect([c.approvato, c.fatturato, c.maturatoNonFatturato]).toEqual([550, 550, 0]);
    expect(c.avvisi).toEqual([]);
  });
  it("D: cumulato 990, ritenute 49,50, residuo 330 + 1.000, costo finale 2.320", () => {
    const a = A(); a.sal = [sal1, sal2]; a.fatture = [acconto]; a.ritenute = garanzia;
    const c = riepilogoContratto(a.contratto, a.sal, a.fatture, a.ritenute);
    expect([c.eseguito, c.ritenuteTrattenute, c.residuo, c.daPagare]).toEqual([990, 49.5, 330, 640.5]);
    const v = righe(a, B());
    expect([somma(v, "consuntivo"), somma(v, "aFinire"), somma(v, "finale"), somma(v, "delta")]).toEqual([990, 1330, 2320, -80]);
  });
  it("lo scostamento è positivo quando c'è un extracosto", () => {
    expect(righe(B(), B()).map(r => r.delta)).toEqual([40, 40]);
  });
  it("svincolo: la garanzia esce dal trattenuto e non cambia costo né netto", () => {
    const prima = riepilogoContratto(A().contratto, [sal1, sal2], [acconto], garanzia);
    const dopo = riepilogoContratto(A().contratto, [sal1, sal2], [acconto], garanzia.map(r => ({ ...r, stato: "svincolata" })));
    expect([dopo.ritenuteTrattenute, dopo.ritenuteSvincolate]).toEqual([0, 49.5]);
    expect([dopo.approvato, dopo.daPagare]).toEqual([prima.approvato, prima.daPagare]);
  });
  it("E: la variante approvata alza il contratto, non i SAL già emessi", () => {
    const e = { ...ditta(11000, 10000), varianti: [{ id: "v", importo_prima: 10000, oneri_prima: 0, importo_dopo: 11000, oneri_dopo: 0, motivo: "Opere", created_at: "" }], quadri: [] as Parameters<typeof confrontoCommessa>[0]["quadri"], misure: [] as Parameters<typeof confrontoCommessa>[0]["misure"] };
    e.sal = [3000, 2500].map((importo_lordo, i) => ({ id: "e" + i, numero_sal: i + 1, importo_lordo, ritenuta_importo: 0, importo_netto: importo_lordo, stato: "verificato" }));
    const c = confrontoCommessa(e);
    expect([c.iniziale, c.varianti, c.conto.approvato, c.conto.residuo]).toEqual([10000, 1000, 5500, 5500]);
  });
});
