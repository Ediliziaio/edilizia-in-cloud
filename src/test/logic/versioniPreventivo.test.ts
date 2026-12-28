/** Le versioni di un preventivo e la differenza portata in commessa (28/12/2026). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const righe = vi.hoisted(() => ({ tabelle: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  let dati = [...(righe.tabelle[tabella] ?? [])];
  const q: Record<string, unknown> = {
    eq: (c: string, v: unknown) => { dati = dati.filter((r) => r[c] === undefined || r[c] === v); return q; },
    in: (c: string, v: unknown[]) => { dati = dati.filter((r) => v.includes(r[c])); return q; },
    is: (c: string) => { dati = dati.filter((r) => r[c] == null); return q; },
    not: (c: string) => { dati = dati.filter((r) => r[c] != null); return q; },
    or: (f: string) => { const id = f.split(",")[0].split(".")[2]; dati = dati.filter((r) => r.documento_id === id || r.radice_id === id); return q; },
    maybeSingle: () => Promise.resolve({ data: dati[0] ?? null, error: null }),
    then: (f: (v: unknown) => unknown) => Promise.resolve({ data: dati, error: null }).then(f),
  };
  for (const m of ["select", "order", "limit"]) q[m] = () => q;
  return q;
} } }));

import { bozzaDifferenzaVersione, documentoDiQuote, leggiSerieInCommessa, serieGiaInCommessa, versioneGiaInCommessa } from "@/lib/preventivi/versioniPreventivo";
import { emptyVariationDraft, prepareVariation } from "@/lib/orders/variationDraft";

const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const testata = (numero: number, subtotal: number, altro = {}) => ({
  numero, quote_number: `P-${numero}`, title: null as string | null, description: null as string | null, signed_at: null as string | null,
  signed_by_name: "Mario", subtotal, discount_amount: 0, total: subtotal * 1.22, vat_amount: subtotal * 0.22, ...altro,
});

describe("differenza fra due versioni", () => {
  const fai = (prima: number, dopo: number) => bozzaDifferenzaVersione(testata(2, dopo), testata(1, prima), [], emptyVariationDraft());

  it("in più è un'aggiunta, in meno una riduzione col valore assoluto, uguale una modifica a zero", () => {
    expect(fai(1000, 1250.5)).toMatchObject({ kind: "aggiunta", amount: "250,50" });
    expect(fai(1000, 800)).toMatchObject({ kind: "riduzione", amount: "200,00" });
    expect(fai(1000, 1000)).toMatchObject({ kind: "modifica", amount: "0,00" });
  });

  it("i centesimi non sbavano e la bozza passa i controlli del lavoro extra", () => {
    const b = fai(0.1, 0.3);
    expect(b.amount).toBe("0,20");
    expect(() => prepareVariation(fai(1000, 800))).not.toThrow();
  });

  it("la descrizione non porta cifre in euro: la legge anche chi non vede gli importi", () => {
    const b = bozzaDifferenzaVersione(testata(2, 1500), testata(1, 1000),
      [{ name: "Massetto", description: null, quantity: 12.5, unit_of_measure: "m²", is_optional: false, item_category: null } as never], emptyVariationDraft());
    expect(b.description).toContain("- Massetto: 12,5 m²");
    expect(b.description).not.toMatch(/€|1\.?500|1\.?000/);
  });
});

it("dalla riga del documento al preventivo vero", () => {
  expect(documentoDiQuote({ id: "q", source: null })).toEqual({ tipo: "classico", id: "q" });
  expect(documentoDiQuote({ id: "q", source: `modulo:computo:${uuid(1)}` })).toEqual({ tipo: "computo", id: uuid(1) });
  expect(documentoDiQuote({ id: "q", source: `modulo:clm:${uuid(1)}` })).toEqual({ tipo: "climatizzazione", id: uuid(1) });
  expect(documentoDiQuote({ id: "q", source: `modulo:boh:${uuid(1)}` })).toBeNull();
});

describe("una commessa sola per serie", () => {
  beforeEach(() => {
    righe.tabelle = {
      preventivi_versioni: [
        { company_id: "a", radice_id: uuid(1), documento_id: uuid(2), numero: 2 },
        { company_id: "a", radice_id: uuid(1), documento_id: uuid(3), numero: 3 },
      ],
      quotes: [1, 2, 3].map((n) => ({ id: `q${n}`, company_id: "a", source: `modulo:computo:${uuid(n)}`, status: "accettata", variante_id: n === 2 ? "v2" : null, subtotal: n * 100 })),
      orders: [{ id: "o1", order_code: "O-1", company_id: "a", quote_id: "q1" }],
      ordini_variazione: [{ id: "v2", order_id: "o1", stato: "approvata" }],
    };
  });

  it("la terza versione si confronta con la seconda, già entrata come lavoro extra", async () => {
    const serie = await leggiSerieInCommessa("a", "computo", uuid(3));
    expect(serie.commessa).toEqual({ id: "o1", codice: "O-1" });
    expect(versioneGiaInCommessa(serie, "q3")?.id).toBe("q2");
    expect(await serieGiaInCommessa("a", "q3")).toBe(true);
  });

  it("un lavoro extra annullato non conta: si riparte dalla versione della commessa", async () => {
    righe.tabelle.ordini_variazione[0].stato = "annullata";
    expect(versioneGiaInCommessa(await leggiSerieInCommessa("a", "computo", uuid(3)), "q3")?.id).toBe("q1");
  });

  it("senza versioni o senza commessa non blocca niente", async () => {
    righe.tabelle.orders = [];
    expect(await serieGiaInCommessa("a", "q3")).toBe(false);
    righe.tabelle.preventivi_versioni = [];
    expect((await leggiSerieInCommessa("a", "computo", uuid(3))).versioni).toEqual([]);
  });
});
