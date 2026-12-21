import { it, expect } from "vitest";
import {
  annoCassa,
  annoEconomico,
  type Prova,
} from "@/lib/finance/scenariAnno";
import { moveDay, type ForecastMovement } from "@/lib/finance/forecastLedger";

const oggi = "2026-12-21";
function voce(
  id: string,
  cents: number,
  date: string | null = oggi,
): ForecastMovement {
  return {
    id,
    description: id,
    counterparty: "test",
    direction: cents > 0 ? "in" : "out",
    category: "altri",
    cents: Math.abs(cents),
    date,
    source: "test",
    href: "",
    estimated: false,
  };
}
const mov = [
  voce("a", 90000),
  voce("b", 90000),
  voce("c", -4000),
  voce("d", -50000, "2026-12-10"),
  voce("e", 200000, null),
  { ...voce("f", 300000), possibleDuplicate: true },
  voce("g", 5000, moveDay(oggi, 364)),
  voce("h", 300, moveDay(oggi, 365)),
  voce("i", 1000000, "2026-12-05"),
];
const originale = JSON.stringify(mov);
const cassa = annoCassa(mov, 10000, oggi, true, 350000);
const get = (id: Prova) => cassa.risultati.find((v) => v.id === id)!;
it("rispetta la selezione delle scadenze con importi uguali e ritardi a cavallo d'anno", () => {
  expect(get("base").finale).toBe(141000);
  expect(get("insoluto").finale).toBe(51000);
  expect(get("sessanta").finale).toBe(136000);
  expect(get("trenta").minimo).toBe(-44000);
  expect(annoCassa(mov, 10000, oggi, false, 350000).risultati[0].finale).toBe(
    191000,
  );
  expect(cassa.senzaData).toBe(1);
  expect(cassa.duplicati).toBe(1);
  expect(JSON.stringify(mov)).toBe(originale);
});
it("non duplica acconto e SAL, misura il vuoto di due mesi e le nove paghe", () => {
  const a = get("cantiere"),
    b = get("ritardoSal");
  expect(a.finale).toBe(141000 + 3660000);
  expect(b.finale).toBe(a.finale);
  expect(a.righe.map((r, i) => r.saldo - b.righe[i].saldo)).toEqual([
    0, 0, 0, 6100000, 6100000, 0, 0, 0, 0, 0, 0, 0,
  ]);
  expect(get("assunzione").finale).toBe(141000 - 9 * 350000);
  expect(get("combinato").finale).toBe(136000 - 90000 - 9 * 350000 + 3660000);
});
it("chiude i lotti in corso anche nel mese fermo e conserva i residui oltre anno", () => {
  const a = get("ciclo"),
    b = get("fermo");
  expect(a.riservaIva).toBe(25520000);
  expect(b.riservaIva).toBe(22880000);
  expect(get("combinato").riservaIva).toBe(660000);
  expect(get("assunzione").riservaIva).toBe(0);
  expect(a.oltre).toBe(34160000);
  expect(a.finale + a.oltre).toBe(141000 + 12 * 14640000);
  expect(a.finale - b.finale).toBe(14640000);
  expect(b.righe[5].eventi).toEqual(["Chiusura 4", "SAL 5", "Fornitori 5"]);
});
it.each(["2026-12-21", "2028-02-29", "2027-01-31"])(
  "copre 365 giorni consecutivi con dieci scenari da %s",
  (data) => {
    const test = annoCassa([], 0, data, true, 350000);
    expect(test.risultati).toHaveLength(10);
    for (const s of test.risultati) {
      expect(s.righe).toHaveLength(12);
      let start = data,
        saldo = 0;
      for (const r of s.righe) {
        expect(r.dal).toBe(start);
        start = moveDay(r.al, 1);
        saldo += r.entrate - r.uscite;
        expect(r.saldo).toBe(saldo);
      }
      expect(start).toBe(moveDay(data, 365));
      expect(saldo).toBe(s.finale);
    }
  },
);
it("ricava la soglia dal venduto, esclude lavori in corso e separa le bozze", () => {
  const mesi = Array.from({ length: 12 }, (_, i) => ({
    mese: i + 1,
    ricavi: 100000,
    venduto: 50000,
    primoMargine: 51000,
    mol: 21000,
    personale: 10000,
    sospesi: 0,
    netto: 0,
    scarti: [] as string[],
  }));
  const r = annoEconomico(mesi);
  expect(r.pareggio).toBe(60000);
  expect(r.righe[0]).toMatchObject({
    meseFermo: -79000,
    senzaVendite: 152000,
    conBozze: null,
  });
  expect(
    annoEconomico(mesi.map((m) => ({ ...m, venduto: 100000 }))).pareggio,
  ).toBeNull();
  expect(() => annoEconomico(mesi.slice(1))).toThrow();
  expect(() => annoEconomico(mesi.reverse())).toThrow();
});
