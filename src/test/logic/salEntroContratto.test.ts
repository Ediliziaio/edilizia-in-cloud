// SAL di una commessa scontata (29/12/2026): le fasi sono a prezzo pieno, il contratto no.
import { describe, expect, it } from "vitest";
import { fasiEntroContratto, vociInProporzione } from "@/lib/orders/salEntroContratto";
import { percentualiPrecedenti, vociSalDaFasi, type FasePerSal } from "@/lib/orders/salDaFasi";
import { prepareSalLines } from "@/lib/orders/salDraft";

const fase = (id: string, importo: number | null, extra = 0): FasePerSal => ({ id, name: id, percentuale: 50, importo_venduto: importo, importo_extra: extra });
const importi = (r: { fasi: FasePerSal[] }) => r.fasi.map((f) => f.importo_venduto);
const prec = (voci: Array<[string, number]>) => percentualiPrecedenti(2, [{ id: "s", numero_sal: 1, stato: "emesso",
  sal_voci: voci.map(([id, v]) => ({ descrizione: id, percentuale_avanzamento: 20, importo_contrattuale: v, fase_id: id })) }]);

describe("fasi entro il contratto", () => {
  it("sconto del 10%: ogni fase scende in proporzione e il verbale si salva", () => {
    const r = fasiEntroContratto([fase("a", 4000), fase("b", 6000)], 9000);
    expect(importi(r)).toEqual([3600, 5400]);
    expect(r.ridottoDa).toBe(10000);
    expect(prepareSalLines(vociSalDaFasi(r.fasi), 9000)).toMatchObject({ contractual: 9000, total: 4500 });
  });
  it("torna al centesimo anche con importi che non si dividono", () => {
    const r = fasiEntroContratto([fase("a", 333.33), fase("b", 333.33), fase("c", 333.34)], 910.01);
    expect(importi(r).reduce<number>((s, n) => s + Math.round((n ?? 0) * 100), 0)).toBe(91001);
  });
  it("senza sconto, sotto il contratto o senza contratto leggibile non cambia niente", () => {
    for (const c of [10000, 12000, 9999.99, 0, null, undefined]) {
      expect(fasiEntroContratto([fase("a", 4000), fase("b", 6000)], c)).toMatchObject({ ridottoDa: null, fasi: [{ importo_venduto: 4000 }, { importo_venduto: 6000 }] });
    }
  });
  it("i lavori extra restano al loro prezzo", () => {
    expect(importi(fasiEntroContratto([fase("a", 10000), fase("extra", 1000, 1000)], 10000))).toEqual([9000, 1000]);
    expect(importi(fasiEntroContratto([fase("mista", 11000, 1000)], 10000))).toEqual([10000]);
  });
  it("gli importi del SAL precedente restano quelli: niente sconto due volte, niente certificato che cala", () => {
    const fasi = [fase("a", 4000), fase("b", 6000)];
    expect(importi(fasiEntroContratto(fasi, 9000, prec([["a", 3600], ["b", 5400]])))).toEqual([3600, 5400]);
    // corretti a mano nel primo verbale
    expect(importi(fasiEntroContratto(fasi, 9000, prec([["a", 4000], ["b", 5000]])))).toEqual([4000, 5000]);
    // una fase nuova prende quello che resta
    expect(importi(fasiEntroContratto(fasi, 9000, prec([["a", 4000]])))).toEqual([4000, 5000]);
  });
  it("se i verbali già emessi superano il contratto, o lo scarto è oltre la metà, decide chi compila", () => {
    const fasi = [fase("a", 4000), fase("b", 6000)];
    expect(fasiEntroContratto(fasi, 9000, prec([["a", 4000], ["b", 6000]])).ridottoDa).toBeNull();
    expect(fasiEntroContratto(fasi, 2000).ridottoDa).toBeNull();
    // una fase già certificata portata a 20.000 per errore: si avvisa, non si nasconde
    expect(fasiEntroContratto([fase("a", 4000), fase("b", 20000)], 10000, prec([["a", 4000], ["b", 6000]])).ridottoDa).toBeNull();
  });
  it("una fase senza importo resta da scrivere", () => {
    expect(importi(fasiEntroContratto([fase("a", 10000), fase("b", null)], 9000))).toEqual([9000, null]);
  });
  it("le sottofasi sommano la fase ridotta", () => {
    const f = { ...fase("a", 10000), sottofasi: [{ id: "s1", name: "x", voci: [{ quantita: 1, unita: "m", importo: 4000 }] }, { id: "s2", name: "y", voci: [{ quantita: 1, unita: "m", importo: 6000 }] }] };
    expect(vociSalDaFasi(fasiEntroContratto([f], 9000).fasi)[0].sottofasi?.map((s) => s.importo_contrattuale)).toEqual([3600, 5400]);
  });
  it("le voci di una fase ridotta sommano la fase ridotta, al centesimo; altrimenti restano com'erano", () => {
    const voci = [{ importo: 333.33 }, { importo: 333.33 }, { importo: 333.34 }, { importo: null }];
    const r = vociInProporzione(voci, 1000, 910.01);
    expect(r.reduce((s, v) => s + Math.round((v.importo ?? 0) * 100), 0)).toBe(91001);
    expect(r[3].importo).toBeNull();
    expect(vociInProporzione(voci, 1000, 1000)).toEqual(voci);
    expect(vociInProporzione(voci, 0, 0)).toEqual(voci);
  });
});
