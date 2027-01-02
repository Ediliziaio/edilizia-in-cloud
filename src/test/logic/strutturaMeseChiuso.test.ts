import { describe, expect, it } from "vitest";
import * as storica from "@/lib/controlloGestione/strutturaStorica";
import { calculateCompanyStructureSnapshot } from "@/lib/controlloGestione/strutturaCommessa";

const { strutturaStorica } = storica;
const cent = (n: number) => Math.round(n * 100);
const nessuno = new Set<string>();
const ce33 = { id: "ce33", work_start_date: "2026-04-01", work_end_date: "2026-06-30", percentuale_avanzamento: 100 };
const nuova = { id: "nuova", work_start_date: "2026-04-01", work_end_date: "2026-06-30", percentuale_avanzamento: 100 };
const spese = [1200, 850, 300, 350, 300].map((importo, i) => ({
  id: "s" + i, nome: "Spesa " + i, categoria: "Spesa " + i, importo, dal: "2026-04-01", al: "2026-06-30",
}));
const oggi = "2026-12-22";
const margine = 30680;
const foto = (mesi: string[], ordini = [ce33]) => {
  const s = strutturaStorica(ordini, spese, oggi, nessuno);
  return mesi.map((mese) => ({ ...storica.fotografaMese(s, mese)!, calcolataIl: "2026-07-05T08:00:00Z", revisione: 1 }));
};

describe("A17, mese chiuso", () => {
  it("CE33 resta a 21.680 dopo una commessa sovrapposta", () => {
    const chiusi = foto(["2026-04", "2026-05", "2026-06"]);
    const dopo = strutturaStorica([ce33, nuova], spese, oggi, nessuno, chiusi);
    expect(margine - dopo.perOrdine.get("ce33")!.totale!).toBe(21680);
    expect(dopo.perOrdine.get("nuova")!.totale).toBeNull();
    expect(dopo.quadrature.find((q) => q.mese === "2026-05")).toMatchObject({
      origine: 3000, attribuito: 3000, azienda: 0, scarto: 0, calcolataIl: "2026-07-05T08:00:00Z",
    });
  });
  it("senza chiusura i numeri restano quelli di oggi, e un mese riaperto si ricalcola", () => {
    const aperto = strutturaStorica([ce33, nuova], spese, oggi, nessuno);
    expect(margine - aperto.perOrdine.get("ce33")!.totale!).toBe(26180);
    const parziale = strutturaStorica([ce33, nuova], spese, oggi, nessuno, foto(["2026-04", "2026-05"]));
    expect(parziale.perOrdine.get("ce33")!.righe.map((r) => r.quota)).toEqual([3000, 3000, 1500]);
  });
  it("la fotografia vale anche se la commessa perde le date o la spesa sparisce", () => {
    const senzaDate: typeof ce33 = { ...ce33, work_start_date: null };
    const s = strutturaStorica([senzaDate], [], oggi, nessuno, foto(["2025-12", "2026-04"].slice(1)));
    expect(s.perOrdine.get("ce33")!.totale).toBe(3000);
    expect([...s.perOrdine.get("ce33")!.spese!.values()].flatMap((m) => [...m.values()]).reduce((v, r) => v + cent(r.quota), 0)).toBe(300000);
  });
  it("chiudere non cambia il numero che si vedeva un attimo prima", () => {
    const ordini = [ce33, { ...nuova, work_start_date: "2026-05-12" }];
    const prima = strutturaStorica(ordini, spese, oggi, nessuno);
    const dopo = strutturaStorica(ordini, spese, oggi, nessuno, foto(["2026-04", "2026-05", "2026-06"], ordini));
    for (const id of ["ce33", "nuova"]) {
      const { mesi: a, ...x } = prima.perOrdine.get(id)!;
      const { mesi: b, ...y } = dopo.perOrdine.get(id)!;
      expect(b).toBeCloseTo(a, 9);
      expect({ ...y, righe: y.righe.map(({ calcolataIl: _c, ...r }) => r) }).toEqual(x);
    }
  });
});

describe("A09, centesimi", () => {
  it("origine = commesse + azienda e ogni spesa quadra in ogni mese", () => {
    let seme = 7;
    const caso = (n: number) => (seme = (seme * 1103515245 + 12345) % 2147483648) % n;
    const giorno = (m: number) => `2026-${String(1 + caso(m)).padStart(2, "0")}-${String(1 + caso(28)).padStart(2, "0")}`;
    for (let giro = 0; giro < 60; giro++) {
      const ordini = Array.from({ length: 1 + caso(9) }, (_, i) => ({ id: "o" + i, work_start_date: giorno(9) }));
      const elenco = Array.from({ length: 1 + caso(8) }, (_, i) => ({
        id: "c" + i, nome: "c" + i, categoria: "k" + caso(3), importo: (1 + caso(400000)) / 100 / (caso(3) ? 1 : 3), dal: giorno(9),
      }));
      const s = strutturaStorica(ordini, elenco, "2026-10-31", nessuno);
      for (const q of s.quadrature) {
        expect(q.scarto).toBe(0);
        expect(cent(q.origine)).toBe(cent(q.attribuito) + cent(q.azienda));
        const righe = [...s.perOrdine.values()].reduce((v, o) => v + cent(o.righe.find((r) => r.mese === q.mese)?.quota ?? 0), 0);
        expect(righe).toBe(cent(q.attribuito));
      }
      const perSpesa = new Map<string, number>();
      for (const o of s.perOrdine.values()) {
        let totale = 0;
        for (const [nome, gruppo] of o.spese ?? []) {
          const somma = [...gruppo.values()].reduce((v, r) => v + cent(r.quota), 0);
          expect(somma).toBe(cent(o.voci!.get(nome)!));
          totale += somma;
          for (const [id, r] of gruppo) {
            expect(r.quota).toBeGreaterThanOrEqual(0);
            perSpesa.set(id, (perSpesa.get(id) ?? 0) + cent(r.quota));
          }
        }
        expect(totale).toBe(cent(o.totale ?? 0));
      }
      // Il valore esatto di ogni spesa nei giorni con almeno un cantiere. Ogni mese chiude al centesimo,
      // quindi una spesa può scostarsi solo di un centesimo più l'arrotondamento dei mesi stessi.
      const scarti = elenco.map((c) => {
        let esatto = 0;
        for (let g = Date.parse("2026-01-01"); g <= Date.parse("2026-10-31"); g += 86400000) {
          const d = new Date(g).toISOString().slice(0, 10);
          const [a, m] = d.split("-").map(Number);
          if (d >= c.dal && ordini.some((o) => o.work_start_date <= d)) esatto += c.importo * 100 / new Date(Date.UTC(a, m, 0)).getUTCDate();
        }
        return (perSpesa.get(c.id) ?? 0) - esatto;
      });
      const mesi = Math.abs(scarti.reduce((v, n) => v + n, 0));
      for (const n of scarti) expect(Math.abs(n), String(giro)).toBeLessThanOrEqual(1.000001 + mesi);
    }
  });
});

describe("A07 e A08, quello che resta fuori si vede", () => {
  const calcola = (fixedCosts: object[]) => calculateCompanyStructureSnapshot({
    fixedCosts: fixedCosts as never, employees: [], operationalEmployeeIds: [], orders: [], today: oggi });
  it("conta variabili e una tantum senza portarli in struttura", () => {
    const s = calcola([
      { amount: 500, recurrence: "monthly", cost_type: "variable", category: "Varie" },
      { amount: 1200, recurrence: "once", cost_type: "fixed", category: "Varie" },
      { amount: 300, recurrence: "monthly", cost_type: "fixed", category: "Affitto" },
    ]);
    expect(s.fuoriRiparto).toEqual({ righe: 2, totale: 1700 });
    expect(s.fixedCostsMonthly).toBe(300);
  });
  it("segnala gli storni invece di azzerarli in silenzio", () => {
    const s = calcola([
      { amount: -250, recurrence: "monthly", cost_type: "fixed", category: "Affitto" },
      { amount: -100, recurrence: "once", cost_type: "variable", category: "Subappalto" },
      { amount: 300, recurrence: "monthly", cost_type: "fixed", category: "Affitto" },
    ]);
    expect(s.storni).toEqual({ righe: 2, totale: -350 });
    expect(s.fixedCostsMonthly).toBe(300);
  });
});

it("il passaggio al valore del contratto non cambia il mese chiuso",()=>{
  const chiusi=foto(["2026-04"],[ce33,nuova]);
  const s=strutturaStorica([{...ce33,total_amount:100},{...nuova,total_amount:300}],spese,oggi,nessuno,chiusi,undefined,"valore");
  const righe=s.perOrdine.get("ce33")!.righe;
  expect(righe.find(r=>r.mese==="2026-04")?.quota).toBe(1500);
  expect(righe.find(r=>r.mese==="2026-05")?.quota).toBe(750);
});
