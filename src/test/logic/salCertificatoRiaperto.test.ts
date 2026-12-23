// Il certificato di una bozza di SAL, quando la si riapre (22/12/2026): quello che era calcolato torna a seguire i
// lavori, quello scritto a mano resta scritto. Prima il recupero dell'acconto restava fermo al valore salvato.
import { describe, expect, it } from "vitest";
import type { SalCertificato } from "@/lib/orders/salCertificato";
import { campiDelCertificatoSalvato, certificatoNelModulo, type Arrotondamento } from "@/lib/orders/salNuovoVerbale";

// La commessa di prova: 63.200 con la variante, acconto di 18.000 senza IVA, ritenuta 5%.
const opzioni = { anticipazione: 18000, contratto: 63200, ritenutaContratto: 5 };
const sal1 = certificatoNelModulo({ cumulativo: 28480, precedente: null, giaMaturato: 0, ...opzioni });
const sal2 = certificatoNelModulo({ cumulativo: 44600, precedente: sal1, giaMaturato: 28480, ...opzioni });
const contesto = { precedente: sal2, giaMaturato: 44600, ...opzioni };
/** Il modulo riaperto: i campi che tornano, coi lavori di adesso. */
const riaperto = (salvato: SalCertificato, cumulativo: number) => {
  const c = campiDelCertificatoSalvato(salvato, contesto);
  return certificatoNelModulo({ cumulativo, ...contesto, ritenutaPct: salvato.ritenuta_pct, altreDetrazioni: c.altreDetrazioni,
    recupero: c.recupero, varianti: c.varianti, nota: salvato.altre_detrazioni_nota, arrotonda: c.arrotonda });
};

describe("Il certificato di una bozza riaperta", () => {
  it("i due SAL di partenza sono quelli fatti a mano", () => {
    expect([sal1.ritenuta, sal1.recupero_anticipazione, sal1.netto]).toEqual([1424, 8111.39, 18944.61]);
    expect([sal2.ritenuta, sal2.recupero_anticipazione, sal2.netto]).toEqual([2230, 12702.53, 10722.86]);
  });

  it("tutto calcolato: i campi tornano vuoti, e cambiando i lavori il recupero li segue", () => {
    const bozza = certificatoNelModulo({ cumulativo: 50200, ...contesto });
    expect(bozza.netto).toBe(3725.06);
    expect(campiDelCertificatoSalvato(bozza, contesto)).toEqual({ altreDetrazioni: null, recupero: null, varianti: null, arrotonda: 0 });
    // Fino al saldo: 63.200 − 3.160 di ritenuta − 18.000 di acconto − 29.667,47 già certificati
    expect(riaperto(bozza, 63200)).toMatchObject({ ritenuta: 3160, recupero_anticipazione: 18000, netto: 12372.53 });
  });

  it("scritti a mano restano scritti, anche a zero", () => {
    const bozza = certificatoNelModulo({ cumulativo: 50200, ...contesto, recupero: 0, altreDetrazioni: 120, nota: "Penale" });
    expect(campiDelCertificatoSalvato(bozza, contesto)).toMatchObject({ recupero: 0, altreDetrazioni: 120 });
    expect(riaperto(bozza, 63200)).toMatchObject({ recupero_anticipazione: 0, altre_detrazioni: 120, altre_detrazioni_nota: "Penale" });
    // Le detrazioni del certificato prima tolte apposta: lo zero non è «vuoto».
    const conPenale = { ...sal2, altre_detrazioni: 300 };
    const tolta = certificatoNelModulo({ cumulativo: 50200, ...contesto, precedente: conPenale, altreDetrazioni: 0 });
    expect(campiDelCertificatoSalvato(tolta, { ...contesto, precedente: conPenale }).altreDetrazioni).toBe(0);
  });

  it("l'arrotondamento è quello della bozza, non quello del certificato prima", () => {
    const di = (arrotonda: Arrotondamento, precedente = sal2) =>
      campiDelCertificatoSalvato(certificatoNelModulo({ cumulativo: 50200, ...contesto, precedente, arrotonda }), { ...contesto, precedente }).arrotonda;
    expect([di(0), di(10), di(100)]).toEqual([0, 10, 100]);
    // Prima si arrotondava a 100 €, questa bozza no: riaprirla non deve cambiarle il netto.
    const arrotondato = certificatoNelModulo({ cumulativo: 44600, precedente: sal1, giaMaturato: 28480, ...opzioni, arrotonda: 100 });
    expect(arrotondato.rinviato).toBeGreaterThan(0);
    expect([di(0, arrotondato), di(100, arrotondato)]).toEqual([0, 100]);
  });

  it("quanto era variante resta diviso, e non supera mai i lavori", () => {
    const bozza = certificatoNelModulo({ cumulativo: 50200, ...contesto, varianti: 3200 });
    expect([bozza.lavori_contrattuali, bozza.varianti]).toEqual([47000, 3200]);
    expect(campiDelCertificatoSalvato(bozza, contesto).varianti).toBe(3200);
    expect(riaperto(bozza, 63200)).toMatchObject({ lavori_contrattuali: 60000, varianti: 3200, netto: 12372.53 });
    expect(certificatoNelModulo({ cumulativo: 1000, precedente: null, giaMaturato: 0, varianti: 3200 })).toMatchObject({ lavori_contrattuali: 0, varianti: 1000 });
  });

  it("riaperta e risalvata senza toccare niente è identica al centesimo", () => {
    let provati = 0;
    for (const cumulativo of [44600.01, 47333.33, 50200, 58999.99, 63200])
      for (const ritenutaPct of [null, 0, 0.5, 10])
        for (const recupero of [null, 0, 13000.55])
          for (const altreDetrazioni of [null, 0, 250.1])
            for (const varianti of [null, 3200])
              for (const arrotonda of [0, 10, 100] as const) {
                const salvato = certificatoNelModulo({ cumulativo, ...contesto, ritenutaPct, recupero, altreDetrazioni, varianti, arrotonda });
                expect(riaperto(salvato, cumulativo)).toEqual(salvato);
                provati++;
              }
    expect(provati).toBe(1080);
  });
});
