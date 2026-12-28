import { describe, expect, it } from "vitest";
import { conCostiDalleRighe, costiDelPreventivo, righeACorpo, type RigaConCosto } from "@/lib/preventivi/costiDaRighe";
import { conCostiDalleRighe as nelServer } from "../../../supabase/functions/_shared/costiPreventivo.mjs";
import { quoteMarginCents, quoteMarginPesato } from "@/lib/reporting/commercialPerformanceReport";
import { margine, type RigaAnalisi } from "@/lib/preventivi/hubAnalisi";
import { righeDaComputo } from "@/lib/computo/commessaDaComputo";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";

const riga = (x: Partial<RigaConCosto> = {}): RigaConCosto => ({
  id: "r", quote_id: "q", name: "Voce", description: null, quantity: 2, unit_price: 100, unit_of_measure: "pz", discount_percent: 0, vat_rate: 22,
  prezzo_acquisto: 50, is_optional: false, item_category: "prodotto", progressione_dati: null, ...x,
});
type Tabelle = Record<string, Record<string, unknown>[]>;
/** Il client finto: filtra davvero, conta le letture e può fallire su una tabella. */
function finto(tabelle: Tabelle, rotta?: string) {
  const letture: string[] = [];
  const from = (nome: string) => {
    let righe = tabelle[nome] ?? [], colonne = "";
    const esito = () => ({ data: nome === rotta ? null : righe, error: nome === rotta ? { message: "giù" } : null });
    const q = {
      select: (c: string) => { colonne = c; letture.push(`${nome}:${colonne}`); return q; },
      eq: (c: string, v: unknown) => { righe = righe.filter((r) => r[c] === v); return q; },
      in: (c: string, v: unknown[]) => { righe = righe.filter((r) => v.includes(r[c])); return q; },
      gt: (c: string, v: number) => { righe = righe.filter((r) => Number(r[c]) > v); return q; },
      order: () => q,
      range: async (da: number, a: number) => { const e = esito(); return { ...e, data: e.data?.slice(da, a + 1) ?? null }; },
      maybeSingle: async () => { const e = esito(); return { ...e, data: e.data?.[0] ?? null }; },
    };
    return q;
  };
  return { db: { from }, letture };
}
const testata = (x: object = {}) => ({ id: "q", source: "manual", subtotal: 200, discount_amount: 0, discount_percent: 0, prezzo_manuale: null as number | null,
  totale_costo_interno: 0 as number | null, totale_overhead: null as number | null, margine_totale_percentuale: 100 as number | null, margine_pct_snapshot: null as number | null, ...x });

describe("costo dalle righe", () => {
  it("costo, spese generali e margine sul netto scontato", () => {
    expect(costiDelPreventivo(testata({ discount_percent: 10 }), [riga()], 8)).toEqual({ costo: 100, overhead: 8, marginePct: 40 });
  });
  it("se a una voce manca il costo non si dice niente", () => {
    expect(costiDelPreventivo(testata(), [riga(), riga({ prezzo_acquisto: null })], 8)).toEqual({ costo: null, overhead: null, marginePct: null });
    expect(costiDelPreventivo(testata(), [riga(), riga({ prezzo_acquisto: null, is_optional: true })], 0).costo).toBe(100);
  });
  it("un computo: niente spese generali, e la riga dello sconto non è una voce senza costo", () => {
    const q = testata({ source: "modulo:computo:b", subtotal: 180, prezzo_manuale: 180 });
    expect(costiDelPreventivo(q, [riga(), riga({ description: "Sulle voci con IVA 10%", unit_price: -20, quantity: 1, prezzo_acquisto: null })], 8))
      .toEqual({ costo: 100, overhead: 0, marginePct: 44.4 });
    expect(costiDelPreventivo(q, [riga(), riga({ quantity: 0 })], 8).costo).toBeNull();
  });
  it.each([["app", conCostiDalleRighe], ["server", nelServer as unknown as typeof conCostiDalleRighe]])("riempie solo chi non ha il costo in testata (%s)", async (_dove, completa) => {
    const { db } = finto({ quote_items: [
      { ...riga(), company_id: "az" }, { ...riga({ quote_id: "altra", prezzo_acquisto: 9 }), company_id: "altra-azienda" },
    ], preventivo_impostazioni: [{ company_id: "az", overhead_percentuale: 8 }] });
    const pieno = testata({ id: "p", totale_costo_interno: 70, margine_totale_percentuale: 65 });
    const [a, b, c] = await completa(db, "az", [testata(), pieno, testata({ id: "altra" })]);
    expect(a).toMatchObject({ totale_costo_interno: 100, totale_overhead: 8, margine_totale_percentuale: 46 });
    expect(b).toBe(pieno);
    // Il margine 100% scritto a costo zero non è un margine.
    expect(c).toMatchObject({ totale_costo_interno: null, margine_totale_percentuale: null });
  });
  it("tutti pieni: nessuna lettura; nessuno coi costi: non si leggono le righe intere", async () => {
    const uno = finto({});
    await conCostiDalleRighe(uno.db, "az", [testata({ totale_costo_interno: 5 })]);
    expect(uno.letture).toEqual([]);
    const due = finto({ quote_items: [{ ...riga({ prezzo_acquisto: null }), company_id: "az" }] });
    await conCostiDalleRighe(due.db, "az", [testata()]);
    expect(due.letture).toEqual(["quote_items:quote_id"]);
  });
  it("una lettura fallita non diventa «senza costi»", async () => {
    await expect(conCostiDalleRighe(finto({}, "quote_items").db, "az", [testata()])).rejects.toBeTruthy();
  });
});

describe("voce a corpo di un computo", () => {
  const corpo = progressioneIniziale({ quantita: "5", vendita: "1000", costo: "600", basePrezzo: "corpo" });
  const voce = { ...voceVuota(), descrizione: "Impianto\ncompleto", unita: "mq", quantita: "5", prezzo: "1000", costo: "600", progressione_dati: corpo };
  it("già inviato: il costo si conta una volta sola, letto dalla bozza", async () => {
    const { db } = finto({
      quote_items: [{ ...riga({ name: "Impianto", quantity: 5, unit_price: 1000, unit_of_measure: "mq", prezzo_acquisto: 600 }), company_id: "az" }],
      preventivo_impostazioni: [], computo_preventivo_drafts: [{ id: "b", company_id: "az", voci: [voce] }],
    });
    const [q] = await conCostiDalleRighe(db, "az", [testata({ source: "modulo:computo:b", subtotal: 1000, prezzo_manuale: 1000 })]);
    expect(q).toMatchObject({ totale_costo_interno: 600, margine_totale_percentuale: 40 });
  });
  it("bozza del computo non leggibile: il costo resta non noto, non moltiplicato", async () => {
    const { db } = finto({
      quote_items: [{ ...riga({ name: "Impianto", quantity: 50, unit_price: 1000, unit_of_measure: "mq", prezzo_acquisto: 600 }), company_id: "az" }],
      preventivo_impostazioni: [], computo_preventivo_drafts: [],
    });
    const [q] = await conCostiDalleRighe(db, "az", [testata({ source: "modulo:computo:b", subtotal: 1000, prezzo_manuale: 1000 })]);
    expect(q).toMatchObject({ totale_costo_interno: null, margine_totale_percentuale: null });
  });
  it("stesso nome, una a corpo e una a misura: il costo non si sa", () => {
    const righe = [riga({ name: "Impianto", quantity: 5 })];
    expect(righeACorpo(righe, [voce, { ...voce, progressione_dati: undefined }])[0]).toMatchObject({ quantity: 5, prezzo_acquisto: null });
    expect(righeACorpo(righe, [voce])[0].quantity).toBe(1);
    expect(righeACorpo([riga({ name: "Impianto", quantity: null })], [{ ...voce, detrazione: true }])[0].quantity).toBe(-1);
  });
  it("da ora la riga nasce a corpo, con la quantità nella descrizione", () => {
    const righe = (v: object) => righeDaComputo({ bozza: { ...bozzaVuota(), voci: [{ ...voce, ...v }] }, aliquotaIva: 10, conCosti: true, companyId: "c" });
    expect(righe({})[0]).toMatchObject({ quantity: 1, unit_price: 1000, prezzo_acquisto: 600, unit_of_measure: "a corpo", description: "completo\nA corpo, per 5 mq" });
    // Senza quantità la voce valeva zero nella commessa.
    expect(righe({ quantita: "" })[0]).toMatchObject({ quantity: 1, unit_price: 1000, description: "completo" });
    expect(righe({ detrazione: true })[0].quantity).toBe(-1);
  });
});

describe("chi legge la testata", () => {
  it("il margine del report è sul netto, non sul totale con l'IVA", () => {
    const q = { id: "q", total: 1098, subtotal: 1000, discount_amount: 100, totale_costo_interno: 450, totale_overhead: 0 };
    expect(quoteMarginCents(q)).toBe(450_00);
    expect(quoteMarginPesato(q)).toEqual({ pct: 50, valore: 900_00 });
  });
  it("costo zero con margine 100% non è un margine", () => {
    expect(margine({ totale_costo_interno: 0, margine_totale_percentuale: 100 } as RigaAnalisi)).toBeNull();
    expect(margine({ totale_costo_interno: 50, margine_totale_percentuale: 0 } as RigaAnalisi)).toBe(0);
  });
});
