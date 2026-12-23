/**
 * Il venduto dei cruscotti è quello della pagina Commesse (23/12/2026).
 *
 * Prima il Cruscotto diceva «Venduto 10.000 €» (senza IVA) accanto a «Incassato» con l'IVA, e
 * Commesse diceva 12.200 € per le stesse commesse: due numeri diversi con lo stesso nome.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { conVarianti, righeVenduto, vendutoFra, vendutoPerMese, type CommessaVenduta } from "@/lib/cruscotto/vendutoCommesse";

const commessa = (dati: Partial<CommessaVenduta> & { id: string }): CommessaVenduta => ({
  created_at: "2026-12-10T09:00:00+00:00",
  total_amount: 1000,
  vat_rate: 22,
  vat_breakdown: null,
  order_type: "cliente",
  valorizzazione: null,
  workflow_kind: "commessa",
  commessa_generale_id: null,
  variazioni: [],
  ...dati,
});

describe("righeVenduto", () => {
  it("vale il contratto con le varianti approvate, IVA inclusa", () => {
    const [riga] = righeVenduto([commessa({
      id: "a",
      variazioni: [
        { status: "approvato", impatto_economico: 100 },
        { status: "in_attesa", impatto_economico: 999 },
      ],
    })]);
    expect(riga.lordo).toBeCloseTo(1342, 2); // (1.000 + 100) × 1,22
  });

  it("usa l'aliquota della commessa, non sempre il 22", () => {
    expect(righeVenduto([commessa({ id: "a", vat_rate: 10 })])[0].lordo).toBeCloseTo(1100, 2);
    expect(righeVenduto([commessa({ id: "a", vat_rate: 0 })])[0].lordo).toBeCloseTo(1000, 2);
  });

  it("a misura vale il fatturato, non il totale presunto", () => {
    const [riga] = righeVenduto([commessa({
      id: "a", order_type: "appaltatore_lavoro", valorizzazione: "a_misura",
      crediti_misura: { fatturato: 540, incassato: 0, residuo: 540, scaduto: 0, documenti: [] },
    })]);
    expect(riga.lordo).toBe(540);
  });

  it("le commesse generali e le unità ancora in vendita non sono vendute", () => {
    const righe = righeVenduto(
      [
        commessa({ id: "generale", workflow_kind: "generale" }),
        commessa({ id: "libera", commessa_generale_id: "generale" }),
        commessa({ id: "prenotata", commessa_generale_id: "generale" }),
        commessa({ id: "compromesso", commessa_generale_id: "generale" }),
      ],
      new Map([["libera", "libera"], ["prenotata", "prenotata"], ["compromesso", "compromesso"]] as const),
    );
    expect(righe.map((r) => r.id)).toEqual(["compromesso"]);
  });
});

describe("somme per periodo e per mese", () => {
  const righe = righeVenduto([
    commessa({ id: "novembre", created_at: new Date(2026, 10, 30, 23, 30).toISOString(), vat_rate: 0, total_amount: 10 }),
    commessa({ id: "primo", created_at: new Date(2026, 11, 1, 0, 15).toISOString(), vat_rate: 0, total_amount: 20 }),
    commessa({ id: "oggi", created_at: new Date(2026, 11, 23, 18, 0).toISOString(), vat_rate: 0, total_amount: 40 }),
    commessa({ id: "futura", created_at: new Date(2026, 11, 30, 9, 0).toISOString(), vat_rate: 0, total_amount: 80 }),
  ]);

  it("conta gli estremi del periodo", () => {
    const dicembre = vendutoFra(righe, new Date(2026, 11, 1), new Date(2026, 11, 23, 23, 59, 59, 999));
    expect(dicembre).toMatchObject({ importo: 60, quante: 2, ids: ["primo", "oggi"] });
    // le righe che fanno il numero, per il dettaglio: la somma torna
    expect(dicembre.righe.map((r) => r.lordo)).toEqual([20, 40]);
  });

  it("il mese è quello dell'orologio di chi guarda, come in Commesse", () => {
    const mesi = vendutoPerMese(righe, new Date(2026, 11, 23, 23, 59, 59, 999));
    expect(mesi.get("2026-11")).toBe(10);
    // una commessa con data futura non è ancora venduta
    expect(mesi.get("2026-12")).toBe(60);
  });

  it("la somma dei mesi è la somma del periodo", () => {
    const fino = new Date(2026, 11, 23, 23, 59, 59, 999);
    const totale = [...vendutoPerMese(righe, fino).values()].reduce((s, v) => s + v, 0);
    expect(totale).toBe(vendutoFra(righe, new Date(2026, 0, 1), fino).importo);
  });
});

describe("un venduto solo in tutto il Cruscotto", () => {
  const leggi = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

  it("periodo, periodo prima, mese e anno passano dalla stessa lettura", () => {
    const dati = leggi("src/hooks/useCruscottoData.ts");
    expect(dati).toContain("leggiVendutoCommesse(");
    expect(dati).not.toMatch(/safeNumber\(o\.total_amount\)/);
    expect(dati).not.toContain("variazioni_approvate");
  });

  it("anche il grafico dei dodici mesi: niente più «IVA escl.» accanto a «IVA incl.»", () => {
    const pagina = leggi("src/pages/azienda/CruscottoAziendale.tsx");
    expect(pagina).not.toMatch(/IVA escl/);
    expect(pagina).toContain("vendutoMesi");
  });
});

describe("conVarianti", () => {
  it("rimette ogni variante approvata sulla sua commessa, senza perderne o spostarne", () => {
    const { variazioni: _senza, ...a } = commessa({ id: "a" });
    const { variazioni: _senzaB, ...b } = commessa({ id: "b" });
    const righe = righeVenduto(conVarianti([a, b], [
      { order_id: "a", status: "approvato", impatto_economico: 100 },
      { order_id: "a", status: "approvato", impatto_economico: -50 },
      { order_id: "altra", status: "approvato", impatto_economico: 999 },
    ]));
    expect(righe.map((r) => Math.round(r.lordo * 100) / 100)).toEqual([1281, 1220]);
  });
});
