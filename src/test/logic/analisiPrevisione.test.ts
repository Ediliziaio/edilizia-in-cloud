import { describe, it, expect } from "vitest";
import { margineAffidato, type AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";
import { ripartisciStruttura } from "@/lib/controlloGestione/ripartoStruttura";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";
import { scenarioFinale, raggruppaCosti, righeExport } from "@/lib/orders/analisiPrevisione";
import type { CostoDellaVoce } from "@/lib/orders/filtroDettaglioConto";
import { quotaDellaCommessa } from "@/hooks/useCostiDirettiFasi";

const voce = {
  id: "V",
  phase_id: "P",
  descrizione: "Posa",
  unita: "mq",
  quantita: 3,
  importo: 100,
  costo_materiali: 5,
};
const a: AffidamentoChiFaCosa = {
  id: "1",
  contratto_id: "A",
  voce_id: "V",
  quantita: 1,
  subappaltatore_id: "X",
  stato: "a_contratto",
  prezzo_unitario: 15,
  origine_prezzo: "manuale",
  comprende: "posa",
};
describe("Venduto attribuito", () => {
  it("distribuisce il centesimo residuo e sottrae il contratto corrente e la sola fornitura propria", () => {
    const quote = ["A", "B", "C"].map((id, i) => ({ ...a, id: String(i), contratto_id: id }));
    const valori = quote.map((r) => margineAffidato(r.contratto_id, 18, [voce], quote));
    expect(valori.map((r) => r.ricavo)).toEqual([33.33, 33.34, 33.33]);
    expect(valori.map((r) => r.margine)).toEqual([10.33, 10.34, 10.33]);
    expect(margineAffidato("A", 18, [voce], [{ ...a, comprende: "fornitura_e_posa" }]).materiali).toBe(0);
  });
  it("sospende risultati incerti, bozze, duplicati e quantità in eccesso", () => {
    for (const quote of [[a, a], [{ ...a, quantita: 4 }], [{ ...a, attivita: "taglio" }], []])
      expect(margineAffidato("A", 18, [voce], quote).motivo).toBeTruthy();
    expect(margineAffidato("A", 18, [voce], [{ ...a, stato: "bozza" }]).motivo).toBeTruthy();
    expect(margineAffidato("A", 18, [{ ...voce, importo: null }], [a]).motivo).toBeTruthy();
    expect(margineAffidato("A", 18, [{ ...voce, costo_materiali: 0 }], [a]).motivo).toBeTruthy();
  });
});
const base = [1, 3].map((diretti) => ({ id: String(diretti), nome: "Cantiere", diretti, fatturato: 0, ore: 0 }));
it("ripartisce la struttura una volta sola anche con pesi misti e manuali", () => {
  expect(ripartisciStruttura(100, base, "misto")?.map((r) => r.quota)).toEqual([37.5, 62.5]);
  expect(ripartisciStruttura(100.01, base, "manuale", { pesi: { 1: 1, 3: 1 } })?.map((r) => r.quota)).toEqual([
    50.01, 50,
  ]);
  expect(ripartisciStruttura(100, base, "manuale", { pesi: { 1: 0, 3: 1 } })?.map((r) => r.quota)).toEqual([
    0, 100,
  ]);
  expect(ripartisciStruttura(100, base, "manuale", { pesi: { 1: 1 } })).toBeNull();
  expect(ripartisciStruttura(100, base, "misto", { percentualeDiretti: 110 })).toBeNull();
});
it("un riparto esplicito prevale sulla percentuale anche sullo storno per fase", () => {
  const allocations = [
    { order_id: "A", pct: 50, importo: 12 },
    { order_id: "B", pct: 50, importo: 88 },
  ];
  expect(quotaDellaCommessa({ order_id: null, amount: -100, allocations }, "B")).toBe(-88);
});
it("la vista documenti preserva rettifiche, date mancanti e fornitori omonimi", () => {
  const righe = [12.13, -2.14, 0.01].map((quota, i) => ({
    quota,
    costo: {
      id: String(i),
      supplier_id: i === 1 ? "X" : "Y",
      suppliers: { name: "Rossi" },
      documento_data: i === 2 ? null : "2026-01-02",
    } as CostoDellaVoce,
  }));
  for (const vista of ["fornitore", "mese", "fase"] as const) {
    const g = raggruppaCosti(righe, vista, new Map(), new Map());
    expect(g.reduce((s, r) => s + r.cent, 0)).toEqual(1000);
    expect(g.length).toEqual(vista === "fase" ? 1 : 2);
  }
});
const p = previsioneAFinire({
  ricavi: { budget: 1000, finali: 1000, maturati: 600 },
  voci: ["materiali", "manodopera"].map((key) => ({
    key,
    label: key,
    budget: 400,
    maturato: 100,
    coperto: 150,
    libero: 100,
  })),
  struttura: { budget: 100, maturata: 50, futura: 50 },
});
const ip = { variazione: 10, ore: 20, mesi: 1, mensile: 15 };
it("varia solo il libero, sostituisce la stima e non altera il conto", () => {
  const prima = JSON.stringify(p);
  expect(scenarioFinale(p, ip)).toEqual({ costi: 730, margine: 270, dopo: 155 });
  expect(scenarioFinale(p, ip, { key: "materiali", importo: 50 })?.costi).toBe(675);
  expect(scenarioFinale(p, { ...ip, variazione: -100, ore: -100 })?.costi).toBe(500);
  expect(scenarioFinale(p, { ...ip, mensile: null })?.dopo).toBeNull();
  expect(scenarioFinale(p, { ...ip, ore: NaN })).toBeNull();
  expect(
    scenarioFinale({ ...p, voci: p.voci.map((v) => ({ ...v, libero: null as number | null })) }, ip),
  ).toBeNull();
  expect(JSON.stringify(p)).toBe(prima);
});
it("esportazione coerente e senza margini quando esclusi", () => {
  expect(righeExport(p, true).at(-1)?.[4]).toEqual(200);
  expect(righeExport(p, false).at(-1)?.[4]).toEqual(700);
});
