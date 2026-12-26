import { describe, expect, it } from "vitest";
import { bonusLineFromPreset, quotaBonificoParlante } from "@/lib/orders/bonusFiscali";
import { fatturataPerIntero } from "@/lib/orders/consuntivoCommessa";
import { fattureConBonifico, riepilogoBonificiCommessa } from "@/lib/orders/quadraturaCassaCommessa";
import type { FatturaCommessa } from "@/lib/orders/fattureCommessa";
import { margineDopoTrattenuta, ritenutaCommessa, trattenutaConto } from "@/lib/orders/ritenutaCommessa";

const vuoto = { da_verificare: false, lordo: 0, ritenuta: 0, commissioni: 0, netto: 0 };
const base = { incassato: 11000, conBonus: true, quotaParlante: 1, registro: vuoto, rate: [] as { amount: number; is_paid: boolean; paid_date: string | null; type?: string }[] };

describe("trattenuta della banca sugli incassi della commessa", () => {
  it("bonifico parlante non ancora registrato: 11% sul lordo diviso 1,22", () => {
    expect(ritenutaCommessa(base)).toEqual({ stato: "calcolata", trattenuto: 991.8, netto: 10008.2 });
  });
  it("registrato: vale la contabile, commissioni comprese", () => {
    expect(ritenutaCommessa({ ...base, registro: { da_verificare: false, lordo: 11000, ritenuta: 991.8, commissioni: 2, netto: 10006.2 } }))
      .toEqual({ stato: "registrata", trattenuto: 993.8, netto: 10006.2 });
  });
  it("registrato a metà: si calcola solo il resto", () => {
    expect(ritenutaCommessa({ ...base, incassato: 22000, registro: { da_verificare: false, lordo: 11000, ritenuta: 990, commissioni: 0, netto: 10010 } }))
      .toEqual({ stato: "calcolata", trattenuto: 1981.8, netto: 20018.2 });
  });
  it("vale l'aliquota del giorno del pagamento: 8% prima del 1° marzo 2024", () => {
    expect(ritenutaCommessa({ ...base, incassato: 12200, rate: [{ amount: 12200, is_paid: true, paid_date: "2024-02-29" }] })?.trattenuto).toBe(800);
    expect(ritenutaCommessa({ ...base, incassato: 12200, rate: [
      { amount: 6100, is_paid: true, paid_date: "2024-02-29" }, { amount: 6100, is_paid: true, paid_date: "2024-03-01" },
      { amount: 9999, is_paid: false, paid_date: null },
    ] })?.trattenuto).toBe(950);
  });
  it("commessa senza bonus o senza incassi: niente da dire", () => {
    expect(ritenutaCommessa({ ...base, conBonus: false })).toBeNull();
    expect(ritenutaCommessa({ ...base, incassato: 0 })).toBeNull();
    expect(ritenutaCommessa({ ...base, conBonus: false, registro: "errore" })).toBeNull();
  });
  it("un bonifico registrato conta anche se la commessa non è segnata col bonus", () => {
    expect(ritenutaCommessa({ ...base, conBonus: false, registro: { da_verificare: false, lordo: 5500, ritenuta: 495.9, commissioni: 0, netto: 5004.1 } }))
      .toEqual({ stato: "registrata", trattenuto: 495.9, netto: 10504.1 });
  });
  it("registro non letto, fattura divisa o più bonifici che incassi: nessuna cifra inventata", () => {
    for (const registro of ["errore", { ...vuoto, da_verificare: true, lordo: null as number | null, ritenuta: null as number | null, commissioni: null as number | null, netto: null as number | null },
      { da_verificare: false, lordo: 12000, ritenuta: 1000, commissioni: 0, netto: 11000 }] as const)
      expect(ritenutaCommessa({ ...base, registro })).toEqual({ stato: "da_verificare", trattenuto: null, netto: null });
    expect(ritenutaCommessa({ ...base, registro: "in_caricamento" })?.stato).toBe("in_caricamento");
    expect(ritenutaCommessa({ ...base, quotaParlante: null })?.stato).toBe("in_caricamento");
  });
  it("chi non può leggere il registro vede la cifra calcolata", () => {
    expect(ritenutaCommessa({ ...base, registro: "riservato" })?.stato).toBe("calcolata");
  });
  it("mobili e verde si pagano senza bonifico parlante: su quella parte niente ritenuta", () => {
    const righe = [bonusLineFromPreset("ristrutturazione_50", 0, 7500), bonusLineFromPreset("bonus_mobili", 1, 2500)];
    expect(quotaBonificoParlante(righe)).toBe(0.75);
    expect(quotaBonificoParlante([])).toBe(1);
    expect(quotaBonificoParlante([righe[1]])).toBe(0);
    expect(ritenutaCommessa({ ...base, incassato: 12200, quotaParlante: 0.75 })?.trattenuto).toBe(825);
    expect(ritenutaCommessa({ ...base, quotaParlante: 0 })).toBeNull();
  });
  it("il registro si cerca solo sulle fatture emesse qui, e una quota di fattura resta da verificare", () => {
    const f = (x: Partial<FatturaCommessa>): FatturaCommessa => ({ id: "f", numero: "1", data_emissione: "2026-01-01", stato: "emessa", tipo: "fattura", totale_da_pagare: 100, totale_documento: 100, importo_associato: null, ...x });
    expect(fattureConBonifico([f({}), f({ id: "i", origine: "importata" }), f({ id: "s", stato: "stornata" }), f({ id: "b", stato: "bozza" })]).map(x => x.id)).toEqual(["f"]);
    expect(riepilogoBonificiCommessa([f({ importo_associato: 50 })], [{ documento_id: "f", lordo: 100, ritenuta: 9, commissioni: 0, stato: "verificata" }]).da_verificare).toBe(true);
  });
});

it("fatturata per intero: importi uguali a meno dei centesimi di IVA, e documenti che quadrano", () => {
  const d = { fatturato: 1220, incassato: 200, residuo: 1020 };
  expect(fatturataPerIntero(d, 1220.03)).toBe(true);
  expect(fatturataPerIntero(d, 1221)).toBe(false);
  expect(fatturataPerIntero({ ...d, residuo: 900 }, 1220)).toBe(false);
  expect(fatturataPerIntero({ fatturato: 0, incassato: 0, residuo: 0 }, 0)).toBe(false);
  expect(fatturataPerIntero(null, 1220)).toBe(false);
});

describe("voce «Trattenuta bancaria» del conto economico", () => {
  const conto = { ritenuta: ritenutaCommessa({ ...base, incassato: 12200 }), conBonus: true, quotaParlante: 1, incassato: 12200, totaleLordo: 36600, quotaIniziale: 2 / 3, rate: base.rate };
  it("budget sul contratto iniziale, ad oggi sugli incassi, a finire sul resto", () => {
    expect(trattenutaConto(conto)).toEqual({ colonne: { budget: 2200, consuntivo: 1100, aFinire: 2200, finale: 3300, delta: 1100 }, daVerificare: false });
  });
  it("con il bonus la voce c'è anche prima del primo incasso, senza bonus no", () => {
    const prima: Parameters<typeof trattenutaConto>[0] = { ...conto, ritenuta: null, incassato: 0 };
    expect(trattenutaConto(prima)?.colonne).toMatchObject({ consuntivo: 0, finale: 3300 });
    expect(trattenutaConto({ ...prima, conBonus: false })).toBeNull();
    expect(trattenutaConto({ ...prima, quotaParlante: 0 })).toBeNull();
  });
  it("incassi non verificati: ad oggi e finale restano vuoti", () => {
    expect(trattenutaConto({ ...conto, ritenuta: { stato: "da_verificare", trattenuto: null, netto: null } }))
      .toMatchObject({ colonne: { consuntivo: null, finale: null, delta: null }, daVerificare: true });
  });
  it("quello che paga la finanziaria arriva intero", () => {
    const rate = [{ type: "financing", amount: 12200, is_paid: true, paid_date: "2026-01-01" }, { type: "balance", amount: 24400, is_paid: false, paid_date: null }];
    const ritenuta = ritenutaCommessa({ ...base, incassato: 12200, rate });
    expect(ritenuta).toBeNull();
    expect(trattenutaConto({ ...conto, ritenuta, rate, quotaIniziale: 1 })?.colonne).toMatchObject({ budget: 2200, consuntivo: 0, aFinire: 2200 });
  });
  it("il margine dopo la trattenuta si toglie colonna per colonna", () => {
    expect(margineDopoTrattenuta({ budget: 5000, consuntivo: 1000, aFinire: null, finale: null, delta: null }, trattenutaConto(conto)!.colonne))
      .toEqual({ budget: 2800, consuntivo: -100, aFinire: null, finale: null, delta: null });
  });
});
