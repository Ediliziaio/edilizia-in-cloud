// Gli importi di tre computi, calcolati il 25/12/2026 prima di rifare la schermata: IVA mista, detrazioni nelle misure,
// mille voci. Se un numero qui cambia, è cambiato il conto del cliente, non la grafica.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { computoGrande, computoMedio, computoPiccolo } from "@/test/fixtures/computiDiProva";
import { calcolaVoceVeloce } from "@/lib/computo/calcoloVeloce";
import { calcolaVoce, vociDaBozza, type BozzaComputo } from "@/lib/computo/editorNativo";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { riepilogoElencoComputo } from "@/lib/computo/totaleComputo";

const impronta = (b: BozzaComputo) => createHash("sha256").update(vociDaBozza(b)
  .map((v) => `${v.id}|${v.quantita}|${v.prezzo_unitario_computo}|${v.importo_computo}|${v.misure.map((m) => m.quantita).join(",")}`).join("\n")).digest("hex");

describe("importi del computo, fermi al centesimo", () => {
  it("piccolo: 5 voci, sconto e due aliquote", () => {
    const b = computoPiccolo();
    expect(riepilogoElencoComputo(b)).toEqual({ lavori: 4270.22, sconto: 137.21, imponibile: 4133.01, iva: 599.13, totale: 4732.14 });
    expect(calcolaIvaComputo(4133.01, b).righeIva).toEqual([
      { aliquota: 10, imponibile: 2584.43, iva: 258.44 }, { aliquota: 22, imponibile: 1548.58, iva: 340.69 }]);
    expect(vociDaBozza(b).map((v) => v.importo_computo)).toEqual([533.44, 1204.29, 932.5, 1249.99, 350]);
    expect(impronta(b)).toBe("e7fea1dc3a298e7022b85db22c2fd3ff2c57572272c6d7f3cf59ecf2682ace0e");
  });

  it("medio: 40 voci con i vuoti tolti nelle misure", () => {
    const b = computoMedio();
    expect(riepilogoElencoComputo(b)).toEqual({ lavori: 58986.26, sconto: 0, imponibile: 58986.26, iva: 5898.63, totale: 64884.89 });
    expect(impronta(b)).toBe("aeb8ba04f77e82902ae592d55d58d1ec094bb21443c70af832a5c161be4a2660");
  });

  it("grande: 1.000 voci in 100 capitoli", () => {
    const b = computoGrande();
    expect(riepilogoElencoComputo(b)).toEqual({ lavori: 4097626.4, sconto: 0, imponibile: 4097626.4, iva: 409762.64, totale: 4507389.04 });
    expect(impronta(b)).toBe("375b46f3f1f8e000afd1299bdd1044ab3b9e45e355393d8c58a79cee0b9655f7");
  });

  it("il conto tenuto a mente dà gli stessi numeri, e si rifà quando la voce cambia", () => {
    for (const voce of [...computoPiccolo().voci, ...computoMedio().voci]) for (const senzaPrezzi of [false, true]) {
      expect(calcolaVoceVeloce(voce, senzaPrezzi)).toEqual(calcolaVoce(voce, senzaPrezzi));
      expect(calcolaVoceVeloce(voce, senzaPrezzi)).toBe(calcolaVoceVeloce(voce, senzaPrezzi));
    }
    const [voce] = computoPiccolo().voci;
    calcolaVoceVeloce(voce);
    expect(calcolaVoceVeloce({ ...voce, prezzo: "20" }).importo).toBe(569);
  });
});
