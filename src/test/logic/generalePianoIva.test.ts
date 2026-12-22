import { describe, expect, it } from "vitest";
import { applicaPagamenti, confrontoVoci, type RigaReale, type VocePiano } from "@/lib/orders/generali/pianoConti";
import {
  ALIQUOTE_IVA, aliquotaProposta, aliquotaValida, confrontoConIva, ivaDellaRiga, lordoDi, nettoDaLordo, rigaLorda,
  type IvaRiga,
} from "@/lib/orders/generali/pianoIva";
import { coloreVoce, proponiDefinitiva } from "@/lib/orders/generali/coloriVoce";
import { leggiIva, leggiVoci } from "@/lib/orders/generali/pianoLettura";

const voce = (p: Partial<VocePiano> & Pick<VocePiano, "id">): VocePiano => ({
  tipo: "costo", categoria: "costruzione", descrizione: "Voce", importo: 0, mese: "2027-01", durataMesi: 1,
  figliaId: null, categorieCosto: [], aFinire: null, nota: null, ordine: 0, origineId: null, ...p,
});
const riga = (p: Partial<RigaReale> & Pick<RigaReale, "id" | "importo">): RigaReale => ({
  fonte: "spesa", rifId: null, orderId: "G", data: "2026-11-02", tipo: "costo", chiave: "generali", categoria: null,
  descrizione: p.id, voceId: null, ...p,
});
const iva = (rigaId: string, x: number | null, quota: number | null = null): IvaRiga => ({ rigaId, iva: x, quota });
const somma = (v: number[]) => Math.round(v.reduce((t, x) => t + x, 0) * 100) / 100;

describe("aliquote: valide, proposte, conversioni al centesimo", () => {
  it("le aliquote usuali e la proposta per categoria, che non si scrive da sola", () => {
    expect(ALIQUOTE_IVA).toEqual([0, 4, 5, 10, 22]);
    expect(aliquotaProposta("vendite")).toBe(10);
    expect(aliquotaProposta("costruzione")).toBe(10);
    expect(aliquotaProposta("progettazione")).toBe(22);
    expect(aliquotaProposta("terreno")).toBe(0);
    expect(aliquotaProposta("sconosciuta")).toBeNull();
  });
  it("aliquota: numero da 0 a 100, altrimenti non indicata", () => {
    expect(aliquotaValida(10)).toBe(10);
    expect(aliquotaValida("22")).toBe(22);
    expect(aliquotaValida(0)).toBe(0);
    expect(aliquotaValida(null)).toBeNull();
    expect(aliquotaValida(-1)).toBeNull();
    expect(aliquotaValida(150)).toBeNull();
    expect(aliquotaValida("")).toBeNull();
  });
  it("lordo e netto al centesimo; senza aliquota il lordo è il netto", () => {
    expect(lordoDi(1000, 22)).toBe(1220);
    expect(lordoDi(33.33, 10)).toBe(36.66);
    expect(lordoDi(500, null)).toBe(500);
    expect(nettoDaLordo(1220, 22)).toBe(1000);
    expect(nettoDaLordo(110, 10)).toBe(100);
    expect(nettoDaLordo(36.66, 10)).toBe(33.33);
    expect(nettoDaLordo(500, null)).toBe(500);
  });
});

describe("l'IVA di una riga del reale", () => {
  const perRiga = new Map([
    ["spesa:a:G", iva("spesa:a:G", 220)],
    ["oda:b:G", iva("oda:b:G", null, 0.1)],
    ["spesa:rc:G", iva("spesa:rc:G", 0)],
  ]);
  it("dal documento; dalla quota sull'imponibile per gli ordini", () => {
    expect(ivaDellaRiga(riga({ id: "spesa:a:G", importo: 1000 }), perRiga, null)).toBe(220);
    expect(ivaDellaRiga(riga({ id: "oda:b:G", fonte: "oda", importo: 333.33 }), perRiga, null)).toBe(33.33);
  });
  it("inversione contabile: il documento dice zero, e zero resta anche se la voce ha un'aliquota", () => {
    expect(ivaDellaRiga(riga({ id: "spesa:rc:G", importo: 5000 }), perRiga, 22)).toBe(0);
  });
  it("ore e magazzino non hanno IVA; il rogito senza documento prende l'aliquota della voce", () => {
    expect(ivaDellaRiga(riga({ id: "ore:x:G", fonte: "ore", importo: 800 }), perRiga, 22)).toBe(0);
    expect(ivaDellaRiga(riga({ id: "rogito:u:G", fonte: "rogito", tipo: "ricavo", importo: 250000 }), perRiga, 10)).toBe(25000);
    expect(ivaDellaRiga(riga({ id: "rogito:u:G", fonte: "rogito", tipo: "ricavo", importo: 250000 }), perRiga, null)).toBe(0);
  });
  it("pagato parziale: si paga la stessa parte di IVA", () => {
    const l = rigaLorda(riga({ id: "spesa:a:G", importo: 1000, pagato: 400 }), 220);
    expect(l.importo).toBe(1220);
    expect(l.pagato).toBe(488);
  });
  it("nota di credito: importo e IVA col meno", () => {
    const l = rigaLorda(riga({ id: "documento_fiscale:nc:G", tipo: "ricavo", importo: -1000, pagato: 0 }), -100);
    expect(l.importo).toBe(-1100);
    expect(l.pagato).toBe(0);
  });
});

describe("il confronto rifatto con l'IVA", () => {
  const voci = [
    voce({ id: "c", categoria: "costruzione", descrizione: "Strutture", importo: 1000, ordine: 1, aliquotaIva: 10 }),
    voce({ id: "p", categoria: "progettazione", descrizione: "Progetto", importo: 100, ordine: 2, aliquotaIva: null }),
    voce({ id: "v", tipo: "ricavo", categoria: "vendite", descrizione: "Vendite", importo: 3000, ordine: 3, aliquotaIva: 10 }),
    voce({ id: "s", categoria: "subappalti", descrizione: "Subappalto", importo: 500, ordine: 4, aliquotaIva: 10 }),
  ];
  const reale = applicaPagamenti([
    riga({ id: "spesa:1:G", importo: 400, voceId: "c" }),
    riga({ id: "spesa:2:G", importo: 33.33, voceId: "c" }),
    riga({ id: "spesa:3:G", importo: 33.33, voceId: "c" }),
    riga({ id: "spesa:rc:G", importo: 500, voceId: "s" }),
    riga({ id: "fattura:f:G", fonte: "fattura", tipo: "ricavo", importo: 1000, voceId: "v" }),
    riga({ id: "documento_fiscale:nc:G", fonte: "documento_fiscale", tipo: "ricavo", importo: -100, voceId: "v" }),
  ], [
    { rigaId: "spesa:1:G", fonte: "spesa", tipo: "costo", data: "2026-11-10", importo: 200 },
    { rigaId: "spesa:2:G", fonte: "spesa", tipo: "costo", data: "2026-11-10", importo: 33.33 },
    { rigaId: "spesa:rc:G", fonte: "spesa", tipo: "costo", data: "2026-11-10", importo: 500 },
    { rigaId: "fattura:f:G", fonte: "fattura", tipo: "ricavo", data: "2026-11-12", importo: 1000 },
  ]).righe;
  const netto = confrontoVoci(voci, reale);
  const lordo = confrontoConIva(netto, [
    iva("spesa:1:G", 40), iva("spesa:2:G", 3.33), iva("spesa:3:G", 3.33),
    iva("spesa:rc:G", 0), iva("fattura:f:G", 100), iva("documento_fiscale:nc:G", -10),
  ]);
  const di = (id: string) => [...lordo.costi, ...lordo.ricavi].find((r) => r.chiave === id)!;

  it("fatturato e pagato dai documenti; a finire = netto × aliquota della voce", () => {
    const c = di("c");
    expect(c.reale).toBe(513.32); // 466.66 + 46.66
    expect(c.pagato).toBe(256.66); // 200 + 20, 33.33 + 3.33
    expect(c.daPagare).toBe(256.66);
    expect(c.aFinire).toBe(586.67); // (1000 − 466.66) × 1,1
    expect(c.previsto).toBe(1100);
    expect(c.stima).toBe(1099.99);
    expect(c.scostamento).toBe(-0.01);
    expect(c.netto?.reale).toBe(466.66);
  });

  it("inversione contabile: fatturato lordo = netto, a finire con l'aliquota della voce", () => {
    const s = di("s");
    expect(s.reale).toBe(500);
    expect(s.pagato).toBe(500);
    expect(s.aFinire).toBe(0);
    expect(s.previsto).toBe(550);
    expect(s.scostamento).toBe(-50);
  });

  it("aliquota mancante: lordo = netto e la riga lo segnala", () => {
    const p = di("p");
    expect(p.previsto).toBe(100);
    expect(p.aFinire).toBe(100);
    expect(p.aliquota).toBeNull();
    expect(p.ivaMancante).toBe(true);
    expect(di("c").ivaMancante).toBe(false);
  });

  it("nota di credito sui ricavi: toglie imponibile e IVA", () => {
    const v = di("v");
    expect(v.reale).toBe(990); // 1100 − 110
    expect(v.pagato).toBe(1100);
    expect(v.daPagare).toBe(0);
  });

  it("i totali sono la somma delle righe, al centesimo; il margine torna", () => {
    for (const k of ["previsto", "reale", "pagato", "daPagare", "aFinire", "stima"] as const) {
      expect(lordo.totali.costi[k]).toBe(somma(lordo.costi.map((r) => r[k])));
      expect(lordo.totali.ricavi[k]).toBe(somma(lordo.ricavi.map((r) => r[k])));
      expect(lordo.totali.margine[k]).toBe(Math.round((lordo.totali.ricavi[k] - lordo.totali.costi[k]) * 100) / 100);
    }
  });

  it("di cui IVA: la differenza tra stima lorda e netta, sulle vendite e sugli acquisti", () => {
    expect(lordo.iva.vendite).toBe(Math.round((lordo.totali.ricavi.stima - netto.totali.ricavi.stima) * 100) / 100);
    expect(lordo.iva.acquisti).toBe(Math.round((lordo.totali.costi.stima - netto.totali.costi.stima) * 100) / 100);
    expect(lordo.iva.acquisti).toBeGreaterThan(0);
  });

  it("senza IVA da nessuna parte il lordo coincide col netto", () => {
    const senza = confrontoConIva(confrontoVoci(voci.map((v): VocePiano => ({ ...v, aliquotaIva: null })), reale), []);
    expect(senza.totali.costi).toEqual(netto.totali.costi);
    expect(senza.totali.ricavi).toEqual(netto.totali.ricavi);
    expect(senza.iva).toEqual({ vendite: 0, acquisti: 0 });
  });

  it("i colori si decidono sul netto, anche quando il lordo direbbe altro", () => {
    // Netto: stima 1000 = previsto 1000. Lordo: il fatturato in inversione contabile (IVA zero)
    // e l'a finire con l'IVA danno una stima sotto il previsto lordo; il colore non cambia.
    const r = di("s");
    expect(coloreVoce(r)).toBe(coloreVoce(r.netto!));
    const pieno = confrontoConIva(confrontoVoci([voce({ id: "x", importo: 100, aliquotaIva: 22, stato: "definitiva" })],
      applicaPagamenti([riga({ id: "spesa:x:G", importo: 100, voceId: "x" })], [{ rigaId: "spesa:x:G", fonte: "spesa", tipo: "costo", data: null, importo: 100 }]).righe),
    [iva("spesa:x:G", 0)]);
    expect(pieno.costi[0].previsto).toBe(122);
    expect(pieno.costi[0].stima).toBe(100);
    expect(coloreVoce(pieno.costi[0])).toBe("definitiva");
    expect(proponiDefinitiva({ ...pieno.costi[0], voce: { ...pieno.costi[0].voce!, stato: null } }, true)).toBe(false);
  });
});

describe("lettura dal database", () => {
  it("l'aliquota della voce e l'IVA riga per riga", () => {
    const [v] = leggiVoci([{ id: "a", tipo: "costo", categoria: "costruzione", importo: 10, aliquota_iva: "10.00" }]);
    expect(v.aliquotaIva).toBe(10);
    const [w] = leggiVoci([{ id: "b", tipo: "costo", categoria: "costruzione", importo: 10, aliquota_iva: null }]);
    expect(w.aliquotaIva).toBeNull();
    expect(leggiIva({ iva: [
      { riga_id: "spesa:1:G", iva: "22.00", quota: "0.22" },
      { riga_id: "oda:2:G", iva: null, quota: 0.1 },
      { riga_id: "squadra:3:G", iva: null, quota: null },
      { iva: 5 },
    ] })).toEqual([
      { rigaId: "spesa:1:G", iva: 22, quota: 0.22 },
      { rigaId: "oda:2:G", iva: null, quota: 0.1 },
    ]);
  });
});

it("simula solo il residuo vendite senza aliquota, conservando documenti, zero e utile netto", async () => {
  const { riepilogoIvaVendite } = await import("@/lib/orders/generali/pianoIva");
  const vendite = [null, 0, 10].map((aliquotaIva,i)=>voce({id:String(i),tipo:"ricavo",categoria:"vendite",importo:100,aliquotaIva}));
  const c = confrontoConIva(confrontoVoci(vendite,[riga({id:"f",voceId:"0",tipo:"ricavo",importo:40})]),[iva("f",8)]);
  const sim = riepilogoIvaVendite(c,4);
  expect(sim.totali.ricavi).toMatchObject({previsto:314,reale:48,aFinire:272.4,stima:320.4});
  expect(c.totali.ricavi.stima).toBe(318);
  expect(sim.totali.margine).toEqual(c.totali.margine);
  expect(riepilogoIvaVendite(c,null)).toBe(c);
});
