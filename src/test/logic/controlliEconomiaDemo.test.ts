import { expect, it } from "vitest";
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";
import { dettaglioAcquisti, totaliAcquisti } from "@/lib/orders/impegniAcquisti";
import { oltreFine } from "@/lib/orders/verificheMargine";
import { previsioneAFinire, vociDaConto } from "@/lib/orders/previsioneAFinire";
import { righeExport } from "@/lib/orders/analisiPrevisione";
import { valorizzaRighe } from "@/lib/orders/economiaFasi";

const riga = { key: "materiali", label: "Materiali", gruppo: "diretti" as const, preventivo: 152091.66, consuntivo: 149002.56 };
it("007 a lavori terminati il reso non torna a finire", () => {
  expect(vociDaConto([riga]).voci[0].libero).toBe(3089.10);
  expect(vociDaConto([riga], { lavoriTerminati: true })).toMatchObject({ voci: [{ libero: 0 }], approssimate: [] });
});
it("a chiusura conserva ordini, rettifiche manuali e voci ancora da stimare", () => {
  const x = vociDaConto([riga, { ...riga, key: "extra", preventivo: null }], {
    lavoriTerminati: true, impegniInclusi: { materiali: 100 }, stime: { materiali: 40.55 },
  });
  expect(x.voci[0]).toMatchObject({ maturato: 148902.56, coperto: 100, libero: 40.55 });
  expect(x.voci[1].libero).toBeNull();
});
it("008 a budget negativo conserva la perdita, senza ricontare gli impegni", () => {
  // I materiali sono coperti da ordini. La manodopera ha finito il budget al 25% dei lavori:
  // serve una stima a mano, anche zero, per chiudere il finale.
  const righe = [{ ...riga, preventivo: 15248, consuntivo: 15248 },
    { ...riga, key: "manodopera", label: "Manodopera", preventivo: 341.33, consuntivo: 341.33 },
    { ...riga, key: "provvigioni", label: "Provvigioni", gruppo: "commerciali" as const, preventivo: 790, consuntivo: 790 }];
  const prevedi = (stime: Record<string, number>, lavoriTerminati = false) => previsioneAFinire({ voci: vociDaConto(righe, { impegniInclusi: { materiali: 11748 }, stime, lavoriTerminati }).voci, ricavi: { budget: 15800, maturati: null, finali: 15800 },
    struttura: { budget: null, maturata: null, futura: null } });
  const aperta = prevedi({});
  expect(aperta.vociDaStimare).toEqual(["Manodopera"]);
  expect(aperta).toMatchObject({ stimaCompleta: false, costiFinaliNoti: 16379.33, margineDirettoMassimo: -579.33 });
  expect(aperta.costiDiretti.finale).toBeNull();
  const voce = (k: string) => aperta.voci.find(v => v.key === k);
  expect(voce("materiali")).toMatchObject({ consuntivo: 3500, coperto: 11748, libero: 0, finale: 15248 });
  expect(voce("manodopera")).toMatchObject({ consuntivo: 341.33, libero: null, finale: null });
  expect(voce("provvigioni")).toMatchObject({ consuntivo: 790, libero: 0, finale: 790 });
  // L'Excel conserva il finale vuoto, ma scrive accanto il minimo dei costi e la perdita certa.
  const finali = (margini: boolean) => new Map(righeExport(aperta, margini).map(r => [r[0], r[4]]));
  expect(finali(true).get("Margine diretto")).toBeNull();
  expect(finali(true).get("Costi diretti · minimo già certo")).toBe(16379.33);
  expect(finali(true).get("Margine diretto · massimo possibile")).toBe(-579.33);
  expect([...finali(false).keys()].some(k => String(k).startsWith("Margine"))).toBe(false);
  const chiusa = prevedi({}, true);
  expect(chiusa.vociDaStimare).toEqual([]);
  expect(chiusa.margineDiretto.finale).toBe(-579.33);
  expect(righeExport(chiusa, true).some(r => String(r[0]).includes("·"))).toBe(false);
  const p = prevedi({ manodopera: 0 });
  expect(p.vociDaStimare).toEqual([]);
  expect(p.costiDiretti).toMatchObject({ consuntivo: 4631.33, aFinire: 11748, finale: 16379.33 });
  expect(p.margineDiretto).toMatchObject({ finale: -579.33, delta: 0 });
});
it("048 ordini tardivi, anche con due costi sullo stesso ordine", () => {
  const fine = "2025-12-03";
  const ordini = [29345.89,3080,670,697,650,100].map((subtotal,i) => ({
    id: String(i), subtotal, data: i ? "2026-11-19" : fine,
  }));
  const costi = [29345.89,3183,714,731.50,693.4,48,90].map((amount, i) => ({
    id: String(i), purchase_order_id: String(Math.min(i,5)), amount,
  }));
  const dettagli = dettaglioAcquisti(ordini, costi, [], []);
  const dopo = dettagli.filter(o => oltreFine(o.data, fine));
  expect(oltreFine(null, fine)).toBe(false);
  expect(oltreFine("2025-12-03T22:00", fine)).toBe(false);
  expect(dopo).toHaveLength(5);
  expect(dopo.reduce((s, o) => s + o.ordinato, 0)).toEqual(5197);
  expect(totaliAcquisti(dopo)).toEqual({ registrato: 5459.90, impegno: 0 });
  expect(totaliAcquisti(dettagli).registrato).toBe(34805.79);
});
it("sottrae soltanto i resi reali, una volta, senza confondere le divisioni fra fasi", () => {
  const r = { order_item_id: "r", quantity: 1, unit_cost: 55.43 };
  const x = valorizzaRighe([{ ...r, quantity: 100, line_total: 5543 }], [
    { ...r, movement_type: "scarico", quantity: 101 },
    { ...r, movement_type: "carico", rientro_commessa: true, notes: "Divisione tra le fasi: 1" },
    { ...r, movement_type: "carico", rientro_commessa: true, quantity: 10 },
  ]);
  expect(x.resiAcquisti).toBe(554.30);
  expect(x.costo.get("r")).toBeCloseTo(4988.70);
});
it("la somma dei documenti coincide con ciascuna categoria e con il riparto anche a mese parziale", () => {
  const commesse = [1,6,6,17].map((g,i) => ({ id: String(i), work_start_date: "2026-04-" + String(g).padStart(2,"0") }));
  const storico = strutturaStorica(commesse, [
    { categoria: "Sede", id: "1", nome: "Affitto", importo: 1001.57 },
    { categoria: "Sede", id: "2", nome: "Luce", importo: 94.11, al: "2026-04-15" },
    { categoria: "Personale", importo: 2333.33 },
    { categoria: "Personale", importo: 2111.57 },
  ], "2026-05-07", new Set());
  for (const [id, q] of storico.perOrdine) {
    let cent = 0;
    for (const [nome, quota] of q.voci!) {
      const elementi = q.spese!.get(nome)!;
      const somma = [...elementi.values()].reduce((s, x) => s + Math.round(100*x.quota),0);
      expect(somma).toEqual(Math.round(quota*100));
      cent += somma;
    }
    expect(cent).toBe(Math.round(q.totale!*100));
    expect(q.spese!.get("Personale")!.size).toBe(1);
    expect(q.spese!.get("Sede")!.has("2")).toBe(id !== "3");
  }
});
